const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs-extra');
const OpenAI = require('openai');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');

// Konfiguracja ffmpeg
ffmpeg.setFfmpegPath(ffmpegPath);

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

// Funkcja do obliczania kosztów API
function calculateCost(model, inputTokens, outputTokens = 0) {
  const costs = {
    'gpt-4o': { input: 0.01, output: 0.03 }, // $10 per 1M input, $30 per 1M output
    'gpt-4o-mini': { input: 0.0006, output: 0.0024 }, // $0.60 per 1M input, $2.40 per 1M output
    'gpt-3.5-turbo': { input: 0.0005, output: 0.0015 }, // $0.50 per 1M input, $1.50 per 1M output
    'whisper-1': { input: 0.006 } // $0.006 per minute
  };
  
  const modelCost = costs[model] || costs['gpt-3.5-turbo'];
  const inputCost = (inputTokens / 1000000) * modelCost.input;
  const outputRate = modelCost.output != null ? modelCost.output : 0;
  const outputCost = (outputTokens / 1000000) * outputRate;
  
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

// Funkcja do szacowania kosztów przed przetwarzaniem
function estimateCosts(fileSize, duration, isVideo = false) {
  // Szacowanie długości audio na podstawie rozmiaru pliku
  // Przybliżenie: 1MB ≈ 1 minuta audio (MP3, 128kbps)
  const estimatedDurationMinutes = duration || (fileSize / (1024 * 1024));
  
  // Sprawdź czy plik może wymagać kompresji dla Whisper (limit 25MB)
  const fileSizeMB = fileSize / (1024 * 1024);
  const needsCompression = fileSizeMB > 24;
  
  // Szacowanie tokenów na podstawie długości
  // Przybliżenie: 1 minuta audio ≈ 200 tokenów (realistyczne)
  const estimatedTokens = Math.round(estimatedDurationMinutes * 200);
  
  // Koszty dla różnych modeli
  const estimates = {
    whisper: {
      model: 'whisper-1',
      cost: estimatedDurationMinutes * 0.006, // $0.006 per minute
      description: needsCompression ? 'Transkrypcja audio (z kompresją)' : 'Transkrypcja audio',
      needsCompression: needsCompression
    },
    gpt4_summary: {
      model: 'gpt-4o',
      inputTokens: estimatedTokens,
      outputTokens: Math.round(estimatedTokens * 0.3), // Streszczenie ~30% oryginału
      cost: calculateCost('gpt-4o', estimatedTokens, Math.round(estimatedTokens * 0.3)).totalCost,
      description: 'Generowanie streszczenia (GPT-4)'
    },
    gpt4o_mini_summary: {
      model: 'gpt-4o-mini',
      inputTokens: estimatedTokens,
      outputTokens: Math.round(estimatedTokens * 0.3),
      cost: calculateCost('gpt-4o-mini', estimatedTokens, Math.round(estimatedTokens * 0.3)).totalCost,
      description: 'Generowanie streszczenia (GPT-4o-mini)'
    },
    gpt35_summary: {
      model: 'gpt-3.5-turbo',
      inputTokens: estimatedTokens,
      outputTokens: Math.round(estimatedTokens * 0.3),
      cost: calculateCost('gpt-3.5-turbo', estimatedTokens, Math.round(estimatedTokens * 0.3)).totalCost,
      description: 'Generowanie streszczenia (GPT-3.5)'
    },
    gpt35_analysis: {
      model: 'gpt-3.5-turbo',
      inputTokens: estimatedTokens,
      outputTokens: Math.round(estimatedTokens * 0.1), // Krótkie analizy
      cost: calculateCost('gpt-3.5-turbo', estimatedTokens, Math.round(estimatedTokens * 0.1)).totalCost,
      description: 'Analiza sentymentu + pytania + kluczowe punkty'
    }
  };
  
  // Oblicz łączny koszt
  const totalCost = estimates.whisper.cost + estimates.gpt4_summary.cost + estimates.gpt35_analysis.cost;
  const totalCostGpt4oMini = estimates.whisper.cost + estimates.gpt4o_mini_summary.cost + estimates.gpt35_analysis.cost;
  const totalCostGpt35 = estimates.whisper.cost + estimates.gpt35_summary.cost + estimates.gpt35_analysis.cost;
  
  return {
    estimatedDurationMinutes: Math.round(estimatedDurationMinutes * 10) / 10,
    estimatedTokens,
    estimates,
    needsCompression,
    totalCost: Math.round(totalCost * 1000000) / 1000000,
    totalCostGpt4oMini: Math.round(totalCostGpt4oMini * 1000000) / 1000000,
    totalCostGpt35: Math.round(totalCostGpt35 * 1000000) / 1000000,
    breakdown: {
      whisper: estimates.whisper.cost,
      gpt4_summary: estimates.gpt4_summary.cost,
      gpt4o_mini_summary: estimates.gpt4o_mini_summary.cost,
      gpt35_summary: estimates.gpt35_summary.cost,
      analysis: estimates.gpt35_analysis.cost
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

// Funkcja do kompresji audio dla Whisper API (limit 25MB)
async function compressAudioForWhisper(inputPath) {
  return new Promise((resolve, reject) => {
    // Tworzymy unikalną nazwę pliku z timestamp
    const timestamp = Date.now();
    const inputExt = path.extname(inputPath);
    const inputName = path.basename(inputPath, inputExt);
    const outputPath = path.join(path.dirname(inputPath), `${inputName}_compressed_${timestamp}.mp3`);
    
    console.log('🔧 Kompresuję audio dla Whisper...');
    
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

// Funkcja do transkrypcji audio przez Whisper API z retry i chunking
async function transcribeAudio(audioPath, retryCount = 0) {
  const maxRetries = 3;
  let finalAudioPath = audioPath; // Zdefiniuj zmienną na początku funkcji
  
  try {
    console.log('🎤 Rozpoczynam transkrypcję...');
    
    // Sprawdź rozmiar pliku
    const audioStats = await fs.stat(audioPath);
    const fileSizeMB = audioStats.size / (1024 * 1024);
    
    // Jeśli plik jest większy niż 24MB, skompresuj go
    if (fileSizeMB > 24) {
      console.log(`📁 Plik audio (${fileSizeMB.toFixed(2)}MB) przekracza limit Whisper (25MB), kompresuję...`);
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
          const chunkTranscription = await transcribeAudioChunk(chunks[i]);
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
    const transcription = await transcribeAudioChunk(finalAudioPath);
    
    // Przybliżony koszt Whisper (na podstawie długości audio)
    const audioDurationMinutes = (finalStats.size / (1024 * 1024)) * 0.8; // Przybliżenie z kompresją
    addCost('whisper-1', Math.round(audioDurationMinutes * 1000), 0, 'Transkrypcja audio');
    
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
      return transcribeAudio(audioPath, retryCount + 1);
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

// Funkcja pomocnicza do transkrypcji pojedynczej części
async function transcribeAudioChunk(chunkPath) {
  const transcription = await openai.audio.transcriptions.create({
    file: fs.createReadStream(chunkPath),
    model: "whisper-1",
    language: "pl", // Polski język
    response_format: "text"
  });
  
  return transcription;
}

// Funkcja do generowania streszczenia przez GPT
async function generateSummary(transcription) {
  try {
    console.log('📝 Generuję streszczenie...');
    
    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: "Jesteś ekspertem w analizie i streszczaniu treści. Twoim zadaniem jest stworzenie zwięzłego, ale kompletnego streszczenia transkrypcji audio/wideo. Streszczenie powinno zawierać najważniejsze informacje i być napisane w języku polskim."
        },
        {
          role: "user",
          content: `Przeanalizuj poniższą transkrypcję i stwórz zwięzłe streszczenie:\n\n${transcription}`
        }
      ],
      max_tokens: 500,
      temperature: 0.7
    });
    
    // Śledzenie kosztów
    const inputTokens = completion.usage.prompt_tokens;
    const outputTokens = completion.usage.completion_tokens;
    addCost('gpt-4o', inputTokens, outputTokens, 'Generowanie streszczenia');
    
    console.log('✅ Streszczenie wygenerowane');
    return completion.choices[0].message.content;
  } catch (error) {
    console.error('❌ Błąd generowania streszczenia:', error);
    throw error;
  }
}

// Funkcja do generowania streszczenia z GPT-4o-mini
async function generateSummaryMini(transcription) {
  try {
    console.log('📝 Generuję streszczenie (GPT-4o-mini)...');
    
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: "Jesteś ekspertem w analizie i streszczaniu treści. Twoim zadaniem jest stworzenie zwięzłego, ale kompletnego streszczenia transkrypcji audio/wideo. Streszczenie powinno zawierać najważniejsze informacje i być napisane w języku polskim."
        },
        {
          role: "user",
          content: `Przeanalizuj poniższą transkrypcję i stwórz zwięzłe streszczenie:\n\n${transcription}`
        }
      ],
      max_tokens: 500,
      temperature: 0.7
    });
    
    // Śledzenie kosztów
    const inputTokens = completion.usage.prompt_tokens;
    const outputTokens = completion.usage.completion_tokens;
    addCost('gpt-4o-mini', inputTokens, outputTokens, 'Generowanie streszczenia (GPT-4o-mini)');
    
    console.log('✅ Streszczenie wygenerowane (GPT-4o-mini)');
    return completion.choices[0].message.content;
  } catch (error) {
    console.error('❌ Błąd generowania streszczenia (GPT-4o-mini):', error);
    throw error;
  }
}

// Funkcja do generowania kluczowych punktów (używa GPT-4o-mini z limitem 128k tokenów)
async function generateKeyPoints(transcription, summary = null) {
  try {
    console.log('🎯 Generuję kluczowe punkty...');
    
    // GPT-4o-mini ma limit 128k tokenów, więc możemy użyć pełnej transkrypcji
    // Przybliżenie: 1 token ≈ 4 znaki, więc 128k tokenów ≈ 512k znaków
    const transcriptionLength = transcription.length;
    const estimatedTokens = Math.ceil(transcriptionLength / 4);
    
    let contentToAnalyze = transcription;
    
    // Jeśli transkrypcja jest dłuższa niż 500k znaków (≈125k tokenów), użyj streszczenia
    if (estimatedTokens > 125000) {
      if (summary) {
        console.log('📝 Transkrypcja bardzo długa (>125k tokenów), używam streszczenia');
        contentToAnalyze = summary;
      } else {
        console.log('⚠️ Transkrypcja bardzo długa, używam pierwszych 500k znaków');
        contentToAnalyze = transcription.substring(0, 500000) + '\n\n[... transkrypcja została skrócona ...]';
      }
    } else {
      console.log(`📝 Używam pełnej transkrypcji (${estimatedTokens.toLocaleString()} tokenów)`);
    }
    
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini", // GPT-4o-mini ma limit 128k tokenów
      messages: [
        {
          role: "system",
          content: "Jesteś ekspertem w analizie treści. Twoim zadaniem jest wyodrębnienie 3-5 najważniejszych punktów z transkrypcji. Każdy punkt powinien być zwięzły i konkretny. Odpowiedz w formacie listy."
        },
        {
          role: "user",
          content: `Wyodrębnij najważniejsze punkty z poniższej treści:\n\n${contentToAnalyze}`
        }
      ],
      max_tokens: 500,
      temperature: 0.5
    });
    
    // Śledzenie kosztów
    const inputTokens = completion.usage.prompt_tokens;
    const outputTokens = completion.usage.completion_tokens;
    addCost('gpt-4o-mini', inputTokens, outputTokens, 'Generowanie kluczowych punktów');
    
    console.log('✅ Kluczowe punkty wygenerowane');
    return completion.choices[0].message.content;
  } catch (error) {
    console.error('❌ Błąd generowania kluczowych punktów:', error);
    throw error;
  }
}

// Funkcja do analizy sentymentu (używa GPT-4o-mini z limitem 128k tokenów)
async function analyzeSentiment(transcription, summary = null) {
  try {
    console.log('😊 Analizuję sentyment...');
    
    // GPT-4o-mini ma limit 128k tokenów, więc możemy użyć pełnej transkrypcji
    const transcriptionLength = transcription.length;
    const estimatedTokens = Math.ceil(transcriptionLength / 4);
    
    let contentToAnalyze = transcription;
    
    // Jeśli transkrypcja jest dłuższa niż 500k znaków (≈125k tokenów), użyj streszczenia
    if (estimatedTokens > 125000) {
      if (summary) {
        console.log('📝 Transkrypcja bardzo długa (>125k tokenów), używam streszczenia');
        contentToAnalyze = summary;
      } else {
        console.log('⚠️ Transkrypcja bardzo długa, używam pierwszych 500k znaków');
        contentToAnalyze = transcription.substring(0, 500000);
      }
    } else {
      console.log(`📝 Używam pełnej transkrypcji (${estimatedTokens.toLocaleString()} tokenów)`);
    }
    
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini", // GPT-4o-mini ma limit 128k tokenów
      messages: [
        {
          role: "system",
          content: "Jesteś ekspertem w analizie sentymentu. Przeanalizuj poniższy tekst i określ:\n1. Ogólny sentyment (pozytywny/neutralny/negatywny)\n2. Intensywność (1-10, gdzie 1=bardzo słaby, 10=bardzo silny)\n3. Krótkie uzasadnienie\nZwróć wyłącznie jeden obiekt JSON z polami: sentiment, intensity, reason (bez markdown, bez ```)."
        },
        {
          role: "user",
          content: `Przeanalizuj sentyment poniższego tekstu:\n\n${contentToAnalyze}`
        }
      ],
      max_tokens: 300,
      temperature: 0.3,
      response_format: { type: 'json_object' }
    });
    
    // Śledzenie kosztów
    const inputTokens = completion.usage.prompt_tokens;
    const outputTokens = completion.usage.completion_tokens;
    addCost('gpt-4o-mini', inputTokens, outputTokens, 'Analiza sentymentu');
    
    const raw = completion.choices[0].message.content;
    const parsed = parseAssistantJson(raw);
    console.log('✅ Analiza sentymentu zakończona');
    return parsed;
  } catch (error) {
    console.error('❌ Błąd analizy sentymentu:', error);
    return { sentiment: "neutralny", intensity: 5, reason: "Nie udało się przeanalizować" };
  }
}

// Funkcja do generowania pytań (używa GPT-4o-mini z limitem 128k tokenów)
async function generateQuestions(transcription, summary = null) {
  try {
    console.log('❓ Generuję pytania...');
    
    // GPT-4o-mini ma limit 128k tokenów, więc możemy użyć pełnej transkrypcji
    const transcriptionLength = transcription.length;
    const estimatedTokens = Math.ceil(transcriptionLength / 4);
    
    let contentToAnalyze = transcription;
    
    // Jeśli transkrypcja jest dłuższa niż 500k znaków (≈125k tokenów), użyj streszczenia
    if (estimatedTokens > 125000) {
      if (summary) {
        console.log('📝 Transkrypcja bardzo długa (>125k tokenów), używam streszczenia');
        contentToAnalyze = summary;
      } else {
        console.log('⚠️ Transkrypcja bardzo długa, używam pierwszych 500k znaków');
        contentToAnalyze = transcription.substring(0, 500000);
      }
    } else {
      console.log(`📝 Używam pełnej transkrypcji (${estimatedTokens.toLocaleString()} tokenów)`);
    }
    
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini", // GPT-4o-mini ma limit 128k tokenów
      messages: [
        {
          role: "system",
          content: "Jesteś ekspertem w tworzeniu pytań. Na podstawie poniższego tekstu wygeneruj 3-5 pytań, które:\n- Sprawdzają zrozumienie głównych tematów\n- Są różnorodne (otwarte i zamknięte)\n- Mogą być użyte do testów lub dyskusji\nOdpowiedz w formacie listy."
        },
        {
          role: "user",
          content: `Wygeneruj pytania na podstawie poniższego tekstu:\n\n${contentToAnalyze}`
        }
      ],
      max_tokens: 500,
      temperature: 0.6
    });
    
    // Śledzenie kosztów
    const inputTokens = completion.usage.prompt_tokens;
    const outputTokens = completion.usage.completion_tokens;
    addCost('gpt-4o-mini', inputTokens, outputTokens, 'Generowanie pytań');
    
    console.log('✅ Pytania wygenerowane');
    return completion.choices[0].message.content;
  } catch (error) {
    console.error('❌ Błąd generowania pytań:', error);
    throw error;
  }
}

// Funkcja do tłumaczenia
async function translateText(text, targetLanguage = 'en') {
  try {
    console.log(`🌍 Tłumaczę na ${targetLanguage}...`);
    
    const completion = await openai.chat.completions.create({
      model: "gpt-3.5-turbo",
      messages: [
        {
          role: "system",
          content: `Jesteś ekspertem w tłumaczeniach. Przetłumacz poniższy tekst na język ${targetLanguage}. Zachowaj oryginalny styl i ton.`
        },
        {
          role: "user",
          content: `Przetłumacz ten tekst na język ${targetLanguage}:\n\n${text}`
        }
      ],
      max_tokens: 1000,
      temperature: 0.3
    });
    
    // Śledzenie kosztów
    const inputTokens = completion.usage.prompt_tokens;
    const outputTokens = completion.usage.completion_tokens;
    addCost('gpt-3.5-turbo', inputTokens, outputTokens, `Tłumaczenie na ${targetLanguage}`);
    
    console.log('✅ Tłumaczenie zakończone');
    return completion.choices[0].message.content;
  } catch (error) {
    console.error('❌ Błąd tłumaczenia:', error);
    throw error;
  }
}

// Endpoint do przetwarzania plików
app.post('/api/process', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Brak pliku' });
    }

    if (!isOpenAiKeyConfigured()) {
      try {
        await fs.remove(req.file.path);
      } catch (_) { /* ignore */ }
      return res.status(401).json({
        error: 'Brak skonfigurowanego klucza OpenAI',
        code: 'OPENAI_KEY_MISSING',
        hint: 'Ustaw klucz w aplikacji albo OPENAI_API_KEY w pliku .env w katalogu głównym projektu.'
      });
    }

    // Inicjalizacja postępu
    processingProgress = {
      isProcessing: true,
      currentStep: 'Rozpoczynam przetwarzanie...',
      progress: 0,
      startTime: Date.now(),
      estimatedTime: null,
      fileName: req.file.originalname
    };

    console.log(`📁 Przetwarzam plik: ${req.file.originalname}`);
    
    const inputPath = req.file.path;
    const isVideo = req.file.mimetype.startsWith('video/');
    let audioPath = inputPath;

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

    // Transkrypcja
    updateProgress('Transkrybuję audio (Whisper)...', 25);
    const transcription = await transcribeAudio(audioPath);
    
    // Generowanie streszczenia
    updateProgress('Generuję streszczenie (GPT-4o)...', 50);
    const summary = await generateSummary(transcription);
    
    // Generowanie kluczowych punktów (używamy streszczenia dla długich transkrypcji)
    updateProgress('Generuję kluczowe punkty...', 65);
    const keyPoints = await generateKeyPoints(transcription, summary);
    
    // Analiza sentymentu (używamy streszczenia dla długich transkrypcji)
    updateProgress('Analizuję sentyment...', 75);
    const sentiment = await analyzeSentiment(transcription, summary);
    
    // Generowanie pytań (używamy streszczenia dla długich transkrypcji)
    updateProgress('Generuję pytania...', 85);
    const questions = await generateQuestions(transcription, summary);

    // Czyszczenie plików tymczasowych
    try {
      await fs.remove(inputPath);
      if (isVideo && audioPath !== inputPath) {
        await fs.remove(audioPath);
      }
      
      // Dodatkowe czyszczenie - usuń pliki starsze niż 1 godzina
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

    // Finalizacja postępu
    updateProgress('Finalizuję wyniki...', 100);
    processingProgress.isProcessing = false;

    res.json({
      success: true,
      transcription,
      summary,
      keyPoints: keyPoints.split('\n').filter(point => point.trim()),
      sentiment,
      questions: questions.split('\n').filter(q => q.trim()),
      originalFileName: req.file.originalname
    });

  } catch (error) {
    console.error('❌ Błąd przetwarzania:', error);
    processingProgress.isProcessing = false;
    processingProgress.currentStep = 'Błąd przetwarzania';
    res.status(500).json({ 
      error: 'Błąd podczas przetwarzania pliku',
      details: error.message 
    });
  }
});

// Endpoint do przetwarzania plików z GPT-4o-mini
app.post('/api/process-mini', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Brak pliku' });
    }

    if (!isOpenAiKeyConfigured()) {
      try {
        await fs.remove(req.file.path);
      } catch (_) { /* ignore */ }
      return res.status(401).json({
        error: 'Brak skonfigurowanego klucza OpenAI',
        code: 'OPENAI_KEY_MISSING',
        hint: 'Ustaw klucz w aplikacji albo OPENAI_API_KEY w pliku .env w katalogu głównym projektu.'
      });
    }

    // Inicjalizacja postępu
    processingProgress = {
      isProcessing: true,
      currentStep: 'Rozpoczynam przetwarzanie (GPT-4o-mini)...',
      progress: 0,
      startTime: Date.now(),
      estimatedTime: null,
      fileName: req.file.originalname
    };

    console.log(`📁 Przetwarzam plik (GPT-4o-mini): ${req.file.originalname}`);
    
    const inputPath = req.file.path;
    const isVideo = req.file.mimetype.startsWith('video/');
    let audioPath = inputPath;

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

    // Transkrypcja
    updateProgress('Transkrybuję audio (Whisper)...', 25);
    const transcription = await transcribeAudio(audioPath);
    
    // Generowanie streszczenia z GPT-4o-mini
    updateProgress('Generuję streszczenie (GPT-4o-mini)...', 50);
    const summary = await generateSummaryMini(transcription);
    
    // Generowanie kluczowych punktów (używamy streszczenia dla długich transkrypcji)
    updateProgress('Generuję kluczowe punkty...', 65);
    const keyPoints = await generateKeyPoints(transcription, summary);
    
    // Analiza sentymentu (używamy streszczenia dla długich transkrypcji)
    updateProgress('Analizuję sentyment...', 75);
    const sentiment = await analyzeSentiment(transcription, summary);
    
    // Generowanie pytań (używamy streszczenia dla długich transkrypcji)
    updateProgress('Generuję pytania...', 85);
    const questions = await generateQuestions(transcription, summary);

    // Czyszczenie plików tymczasowych
    try {
      await fs.remove(inputPath);
      if (isVideo && audioPath !== inputPath) {
        await fs.remove(audioPath);
      }
      
      // Dodatkowe czyszczenie - usuń pliki starsze niż 1 godzina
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

    // Finalizacja postępu
    updateProgress('Finalizuję wyniki...', 100);
    processingProgress.isProcessing = false;

    res.json({
      success: true,
      transcription,
      summary,
      keyPoints: keyPoints.split('\n').filter(point => point.trim()),
      sentiment,
      questions: questions.split('\n').filter(q => q.trim()),
      originalFileName: req.file.originalname,
      model: 'gpt-4o-mini'
    });

  } catch (error) {
    console.error('❌ Błąd przetwarzania (GPT-4o-mini):', error);
    processingProgress.isProcessing = false;
    processingProgress.currentStep = 'Błąd przetwarzania';
    res.status(500).json({ 
      error: 'Błąd podczas przetwarzania pliku',
      details: error.message 
    });
  }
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