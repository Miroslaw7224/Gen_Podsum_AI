const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs-extra');
const OpenAI = require('openai');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const ffprobePath = require('ffprobe-static').path;
const { YouTubeError, normalizeYouTubeUrl, getVideoInfo, downloadAudio } = require('./youtube');

// Konfiguracja ffmpeg + ffprobe (ffprobe potrzebny do odczytu długości audio i dzielenia na części)
ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

require('dotenv').config({ path: path.join(__dirname, '../.env') });

// Priorytet klucza: 1) OPENAI_API_KEY w .env (katalog główny) przy starcie serwera
//                 2) brak / nieprawidłowy w .env → użytkownik wkleja w UI → POST /api/set-key (tylko do restartu Node)
const OPENAI_KEY_PLACEHOLDER = 'sk-not-configured-use-ui-or-env';

function isOpenAiKeyConfigured() {
  const k = (process.env.OPENAI_API_KEY || '').trim();
  if (!k) return false;
  if (k === 'your_openai_api_key_here') return false;
  if (k === OPENAI_KEY_PLACEHOLDER) return false;
  return k.startsWith('sk-');
}

if (!isOpenAiKeyConfigured()) {
  console.warn('⚠️  Brak ważnego OPENAI_API_KEY w .env — serwer działa. Ustaw klucz w pliku .env i zrestartuj backend albo dodaj go w aplikacji.');
}


const app = express();
const PORT = process.env.PORT || 5001;

// Pamięć kosztów API
let costMemory = {
  totalCost: 0,
  totalTokens: 0,
  requests: 0,
  lastReset: new Date().toISOString(),
  history: []
};

// Pamięć postępu przetwarzania
let processingProgress = {
  isProcessing: false,
  currentStep: '',
  progress: 0,
  startTime: null,
  estimatedTime: null,
  fileName: ''
};

// Modele OpenAI (można nadpisać w .env)
const MODELS = {
  transcribe: process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-transcribe',
  quality: process.env.OPENAI_QUALITY_MODEL || 'gpt-6.1-terra', // streszczenie w trybie "jakość"
  economy: process.env.OPENAI_ECONOMY_MODEL || 'gpt-6-luna'     // streszczenie ekonomiczne + analizy + tłumaczenie
};

// Cennik OpenAI (Standard), USD za 1M tokenów; transkrypcja w USD za minutę.
// Źródło: https://developers.openai.com/api/docs/pricing (stan na 2026-11)
const TOKEN_PRICING = {
  'gpt-6-luna': { input: 0.10, output: 0.50 },
  'gpt-6.1-terra': { input: 1.00, output: 5.00 },
  'gpt-6.1-sol': { input: 2.00, output: 10.00 },
  'gpt-5-mini': { input: 0.25, output: 2.00 },
  'gpt-5-nano': { input: 0.05, output: 0.40 },
  'gpt-4o': { input: 2.50, output: 10.00 },
  'gpt-4o-mini': { input: 0.15, output: 0.60 }
};
const TRANSCRIBE_PRICING_PER_MIN = {
  'gpt-transcribe': 0.0045,
  'gpt-4o-mini-transcribe': 0.003,
  'gpt-4o-transcribe': 0.006,
  'whisper-1': 0.006
};

// Parametry wspólne dla modeli rozumujących (gpt-5+/gpt-6): nie przyjmują max_tokens ani temperature != 1
const REASONING_EFFORT = 'low';

// Funkcja do obliczania kosztów API (tokeny)
function calculateCost(model, inputTokens, outputTokens = 0) {
  const modelCost = TOKEN_PRICING[model];
  if (!modelCost) {
    console.warn(`⚠️ Brak cennika dla modelu ${model} — koszt liczony jako 0`);
  }
  const inputCost = modelCost ? (inputTokens / 1000000) * modelCost.input : 0;
  const outputCost = modelCost ? (outputTokens / 1000000) * modelCost.output : 0;

  return {
    inputCost,
    outputCost,
    totalCost: inputCost + outputCost,
    inputTokens,
    outputTokens
  };
}

// Wyciąga JSON z odpowiedzi modelu (czysty JSON albo blok ```json ... ```)
function parseAssistantJson(content) {
  if (content == null || typeof content !== 'string') {
    throw new Error('Pusta odpowiedź modelu');
  }
  let s = content.trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) s = fenced[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start !== -1 && end > start) s = s.slice(start, end + 1);
  return JSON.parse(s);
}

// Funkcja do aktualizacji postępu przetwarzania
function updateProgress(step, progress, estimatedTime = null) {
  processingProgress.currentStep = step;
  processingProgress.progress = progress;
  if (estimatedTime) {
    processingProgress.estimatedTime = estimatedTime;
  }
  
  const elapsed = processingProgress.startTime ? Date.now() - processingProgress.startTime : 0;
  console.log(`📊 Postęp: ${progress}% - ${step} (${Math.round(elapsed/1000)}s)`);
}

// Funkcja do dodawania kosztu do pamięci
function addCost(model, inputTokens, outputTokens = 0, description = '') {
  const cost = calculateCost(model, inputTokens, outputTokens);
  
  costMemory.totalCost += cost.totalCost;
  costMemory.totalTokens += inputTokens + outputTokens;
  costMemory.requests += 1;
  
  const costEntry = {
    timestamp: new Date().toISOString(),
    model,
    inputTokens,
    outputTokens,
    cost: cost.totalCost,
    description
  };
  
  costMemory.history.push(costEntry);
  
  // Zachowaj tylko ostatnie 100 wpisów
  if (costMemory.history.length > 100) {
    costMemory.history = costMemory.history.slice(-100);
  }
  
  console.log(`💰 Koszt API: $${cost.totalCost.toFixed(6)} (${model})`);
  return cost;
}

// Koszt transkrypcji (rozliczanej za minutę audio)
function addTranscriptionCost(model, minutes, description = 'Transkrypcja audio') {
  const rate = TRANSCRIBE_PRICING_PER_MIN[model] || 0;
  const cost = minutes * rate;
  costMemory.totalCost += cost;
  costMemory.requests += 1;
  costMemory.history.push({
    timestamp: new Date().toISOString(),
    model,
    inputTokens: 0,
    outputTokens: 0,
    minutes: Math.round(minutes * 100) / 100,
    cost,
    description
  });
  if (costMemory.history.length > 100) {
    costMemory.history = costMemory.history.slice(-100);
  }
  console.log(`💰 Koszt API: $${cost.toFixed(6)} (${model}, ${minutes.toFixed(1)} min)`);
  return cost;
}

// Długość pliku audio w minutach (ffprobe); null gdy nie da się odczytać
function getAudioDurationMinutes(filePath) {
  return new Promise((resolve) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err || !metadata?.format?.duration) {
        console.warn('⚠️ Nie udało się odczytać długości audio:', err?.message || 'brak danych');
        resolve(null);
        return;
      }
      resolve(metadata.format.duration / 60);
    });
  });
}

// Funkcja do szacowania kosztów przed przetwarzaniem
function estimateCosts(fileSize, duration, isVideo = false) {
  // Szacowanie długości audio na podstawie rozmiaru pliku
  // Przybliżenie: 1MB ≈ 1 minuta audio (MP3, 128kbps); dla wideo to bardzo zgrubne oszacowanie
  const estimatedDurationMinutes = duration || (fileSize / (1024 * 1024));

  // Sprawdź czy plik może wymagać kompresji (limit API transkrypcji 25MB)
  const fileSizeMB = fileSize / (1024 * 1024);
  const needsCompression = fileSizeMB > 24;

  // Przybliżenie: 1 minuta mowy po polsku ≈ 300 tokenów transkrypcji
  const estimatedTokens = Math.round(estimatedDurationMinutes * 300);
  const summaryOutputTokens = 1000;
  const analysisOutputTokens = 3 * 600; // kluczowe punkty + sentyment + pytania

  const transcriptionCost = estimatedDurationMinutes * (TRANSCRIBE_PRICING_PER_MIN[MODELS.transcribe] || 0);
  const qualitySummaryCost = calculateCost(MODELS.quality, estimatedTokens, summaryOutputTokens).totalCost;
  const economySummaryCost = calculateCost(MODELS.economy, estimatedTokens, summaryOutputTokens).totalCost;
  // 3 analizy, każda na pełnej transkrypcji, zawsze modelem ekonomicznym
  const analysisCost = calculateCost(MODELS.economy, estimatedTokens * 3, analysisOutputTokens).totalCost;

  const estimates = {
    transcription: {
      model: MODELS.transcribe,
      cost: transcriptionCost,
      description: needsCompression ? 'Transkrypcja audio (z kompresją)' : 'Transkrypcja audio',
      needsCompression
    },
    quality_summary: {
      model: MODELS.quality,
      inputTokens: estimatedTokens,
      outputTokens: summaryOutputTokens,
      cost: qualitySummaryCost,
      description: `Streszczenie (${MODELS.quality})`
    },
    economy_summary: {
      model: MODELS.economy,
      inputTokens: estimatedTokens,
      outputTokens: summaryOutputTokens,
      cost: economySummaryCost,
      description: `Streszczenie (${MODELS.economy})`
    },
    analysis: {
      model: MODELS.economy,
      inputTokens: estimatedTokens * 3,
      outputTokens: analysisOutputTokens,
      cost: analysisCost,
      description: 'Kluczowe punkty + sentyment + pytania'
    }
  };

  const round = (v) => Math.round(v * 1000000) / 1000000;
  const totalCostQuality = transcriptionCost + qualitySummaryCost + analysisCost;
  const totalCostEconomy = transcriptionCost + economySummaryCost + analysisCost;

  return {
    estimatedDurationMinutes: Math.round(estimatedDurationMinutes * 10) / 10,
    estimatedTokens,
    models: MODELS,
    estimates,
    needsCompression,
    totalCostQuality: round(totalCostQuality),
    totalCostEconomy: round(totalCostEconomy),
    breakdown: {
      transcription: transcriptionCost,
      quality_summary: qualitySummaryCost,
      economy_summary: economySummaryCost,
      analysis: analysisCost
    }
  };
}

// Konfiguracja OpenAI z timeout (klucz z .env lub później /api/set-key)
const openai = new OpenAI({
  apiKey: (process.env.OPENAI_API_KEY || '').trim() || OPENAI_KEY_PLACEHOLDER,
  timeout: 1800000, // 30 minut timeout dla bardzo długich plików (90+ minut)
  maxRetries: 2
});

// Konfiguracja CORS
app.use(cors());
app.use(express.json());

// Konfiguracja multer dla upload plików
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, 'uploads');
    fs.ensureDirSync(uploadDir);
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg',
      'video/mp4', 'video/avi', 'video/mov', 'video/wmv', 'video/flv',
      'video/webm', 'video/m4v', 'video/3gp', 'video/ogv', 'video/ts',
      'video/mts', 'video/m2ts', 'video/x-matroska'
    ];
    
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Nieobsługiwany typ pliku'), false);
    }
  },
  limits: {
    fileSize: 5 * 1024 * 1024 * 1024 // 5GB limit (dla bardzo długich plików wideo)
  }
});

// Funkcja do konwersji wideo na audio
async function convertToAudio(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .toFormat('mp3')
      .on('end', () => {
        console.log('✅ Konwersja zakończona');
        resolve(outputPath);
      })
      .on('error', (err) => {
        console.error('❌ Błąd konwersji:', err);
        reject(err);
      })
      .save(outputPath);
  });
}

// Funkcja do kompresji audio dla API transkrypcji (limit 25MB)
async function compressAudioForWhisper(inputPath) {
  return new Promise((resolve, reject) => {
    // Tworzymy unikalną nazwę pliku z timestamp
    const timestamp = Date.now();
    const inputExt = path.extname(inputPath);
    const inputName = path.basename(inputPath, inputExt);
    const outputPath = path.join(path.dirname(inputPath), `${inputName}_compressed_${timestamp}.mp3`);
    
    console.log('🔧 Kompresuję audio do transkrypcji...');
    
    ffmpeg(inputPath)
      .toFormat('mp3') // Używamy MP3 zamiast WAV
      .audioCodec('libmp3lame') // Używamy libmp3lame zamiast mp3
      .audioChannels(1) // Mono
      .audioFrequency(16000) // 16kHz sample rate
      .audioBitrate('16k') // Bardzo niski bitrate dla maksymalnej kompresji
      .outputOptions(['-ar', '16000']) // Upewniamy się o sample rate
      .on('end', () => {
        console.log('✅ Kompresja audio zakończona');
        resolve(outputPath);
      })
      .on('error', (err) => {
        console.error('❌ Błąd kompresji audio:', err);
        reject(err);
      })
      .save(outputPath);
  });
}

// Funkcja do agresywnej kompresji audio
async function compressAudioAggressively(inputPath) {
  return new Promise((resolve, reject) => {
    // Tworzymy unikalną nazwę pliku z timestamp
    const timestamp = Date.now();
    const inputExt = path.extname(inputPath);
    const inputName = path.basename(inputPath, inputExt);
    const outputPath = path.join(path.dirname(inputPath), `${inputName}_aggressive_${timestamp}.mp3`);
    
    console.log('🔧 Agresywna kompresja audio...');
    
    ffmpeg(inputPath)
      .toFormat('mp3') // Używamy MP3
      .audioCodec('libmp3lame') // Używamy libmp3lame zamiast mp3
      .audioChannels(1) // Mono
      .audioFrequency(8000) // 8kHz sample rate (niższy niż 16kHz)
      .audioBitrate('8k') // Bardzo niski bitrate
      .outputOptions(['-ar', '8000']) // Upewniamy się o sample rate
      .on('end', () => {
        console.log('✅ Agresywna kompresja audio zakończona');
        resolve(outputPath);
      })
      .on('error', (err) => {
        console.error('❌ Błąd agresywnej kompresji audio:', err);
        reject(err);
      })
      .save(outputPath);
  });
}

// Funkcja do dzielenia długiego audio na części (chunking)
async function splitAudioIntoChunks(inputPath, chunkDurationMinutes = 20) {
  return new Promise((resolve, reject) => {
    // Najpierw sprawdź długość pliku
    ffmpeg.ffprobe(inputPath, (err, metadata) => {
      if (err) {
        reject(err);
        return;
      }
      
      const durationSeconds = metadata.format.duration;
      const durationMinutes = durationSeconds / 60;
      
      // Jeśli plik jest krótszy niż chunkDurationMinutes, nie dziel
      if (durationMinutes <= chunkDurationMinutes) {
        resolve([inputPath]);
        return;
      }
      
      console.log(`📦 Dzielę plik audio (${durationMinutes.toFixed(1)} min) na części po ${chunkDurationMinutes} minut...`);
      
      const chunks = [];
      const chunkDurationSeconds = chunkDurationMinutes * 60;
      const totalChunks = Math.ceil(durationMinutes / chunkDurationMinutes);
      
      let currentChunk = 0;
      const chunkPromises = [];
      
      for (let start = 0; start < durationSeconds; start += chunkDurationSeconds) {
        const chunkIndex = currentChunk;
        const chunkStart = start;
        const chunkEnd = Math.min(start + chunkDurationSeconds, durationSeconds);
        const chunkPath = path.join(
          path.dirname(inputPath),
          `${path.basename(inputPath, path.extname(inputPath))}_chunk_${chunkIndex}.mp3`
        );
        
        chunks.push(chunkPath);
        
        const promise = new Promise((resolveChunk, rejectChunk) => {
          ffmpeg(inputPath)
            .setStartTime(chunkStart)
            .setDuration(chunkEnd - chunkStart)
            .toFormat('mp3')
            .audioCodec('libmp3lame')
            .audioChannels(1)
            .audioFrequency(16000)
            .audioBitrate('16k')
            .on('end', () => {
              console.log(`✅ Część ${chunkIndex + 1}/${totalChunks} utworzona`);
              resolveChunk();
            })
            .on('error', (err) => {
              console.error(`❌ Błąd tworzenia części ${chunkIndex + 1}:`, err);
              rejectChunk(err);
            })
            .save(chunkPath);
        });
        
        chunkPromises.push(promise);
        currentChunk++;
      }
      
      Promise.all(chunkPromises)
        .then(() => {
          console.log(`✅ Plik podzielony na ${chunks.length} części`);
          resolve(chunks);
        })
        .catch(reject);
    });
  });
}

// Funkcja do transkrypcji audio (MODELS.transcribe) z retry i chunking
async function transcribeAudio(audioPath, language, retryCount = 0) {
  const maxRetries = 3;
  let finalAudioPath = audioPath; // Zdefiniuj zmienną na początku funkcji
  
  try {
    console.log('🎤 Rozpoczynam transkrypcję...');
    
    // Sprawdź rozmiar pliku
    const audioStats = await fs.stat(audioPath);
    const fileSizeMB = audioStats.size / (1024 * 1024);
    
    // Jeśli plik jest większy niż 24MB, skompresuj go
    if (fileSizeMB > 24) {
      console.log(`📁 Plik audio (${fileSizeMB.toFixed(2)}MB) przekracza limit API transkrypcji (25MB), kompresuję...`);
      finalAudioPath = await compressAudioForWhisper(audioPath);
    }
    
    // Sprawdź czy skompresowany plik istnieje i ma odpowiedni rozmiar
    const finalStats = await fs.stat(finalAudioPath);
    const finalFileSizeMB = finalStats.size / (1024 * 1024);
    console.log(`📁 Rozmiar pliku do wysłania: ${finalFileSizeMB.toFixed(2)}MB`);
    
    // Jeśli plik nadal za duży, spróbuj agresywnej kompresji
    if (finalFileSizeMB > 25) {
      console.log(`⚠️ Plik nadal za duży (${finalFileSizeMB.toFixed(2)}MB), próbuję bardziej agresywnej kompresji...`);
      
      const moreCompressedPath = await compressAudioAggressively(audioPath);
      const moreCompressedStats = await fs.stat(moreCompressedPath);
      const moreCompressedSizeMB = moreCompressedStats.size / (1024 * 1024);
      
      console.log(`📁 Rozmiar po agresywnej kompresji: ${moreCompressedSizeMB.toFixed(2)}MB`);
      
      // Jeśli nadal za duży, podziel na części
      if (moreCompressedSizeMB > 25) {
        console.log(`⚠️ Plik nadal za duży (${moreCompressedSizeMB.toFixed(2)}MB), dzielę na części...`);
        
        // Usuń poprzednie skompresowane pliki
        if (finalAudioPath !== audioPath) {
          await fs.remove(finalAudioPath);
        }
        await fs.remove(moreCompressedPath);
        
        // Podziel oryginalny plik na części (używamy oryginalnego, bo chunking sam skompresuje)
        const chunks = await splitAudioIntoChunks(audioPath, 20); // 20 minut na część
        
        // Transkrybuj każdą część osobno
        const transcriptions = [];
        for (let i = 0; i < chunks.length; i++) {
          console.log(`🎤 Transkrybuję część ${i + 1}/${chunks.length}...`);
          const chunkTranscription = await transcribeAudioChunk(chunks[i], language);
          transcriptions.push(chunkTranscription);
          
          // Usuń część po transkrypcji
          await fs.remove(chunks[i]);
        }
        
        // Połącz wszystkie transkrypcje z oznaczeniem części
        const fullTranscription = transcriptions.map((trans, index) => {
          if (transcriptions.length > 1) {
            return `[--- Część ${index + 1}/${transcriptions.length} ---]\n\n${trans}`;
          }
          return trans;
        }).join('\n\n');
        await recordTranscriptionCost(audioPath);
        console.log('✅ Transkrypcja zakończona (z chunking)');
        return fullTranscription;
      }
      
      // Usuń poprzedni skompresowany plik i użyj bardziej skompresowanego
      if (finalAudioPath !== audioPath) {
        await fs.remove(finalAudioPath);
      }
      finalAudioPath = moreCompressedPath;
    }
    
    // Normalna transkrypcja (plik mieści się w limicie)
    const transcription = await transcribeAudioChunk(finalAudioPath, language);
    
    await recordTranscriptionCost(audioPath);
    
    // Usuń skompresowany plik jeśli został utworzony
    if (finalAudioPath !== audioPath) {
      await fs.remove(finalAudioPath);
    }
    
    console.log('✅ Transkrypcja zakończona');
    return transcription;
  } catch (error) {
    console.error(`❌ Błąd transkrypcji (próba ${retryCount + 1}/${maxRetries + 1}):`, error.message);
    
    // Sprawdź czy to błąd połączenia i czy możemy spróbować ponownie
    if (retryCount < maxRetries && (
      error.code === 'ECONNRESET' || 
      error.code === 'ETIMEDOUT' || 
      error.message.includes('Connection error') ||
      error.message.includes('timeout') ||
      error.message.includes('something went wrong reading your request')
    )) {
      console.log(`🔄 Próbuję ponownie za 5 sekund... (${retryCount + 1}/${maxRetries})`);
      await new Promise(resolve => setTimeout(resolve, 5000)); // Czekaj 5 sekund
      return transcribeAudio(audioPath, language, retryCount + 1);
    }
    
    // Jeśli to ostatnia próba lub inny błąd, usuń pliki tymczasowe i rzuć błąd
    try {
      if (finalAudioPath && finalAudioPath !== audioPath) {
        await fs.remove(finalAudioPath);
      }
    } catch (cleanupError) {
      console.warn('⚠️ Błąd podczas czyszczenia plików tymczasowych:', cleanupError);
    }
    
    throw error;
  }
}

// Zapisuje koszt transkrypcji na podstawie rzeczywistej długości audio (ffprobe)
async function recordTranscriptionCost(audioPath) {
  let minutes = await getAudioDurationMinutes(audioPath);
  if (minutes == null) {
    // Awaryjnie: ~1MB ≈ 1 min (MP3 128kbps)
    const stats = await fs.stat(audioPath);
    minutes = stats.size / (1024 * 1024);
  }
  addTranscriptionCost(MODELS.transcribe, minutes);
}

// Funkcja pomocnicza do transkrypcji pojedynczej części
async function transcribeAudioChunk(chunkPath, language) {
  const transcription = await openai.audio.transcriptions.create({
    file: fs.createReadStream(chunkPath),
    model: MODELS.transcribe,
    language, // język nagrania (analizy zawsze powstają po polsku)
    response_format: "text"
  });

  return transcription;
}

// Obsługiwane języki nagrania; brak lub inna wartość → polski
const TRANSCRIBE_LANGUAGES = ['pl', 'en'];
const resolveLanguage = (value) => (TRANSCRIBE_LANGUAGES.includes(value) ? value : 'pl');

// Wspólne wywołanie modelu czatu (gpt-5+/gpt-6: max_completion_tokens, bez temperature)
async function chatCompletion({ model, system, user, maxTokens = 2000, description, json = false }) {
  const completion = await openai.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    max_completion_tokens: maxTokens,
    reasoning_effort: REASONING_EFFORT,
    ...(json ? { response_format: { type: 'json_object' } } : {})
  });

  addCost(model, completion.usage.prompt_tokens, completion.usage.completion_tokens, description);

  const choice = completion.choices[0];
  const content = (choice.message.content || '').trim();
  if (!content) {
    throw new Error(`Model ${model} zwrócił pustą odpowiedź (finish_reason: ${choice.finish_reason})`);
  }
  if (choice.finish_reason === 'length') {
    console.warn(`⚠️ Odpowiedź ${model} ucięta na limicie ${maxTokens} tokenów (${description})`);
  }
  return content;
}

// Transkrypcje dłuższe niż ~125k tokenów zastępujemy streszczeniem (albo skracamy)
function contentForAnalysis(transcription, summary, suffix = '') {
  const estimatedTokens = Math.ceil(transcription.length / 4);
  if (estimatedTokens <= 125000) {
    console.log(`📝 Używam pełnej transkrypcji (${estimatedTokens.toLocaleString()} tokenów)`);
    return transcription;
  }
  if (summary) {
    console.log('📝 Transkrypcja bardzo długa (>125k tokenów), używam streszczenia');
    return summary;
  }
  console.log('⚠️ Transkrypcja bardzo długa, używam pierwszych 500k znaków');
  return transcription.substring(0, 500000) + suffix;
}

// Funkcja do generowania streszczenia (model zależny od wybranego trybu)
async function generateSummary(transcription, model) {
  try {
    console.log(`📝 Generuję streszczenie (${model})...`);
    const summary = await chatCompletion({
      model,
      system: "Jesteś ekspertem w analizie i streszczaniu treści. Twoim zadaniem jest stworzenie zwięzłego, ale kompletnego streszczenia transkrypcji audio/wideo. Streszczenie powinno zawierać najważniejsze informacje i być napisane w języku polskim.",
      user: `Przeanalizuj poniższą transkrypcję i stwórz zwięzłe streszczenie:\n\n${transcription}`,
      maxTokens: 3000,
      description: `Generowanie streszczenia (${model})`
    });
    console.log('✅ Streszczenie wygenerowane');
    return summary;
  } catch (error) {
    console.error(`❌ Błąd generowania streszczenia (${model}):`, error);
    throw error;
  }
}

// Funkcja do generowania kluczowych punktów
async function generateKeyPoints(transcription, summary = null) {
  try {
    console.log('🎯 Generuję kluczowe punkty...');
    const content = contentForAnalysis(transcription, summary, '\n\n[... transkrypcja została skrócona ...]');
    const keyPoints = await chatCompletion({
      model: MODELS.economy,
      system: "Jesteś ekspertem w analizie treści. Twoim zadaniem jest wyodrębnienie 3-5 najważniejszych punktów z transkrypcji. Każdy punkt powinien być zwięzły i konkretny. Odpowiedz w formacie listy, po polsku.",
      user: `Wyodrębnij najważniejsze punkty z poniższej treści:\n\n${content}`,
      description: 'Generowanie kluczowych punktów'
    });
    console.log('✅ Kluczowe punkty wygenerowane');
    return keyPoints;
  } catch (error) {
    console.error('❌ Błąd generowania kluczowych punktów:', error);
    throw error;
  }
}

// Funkcja do analizy sentymentu
async function analyzeSentiment(transcription, summary = null) {
  try {
    console.log('😊 Analizuję sentyment...');
    const content = contentForAnalysis(transcription, summary);
    const raw = await chatCompletion({
      model: MODELS.economy,
      system: "Jesteś ekspertem w analizie sentymentu. Przeanalizuj poniższy tekst i określ:\n1. Ogólny sentyment (pozytywny/neutralny/negatywny)\n2. Intensywność (1-10, gdzie 1=bardzo słaby, 10=bardzo silny)\n3. Krótkie uzasadnienie po polsku\nZwróć wyłącznie jeden obiekt JSON z polami: sentiment, intensity, reason (bez markdown, bez ```).",
      user: `Przeanalizuj sentyment poniższego tekstu:\n\n${content}`,
      maxTokens: 1000,
      description: 'Analiza sentymentu',
      json: true
    });
    const parsed = parseAssistantJson(raw);
    console.log('✅ Analiza sentymentu zakończona');
    return parsed;
  } catch (error) {
    console.error('❌ Błąd analizy sentymentu:', error);
    return { sentiment: "neutralny", intensity: 5, reason: "Nie udało się przeanalizować" };
  }
}

// Funkcja do generowania pytań
async function generateQuestions(transcription, summary = null) {
  try {
    console.log('❓ Generuję pytania...');
    const content = contentForAnalysis(transcription, summary);
    const questions = await chatCompletion({
      model: MODELS.economy,
      system: "Jesteś ekspertem w tworzeniu pytań. Na podstawie poniższego tekstu wygeneruj 3-5 pytań, które:\n- Sprawdzają zrozumienie głównych tematów\n- Są różnorodne (otwarte i zamknięte)\n- Mogą być użyte do testów lub dyskusji\nOdpowiedz w formacie listy, po polsku.",
      user: `Wygeneruj pytania na podstawie poniższego tekstu:\n\n${content}`,
      description: 'Generowanie pytań'
    });
    console.log('✅ Pytania wygenerowane');
    return questions;
  } catch (error) {
    console.error('❌ Błąd generowania pytań:', error);
    throw error;
  }
}

// Funkcja do tłumaczenia
async function translateText(text, targetLanguage = 'en') {
  try {
    console.log(`🌍 Tłumaczę na ${targetLanguage}...`);
    const translation = await chatCompletion({
      model: MODELS.economy,
      system: `Jesteś ekspertem w tłumaczeniach. Przetłumacz poniższy tekst na język ${targetLanguage}. Zachowaj oryginalny styl i ton. Zwróć wyłącznie tłumaczenie.`,
      user: text,
      maxTokens: Math.max(2000, Math.ceil(text.length / 2)),
      description: `Tłumaczenie na ${targetLanguage}`
    });
    console.log('✅ Tłumaczenie zakończone');
    return translation;
  } catch (error) {
    console.error('❌ Błąd tłumaczenia:', error);
    throw error;
  }
}

// Usuwa pliki tymczasowe bieżącego żądania oraz pliki starsze niż 1 godzina
async function cleanupUploads(inputPath, audioPath) {
  try {
    await fs.remove(inputPath);
    if (audioPath && audioPath !== inputPath) {
      await fs.remove(audioPath);
    }

    const uploadDir = path.join(__dirname, 'uploads');
    const files = await fs.readdir(uploadDir);
    const oneHourAgo = Date.now() - (60 * 60 * 1000);

    for (const file of files) {
      const filePath = path.join(uploadDir, file);
      const stats = await fs.stat(filePath);
      if (stats.mtime.getTime() < oneHourAgo) {
        await fs.remove(filePath);
        console.log(`🗑️ Usunięto stary plik: ${file}`);
      }
    }
  } catch (cleanupError) {
    console.warn('⚠️ Błąd podczas czyszczenia plików:', cleanupError);
  }
}

const MISSING_KEY_RESPONSE = {
  error: 'Brak skonfigurowanego klucza OpenAI',
  code: 'OPENAI_KEY_MISSING',
  hint: 'Ustaw klucz w aplikacji albo OPENAI_API_KEY w pliku .env w katalogu głównym projektu.'
};

function startProgress(step, fileName) {
  processingProgress = {
    isProcessing: true,
    currentStep: step,
    progress: 0,
    startTime: Date.now(),
    estimatedTime: null,
    fileName
  };
}

// Transkrypcja + analizy gotowego pliku audio (wspólne dla uploadu i YouTube)
async function analyzeAudio(audioPath, summaryModel, language) {
  updateProgress(`Transkrybuję audio (${MODELS.transcribe})...`, 25);
  const transcription = await transcribeAudio(audioPath, language);

  updateProgress(`Generuję streszczenie (${summaryModel})...`, 50);
  const summary = await generateSummary(transcription, summaryModel);

  updateProgress('Generuję kluczowe punkty...', 65);
  const keyPoints = await generateKeyPoints(transcription, summary);

  updateProgress('Analizuję sentyment...', 75);
  const sentiment = await analyzeSentiment(transcription, summary);

  updateProgress('Generuję pytania...', 85);
  const questions = await generateQuestions(transcription, summary);

  updateProgress('Finalizuję wyniki...', 100);
  processingProgress.isProcessing = false;

  return {
    success: true,
    transcription,
    summary,
    keyPoints: keyPoints.split('\n').filter(point => point.trim()),
    sentiment,
    questions: questions.split('\n').filter(q => q.trim()),
    model: summaryModel
  };
}

// Wspólna obsługa przetwarzania pliku; summaryModel zależy od wybranego trybu
function processHandler(summaryModel) {
  return async (req, res) => {
    let inputPath = null;
    let audioPath = null;
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Brak pliku' });
      }
      inputPath = req.file.path;

      if (!isOpenAiKeyConfigured()) {
        await fs.remove(inputPath).catch(() => {});
        return res.status(401).json(MISSING_KEY_RESPONSE);
      }

      startProgress(`Rozpoczynam przetwarzanie (${summaryModel})...`, req.file.originalname);

      console.log(`📁 Przetwarzam plik (${summaryModel}): ${req.file.originalname}`);

      const isVideo = req.file.mimetype.startsWith('video/');
      audioPath = inputPath;

      // Jeśli to wideo, konwertuj na audio
      if (isVideo) {
        updateProgress('Konwertuję wideo na audio...', 10);
        console.log('🎬 Konwertuję wideo na audio...');
        const audioFileName = path.basename(inputPath, path.extname(inputPath)) + '.mp3';
        audioPath = path.join(path.dirname(inputPath), audioFileName);
        await convertToAudio(inputPath, audioPath);
      } else {
        updateProgress('Przygotowuję plik audio...', 10);
      }

      const result = await analyzeAudio(audioPath, summaryModel, resolveLanguage(req.body.language));
      res.json({ ...result, originalFileName: req.file.originalname });
    } catch (error) {
      console.error(`❌ Błąd przetwarzania (${summaryModel}):`, error);
      processingProgress.isProcessing = false;
      processingProgress.currentStep = 'Błąd przetwarzania';
      res.status(500).json({
        error: 'Błąd podczas przetwarzania pliku',
        details: error.message
      });
    } finally {
      if (inputPath) {
        await cleanupUploads(inputPath, audioPath);
      }
    }
  };
}

// Tryb "jakość" i tryb ekonomiczny (nazwy endpointów zachowane dla zgodności)
app.post('/api/process', upload.single('file'), processHandler(MODELS.quality));
app.post('/api/process-mini', upload.single('file'), processHandler(MODELS.economy));

function sendYouTubeError(res, error) {
  const isYouTube = error instanceof YouTubeError;
  res.status(isYouTube ? error.status : 500).json({
    error: isYouTube ? error.message : 'Błąd podczas przetwarzania filmu z YouTube',
    details: error.message
  });
}

// Dane filmu i szacowany koszt — przed uruchomieniem płatnej transkrypcji (klucz niepotrzebny)
app.post('/api/youtube/info', async (req, res) => {
  try {
    const video = await getVideoInfo(normalizeYouTubeUrl(req.body.url));
    const minutes = video.durationSeconds / 60;
    // ~0,5 MB na minutę przy audio ≈64 kb/s
    const estimate = estimateCosts(minutes * 0.5 * 1024 * 1024, minutes);
    res.json({ success: true, video, estimate });
  } catch (error) {
    console.error('❌ Błąd pobierania danych z YouTube:', error.message);
    sendYouTubeError(res, error);
  }
});

// Pobranie audio z YouTube, transkrypcja i analizy; mode: 'economy' (domyślnie) | 'quality', language: 'pl' (domyślnie) | 'en'
app.post('/api/process-youtube', async (req, res) => {
  let jobDir = null;
  try {
    const url = normalizeYouTubeUrl(req.body.url);
    if (!isOpenAiKeyConfigured()) {
      return res.status(401).json(MISSING_KEY_RESPONSE);
    }
    const summaryModel = req.body.mode === 'quality' ? MODELS.quality : MODELS.economy;

    startProgress('Sprawdzam film na YouTube...', url);
    const video = await getVideoInfo(url);
    processingProgress.fileName = video.title;

    updateProgress('Pobieram audio z YouTube...', 5);
    const uploadDir = path.join(__dirname, 'uploads');
    await fs.ensureDir(uploadDir);
    // Osobny katalog na zadanie: pobrany plik i jego kompresje/części znikają razem
    jobDir = await fs.mkdtemp(path.join(uploadDir, 'youtube-'));

    let lastStep = 0;
    const audioPath = await downloadAudio(url, jobDir, (percent) => {
      const step = Math.floor(percent / 10);
      if (step > lastStep) {
        lastStep = step;
        updateProgress(`Pobieram audio z YouTube (${Math.round(percent)}%)...`, 5 + step * 2);
      }
    });

    const result = await analyzeAudio(audioPath, summaryModel, resolveLanguage(req.body.language));
    res.json({ ...result, originalFileName: video.title, source: video });
  } catch (error) {
    console.error('❌ Błąd przetwarzania filmu z YouTube:', error);
    processingProgress.isProcessing = false;
    processingProgress.currentStep = 'Błąd przetwarzania';
    sendYouTubeError(res, error);
  } finally {
    if (jobDir) {
      await cleanupUploads(jobDir);
    }
  }
});

// Aktualnie używane modele (dla frontendu)
app.get('/api/models', (req, res) => {
  res.json({ success: true, models: MODELS });
});

// Endpoint testowy
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    message: 'Gen Podsum AI Backend działa poprawnie',
    version: '3.0.0'
  });
});

// Endpoint do sprawdzania czy klucz API jest ustawiony
app.get('/api/check-key', (req, res) => {
  res.json({
    hasKey: isOpenAiKeyConfigured()
  });
});

// Endpoint do ustawiania klucza API (tylko dla demo)
app.post('/api/set-key', (req, res) => {
  const { apiKey } = req.body;
  
  if (!apiKey || !apiKey.startsWith('sk-')) {
    return res.status(400).json({ error: 'Nieprawidłowy format klucza API' });
  }
  
  // Ustaw klucz w zmiennej środowiskowej (tylko dla bieżącej sesji)
  process.env.OPENAI_API_KEY = apiKey;
  
  // Zaktualizuj klienta OpenAI
  const OpenAI = require('openai');
  const newOpenai = new OpenAI({
    apiKey: apiKey,
    timeout: 1800000,
    maxRetries: 2
  });
  
  // Zastąp globalnego klienta (hack, ale działa dla demo)
  Object.assign(openai, newOpenai);
  
  console.log('✅ Klucz API został zaktualizowany');
  
  res.json({ 
    success: true, 
    message: 'Klucz API został zapisany pomyślnie',
    hasKey: true
  });
});

// Odłączenie klucza z pamięci procesu (nie usuwa wpisu z pliku .env)
app.post('/api/clear-key', (req, res) => {
  delete process.env.OPENAI_API_KEY;

  const OpenAI = require('openai');
  const clearedClient = new OpenAI({
    apiKey: OPENAI_KEY_PLACEHOLDER,
    timeout: 1800000,
    maxRetries: 2
  });
  Object.assign(openai, clearedClient);

  console.log('🔌 Klucz OpenAI odłączony (tylko pamięć Node; .env bez zmian)');
  res.json({
    success: true,
    hasKey: false,
    message: 'Klucz usunięty z pamięci serwera. Jeśli OPENAI_API_KEY jest w pliku .env, wróci po restarcie backendu.'
  });
});

// Endpoint do tłumaczenia
app.post('/api/translate', async (req, res) => {
  try {
    if (!isOpenAiKeyConfigured()) {
      return res.status(401).json({
        error: 'Brak skonfigurowanego klucza OpenAI',
        code: 'OPENAI_KEY_MISSING',
        hint: 'Ustaw klucz w aplikacji albo OPENAI_API_KEY w pliku .env.'
      });
    }

    const { text, targetLanguage = 'en' } = req.body;
    
    if (!text) {
      return res.status(400).json({ error: 'Brak tekstu do przetłumaczenia' });
    }
    
    const translation = await translateText(text, targetLanguage);
    
    res.json({
      success: true,
      originalText: text,
      translatedText: translation,
      targetLanguage
    });
    
  } catch (error) {
    console.error('❌ Błąd tłumaczenia:', error);
    res.status(500).json({ 
      error: 'Błąd podczas tłumaczenia',
      details: error.message 
    });
  }
});

// Endpoint do pobierania kosztów
app.get('/api/costs', (req, res) => {
  res.json({
    success: true,
    costs: costMemory
  });
});

// Endpoint do resetowania kosztów
app.post('/api/costs/reset', (req, res) => {
  costMemory = {
    totalCost: 0,
    totalTokens: 0,
    requests: 0,
    lastReset: new Date().toISOString(),
    history: []
  };
  
  console.log('💰 Koszty zostały zresetowane');
  
  res.json({
    success: true,
    message: 'Koszty zostały zresetowane',
    costs: costMemory
  });
});

// Endpoint do pobierania postępu przetwarzania
app.get('/api/progress', (req, res) => {
  res.json({
    success: true,
    progress: processingProgress
  });
});

// Endpoint do szacowania kosztów
app.post('/api/costs/estimate', (req, res) => {
  try {
    const { fileSize, duration, isVideo } = req.body;
    
    if (!fileSize) {
      return res.status(400).json({ error: 'Brak rozmiaru pliku' });
    }
    
    const estimate = estimateCosts(fileSize, duration, isVideo);
    
    res.json({
      success: true,
      estimate
    });
    
  } catch (error) {
    console.error('❌ Błąd szacowania kosztów:', error);
    res.status(500).json({ 
      error: 'Błąd podczas szacowania kosztów',
      details: error.message 
    });
  }
});

// Obsługa błędów multer
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Plik jest za duży (maksymalnie 5GB)' });
    }
  }
  res.status(400).json({ error: error.message });
});

app.listen(PORT, () => {
  console.log(`🚀 Serwer uruchomiony na porcie ${PORT}`);
  console.log(`🌐 API dostępne pod: http://localhost:${PORT}`);
  console.log(`📊 Status: http://localhost:${PORT}/api/health`);
}); 