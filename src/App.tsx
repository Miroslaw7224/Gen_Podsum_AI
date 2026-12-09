import React, { useState, useEffect, useRef } from 'react';
import { Upload, FileAudio, FileVideo, Mic, Download, Copy, Check, DollarSign, RefreshCw, Calculator } from 'lucide-react';
import LandingPage from './LandingPage';
import './App.css';

interface SummaryResult {
  transcription: string;
  summary: string;
  keyPoints: string[];
  sentiment: {
    sentiment: string;
    intensity: number;
    reason: string;
  };
  questions: string[];
}

interface CostData {
  totalCost: number;
  totalTokens: number;
  requests: number;
  lastReset: string;
  history: Array<{
    timestamp: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cost: number;
    description: string;
  }>;
}

interface CostEstimate {
  estimatedDurationMinutes: number;
  estimatedTokens: number;
  models: ModelConfig;
  estimates: {
    transcription: { model: string; cost: number; description: string; needsCompression?: boolean };
    quality_summary: { model: string; inputTokens: number; outputTokens: number; cost: number; description: string };
    economy_summary: { model: string; inputTokens: number; outputTokens: number; cost: number; description: string };
    analysis: { model: string; inputTokens: number; outputTokens: number; cost: number; description: string };
  };
  needsCompression?: boolean;
  totalCostQuality: number;
  totalCostEconomy: number;
  breakdown: {
    transcription: number;
    quality_summary: number;
    economy_summary: number;
    analysis: number;
  };
}

interface ModelConfig {
  transcribe: string;
  quality: string;
  economy: string;
}

const DEFAULT_MODELS: ModelConfig = {
  transcribe: 'gpt-transcribe',
  quality: 'gpt-6.1-terra',
  economy: 'gpt-6-luna'
};

interface YouTubePreview {
  video: {
    id: string;
    title: string;
    uploader: string;
    durationSeconds: number;
    thumbnail: string | null;
  };
  estimate: CostEstimate;
}

const formatDuration = (seconds: number) => {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

interface ProcessingProgress {
  isProcessing: boolean;
  currentStep: string;
  progress: number;
  startTime: number | null;
  estimatedTime: number | null;
  fileName: string;
}

function App() {
  const [showLanding, setShowLanding] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<'file' | 'youtube'>('file');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubePreview, setYoutubePreview] = useState<YouTubePreview | null>(null);
  const [isCheckingVideo, setIsCheckingVideo] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<SummaryResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [costs, setCosts] = useState<CostData | null>(null);
  const [showCosts, setShowCosts] = useState(false);
  const [costEstimate, setCostEstimate] = useState<CostEstimate | null>(null);
  const [showEstimate, setShowEstimate] = useState(false);
  const [selectedModel, setSelectedModel] = useState<'quality' | 'economy'>('economy');
  const [language, setLanguage] = useState<'pl' | 'en'>('pl');
  const [models, setModels] = useState<ModelConfig>(DEFAULT_MODELS);
  const [processingProgress, setProcessingProgress] = useState<ProcessingProgress>({
    isProcessing: false,
    currentStep: '',
    progress: 0,
    startTime: null,
    estimatedTime: null,
    fileName: ''
  });
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [showApiKeyInput, setShowApiKeyInput] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiKeyMessage, setApiKeyMessage] = useState('');
  
  // Konfiguracja API
  const API_BASE_URL = 'http://localhost:5001';

  /** true od kliknięcia „Generuj” do końca fetch — podczas uploadu serwer jeszcze nie ustawia processingProgress */
  const jobInFlightRef = useRef(false);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setResult(null);
    }
  };

  const canSubmit = source === 'file' ? !!file : !!youtubeUrl.trim();

  const checkVideo = async () => {
    if (!youtubeUrl.trim() || isCheckingVideo) return;

    setIsCheckingVideo(true);
    setError(null);
    setYoutubePreview(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/youtube/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Nie udało się pobrać danych filmu');
      setYoutubePreview({ video: data.video, estimate: data.estimate });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Nieznany błąd');
    } finally {
      setIsCheckingVideo(false);
    }
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;

    jobInFlightRef.current = true;
    setIsProcessing(true);
    setError(null);
    
    // Inicjalizuj postęp
    setProcessingProgress({
      isProcessing: true,
      currentStep: 'Rozpoczynam przetwarzanie...',
      progress: 0,
      startTime: Date.now(),
      estimatedTime: null,
      fileName: source === 'file' ? file!.name : youtubePreview?.video.title || youtubeUrl
    });

    // Poczekaj chwilę, żeby frontend zaktualizował się
    await new Promise(resolve => setTimeout(resolve, 100));

    try {
      let response: Response;
      if (source === 'youtube') {
        response = await fetch(`${API_BASE_URL}/api/process-youtube`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: youtubeUrl, mode: selectedModel, language })
        });
      } else {
        // Tworzenie FormData dla upload pliku
        const formData = new FormData();
        formData.append('file', file!);
        formData.append('language', language);

        // Wysyłanie pliku do API
        const endpoint = selectedModel === 'economy' ? '/api/process-mini' : '/api/process';
        response = await fetch(`${API_BASE_URL}${endpoint}`, {
          method: 'POST',
          body: formData,
        });
      }

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Błąd podczas przetwarzania pliku');
      }

      const result = await response.json();
      setResult(result);
      
      // Odśwież koszty po przetwarzaniu
      await fetchCosts();

    } catch (error) {
      console.error('Błąd podczas przetwarzania:', error);
      setError(error instanceof Error ? error.message : 'Nieznany błąd');
    } finally {
      jobInFlightRef.current = false;
      setIsProcessing(false);
      setProcessingProgress({
        isProcessing: false,
        currentStep: '',
        progress: 0,
        startTime: null,
        estimatedTime: null,
        fileName: ''
      });
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadText = (text: string, filename: string) => {
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Funkcje do zarządzania kosztami
  const fetchCosts = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/costs`);
      if (response.ok) {
        const data = await response.json();
        setCosts(data.costs);
      }
    } catch (error) {
      console.error('Błąd podczas pobierania kosztów:', error);
    }
  };

  const resetCosts = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/costs/reset`, {
        method: 'POST'
      });
      if (response.ok) {
        const data = await response.json();
        setCosts(data.costs);
        console.log('💰 Koszty zostały zresetowane');
      }
    } catch (error) {
      console.error('Błąd podczas resetowania kosztów:', error);
    }
  };

  // Sprawdź czy backend ma klucz API
  const checkApiKey = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/check-key`);
      if (response.ok) {
        const data = await response.json();
        setHasApiKey(data.hasKey);
      }
    } catch (error) {
      console.error('Błąd sprawdzania klucza API:', error);
      setHasApiKey(false);
    }
  };

  // Ustaw klucz API
  const setApiKey = async () => {
    if (!apiKeyInput.trim()) {
      setApiKeyMessage('Proszę wprowadzić klucz API');
      return;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/set-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: apiKeyInput })
      });

      if (response.ok) {
        setHasApiKey(true);
        setShowApiKeyInput(false);
        setApiKeyInput('');
        setApiKeyMessage('Klucz API został zapisany pomyślnie!');
        setTimeout(() => setApiKeyMessage(''), 3000);
      } else {
        const data = await response.json();
        setApiKeyMessage(data.error || 'Błąd podczas zapisywania klucza');
      }
    } catch (error) {
      setApiKeyMessage('Błąd połączenia z serwerem');
    }
  };

  const clearApiKey = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/clear-key`, { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setHasApiKey(false);
        setApiKeyMessage(typeof data.message === 'string' ? data.message : 'Klucz odłączony od serwera.');
        setTimeout(() => setApiKeyMessage(''), 5000);
        await checkApiKey();
      } else {
        setApiKeyMessage(data.error || 'Nie udało się odłączyć klucza');
      }
    } catch {
      setApiKeyMessage('Błąd połączenia z serwerem');
    }
  };

  // Pobierz modele używane przez backend
  const fetchModels = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/models`);
      if (response.ok) {
        const data = await response.json();
        if (data.models) setModels(data.models);
      }
    } catch (error) {
      console.error('Błąd pobierania listy modeli:', error);
    }
  };

  // Pobierz koszty, modele i sprawdź klucz przy załadowaniu komponentu
  useEffect(() => {
    fetchCosts();
    checkApiKey();
    fetchModels();
  }, []);

  // Postęp na żywo: polling dopóki trwa żądanie (upload + praca serwera).
  // Nie wolno uzależniać interwału od processingProgress.isProcessing — podczas uploadu
  // dużego pliku backend zwraca jeszcze isProcessing: false i nadpisywałby stan Reacta.
  useEffect(() => {
    if (!isProcessing) return;

    const pullProgress = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/progress`);
        if (!response.ok) return;
        const data = await response.json();
        const srv = data.progress as ProcessingProgress;
        const waitingUpload = jobInFlightRef.current && !srv.isProcessing;

        setProcessingProgress((prev) => ({
          ...srv,
          isProcessing: srv.isProcessing || jobInFlightRef.current,
          currentStep: waitingUpload
            ? (source === 'youtube' ? 'Łączenie z serwerem…' : 'Przesyłanie pliku na serwer…')
            : srv.currentStep || prev.currentStep,
          progress: srv.isProcessing ? srv.progress : waitingUpload ? Math.max(prev.progress, 3) : srv.progress,
          fileName: srv.fileName || prev.fileName,
          startTime: srv.startTime != null ? srv.startTime : prev.startTime,
          estimatedTime: srv.estimatedTime ?? prev.estimatedTime,
        }));
      } catch (e) {
        console.error('Błąd pobierania postępu:', e);
      }
    };

    void pullProgress();
    const interval = setInterval(() => void pullProgress(), 600);
    return () => clearInterval(interval);
  }, [isProcessing, source]);

  // Funkcja do szacowania kosztów
  const estimateCosts = async (fileSize: number, duration?: number, isVideo?: boolean) => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/costs/estimate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fileSize,
          duration,
          isVideo
        })
      });
      
      if (response.ok) {
        const data = await response.json();
        setCostEstimate(data.estimate);
        setShowEstimate(true);
      }
    } catch (error) {
      console.error('Błąd podczas szacowania kosztów:', error);
    }
  };

  if (showLanding) {
    return <LandingPage onStartApp={() => setShowLanding(false)} />;
  }

  return (
    <div className="App">
      <div className="container">
        <header className="header">
          <button 
            onClick={() => setShowLanding(true)} 
            className="back-to-landing"
            title="Powrót do strony głównej"
          >
            ← Strona główna
          </button>
          <h1>
            <Mic className="header-icon" />
            Gen Podsum AI
          </h1>
          <p>Generator podsumowań audio-wideo</p>
        </header>

        {/* Banner demonstracyjny */}
        {hasApiKey === false && (
          <div className="demo-banner">
            <div className="demo-banner-content">
              <div className="demo-banner-icon">💡</div>
              <div className="demo-banner-text">
                <strong>Brak klucza OpenAI na serwerze</strong>
                <p>
                  Najpierw możesz ustawić <code>OPENAI_API_KEY</code> w pliku <code>.env</code> w katalogu głównym projektu i zrestartować backend.
                  Jeśli nie ma poprawnego klucza w <code>.env</code>, wklej go poniżej — obowiązuje tak długo, jak działa backend (nie zapisuje się do pliku).
                </p>
              </div>
              <button 
                className="btn btn-ghost"
                onClick={() => setShowApiKeyInput(!showApiKeyInput)}
              >
                {showApiKeyInput ? 'Anuluj' : 'Dodaj klucz'}
              </button>
            </div>
            
            {showApiKeyInput && (
              <div className="api-key-form">
                <div className="field">
                  <label>OpenAI API Key</label>
                  <input
                    type="password"
                    placeholder="sk-proj-..."
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && setApiKey()}
                  />
                </div>
                <button className="btn btn-primary" onClick={setApiKey}>
                  Zapisz klucz
                </button>
                {apiKeyMessage && (
                  <div className={`api-key-message ${hasApiKey ? 'success' : 'error'}`}>
                    {apiKeyMessage}
                  </div>
                )}
                <p className="api-key-help">
                  Pobierz klucz z <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">platform.openai.com/api-keys</a>
                </p>
              </div>
            )}
            {apiKeyMessage && !showApiKeyInput && (
              <div className="api-key-message success api-key-banner-footer">{apiKeyMessage}</div>
            )}
          </div>
        )}

        {hasApiKey === true && (
          <div className="demo-banner success">
            <div className="demo-banner-content">
              <div className="demo-banner-icon">✓</div>
              <div className="demo-banner-text">
                <strong>API Key skonfigurowany</strong>
                <p>
                  Klucz pochodzi z pliku <code>.env</code> na serwerze albo został ustawiony w tej sesji w aplikacji — możesz przetwarzać pliki (transkrypcja + analiza OpenAI).
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost api-key-unlink"
                title="Usuwa klucz z pamięci serwera (nie edytuje pliku .env)"
                onClick={() => {
                  if (window.confirm('Odłączyć klucz OpenAI od tego serwera? Przetwarzanie AI będzie zablokowane do ponownego ustawienia klucza.')) {
                    void clearApiKey();
                  }
                }}
              >
                Odłącz klucz
              </button>
            </div>
          </div>
        )}

        {/* Komponent kosztów */}
        <div className="costs-widget">
          <div className="costs-header" onClick={() => setShowCosts(!showCosts)}>
            <DollarSign className="costs-icon" />
            <span>Koszty API: ${costs?.totalCost?.toFixed(6) || '0.000000'}</span>
            <span className="costs-toggle">{showCosts ? '▼' : '▶'}</span>
          </div>
          
          {showCosts && costs && (
            <div className="costs-details">
              <div className="costs-stats">
                <div className="cost-stat">
                  <strong>Łączny koszt:</strong> ${costs?.totalCost?.toFixed(6) || '0.000000'}
                </div>
                <div className="cost-stat">
                  <strong>Tokeny:</strong> {costs?.totalTokens?.toLocaleString() || '0'}
                </div>
                <div className="cost-stat">
                  <strong>Zapytania:</strong> {costs?.requests || 0}
                </div>
                <div className="cost-stat">
                  <strong>Ostatni reset:</strong> {costs?.lastReset ? new Date(costs.lastReset).toLocaleString('pl-PL') : 'Brak'}
                </div>
              </div>
              
              <div className="costs-actions">
                <button className="btn action-btn" onClick={fetchCosts}>
                  <RefreshCw />
                  Odśwież
                </button>
                <button className="btn action-btn danger" onClick={resetCosts}>
                  <RefreshCw />
                  Resetuj
                </button>
              </div>
              
                              {costs?.history?.length > 0 && (
                <div className="costs-history">
                  <h4>Historia kosztów:</h4>
                  <div className="history-list">
                    {costs?.history?.slice(-10).reverse().map((entry, index) => (
                      <div key={index} className="history-item">
                        <div className="history-time">
                          {new Date(entry.timestamp).toLocaleTimeString('pl-PL')}
                        </div>
                        <div className="history-model">{entry.model}</div>
                        <div className="history-description">{entry.description}</div>
                        <div className="history-cost">${entry.cost?.toFixed(6) || '0.000000'}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Komponent szacowania kosztów */}
        <div className="estimate-widget">
          <div className="estimate-header" onClick={() => setShowEstimate(!showEstimate)}>
            <Calculator className="estimate-icon" />
            <span>Szacowanie kosztów</span>
            <span className="estimate-toggle">{showEstimate ? '▼' : '▶'}</span>
          </div>
          
          {showEstimate && (
            <div className="estimate-details">
              <div className="estimate-input">
                <h4>Szacuj koszty przed przetwarzaniem:</h4>
                <div className="input-group">
                  <label>Rozmiar pliku (MB):</label>
                  <input 
                    type="number" 
                    id="file-size-input"
                    placeholder="np. 50"
                    min="0.1"
                    step="0.1"
                  />
                </div>
                <div className="input-group">
                  <label>Długość (minuty) - opcjonalne:</label>
                  <input 
                    type="number" 
                    id="duration-input"
                    placeholder="np. 10"
                    min="0.1"
                    step="0.1"
                  />
                </div>
                <div className="input-group">
                  <label>
                    <input type="checkbox" id="is-video-input" />
                    To plik wideo
                  </label>
                </div>
                <button 
                  className="btn action-btn"
                  onClick={() => {
                    const fileSize = parseFloat((document.getElementById('file-size-input') as HTMLInputElement)?.value || '0');
                    const duration = parseFloat((document.getElementById('duration-input') as HTMLInputElement)?.value || '0');
                    const isVideo = (document.getElementById('is-video-input') as HTMLInputElement)?.checked || false;
                    
                    if (fileSize > 0) {
                      estimateCosts(fileSize * 1024 * 1024, duration || undefined, isVideo);
                    }
                  }}
                >
                  <Calculator />
                  Szacuj koszty
                </button>
              </div>
              
              {costEstimate && (
                <div className="estimate-results">
                  <h4>Szacowane koszty:</h4>
                  <div className="estimate-summary">
                    <div className="estimate-stat">
                      <strong>Szacowana długość:</strong> {costEstimate?.estimatedDurationMinutes || 0} min
                    </div>
                    <div className="estimate-stat">
                      <strong>Szacowane tokeny:</strong> {costEstimate?.estimatedTokens?.toLocaleString() || '0'}
                    </div>
                    <div className="estimate-stat">
                      <strong>Koszt – tryb ekonomiczny ({models.economy}):</strong> ${costEstimate?.totalCostEconomy?.toFixed(6) || '0.000000'}
                    </div>
                    <div className="estimate-stat">
                      <strong>Koszt – tryb jakość ({models.quality}):</strong> ${costEstimate?.totalCostQuality?.toFixed(6) || '0.000000'}
                    </div>
                  </div>
                  
                  <div className="estimate-breakdown">
                    <h5>Szczegółowy podział:</h5>
                    <div className="breakdown-item">
                      <span>
                        🎤 Transkrypcja ({models.transcribe})
                        {costEstimate?.needsCompression && <span className="compression-warning"> ⚠️ (wymaga kompresji)</span>}
                      </span>
                      <span>${costEstimate?.breakdown?.transcription?.toFixed(6) || '0.000000'}</span>
                    </div>
                    <div className="breakdown-item">
                      <span>📝 Streszczenie ({models.economy}):</span>
                      <span>${costEstimate?.breakdown?.economy_summary?.toFixed(6) || '0.000000'}</span>
                    </div>
                    <div className="breakdown-item">
                      <span>📝 Streszczenie ({models.quality}):</span>
                      <span>${costEstimate?.breakdown?.quality_summary?.toFixed(6) || '0.000000'}</span>
                    </div>
                    <div className="breakdown-item">
                      <span>🔍 Analiza (punkty + sentyment + pytania, {models.economy}):</span>
                      <span>${costEstimate?.breakdown?.analysis?.toFixed(6) || '0.000000'}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="card">
          <h2>V3 - Advanced AI Analysis</h2>
          <p>Wgraj plik audio/wideo albo wklej link z YouTube i otrzymaj pełną analizę: transkrypcję, streszczenie, sentyment, pytania i więcej!</p>

          <div className="source-tabs">
            {(['file', 'youtube'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={`btn source-tab ${source === value ? 'active' : ''}`}
                aria-pressed={source === value}
                disabled={isProcessing || isCheckingVideo}
                onClick={() => {
                  setSource(value);
                  setError(null);
                }}
              >
                {value === 'file' ? 'Plik z dysku' : 'Link YouTube'}
              </button>
            ))}
          </div>

          {source === 'youtube' && (
            <div className="youtube-source">
              <div className="youtube-input-row">
                <input
                  type="url"
                  className="youtube-input"
                  aria-label="Link do filmu na YouTube"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={youtubeUrl}
                  disabled={isProcessing || isCheckingVideo}
                  onChange={(e) => {
                    setYoutubeUrl(e.target.value);
                    setYoutubePreview(null);
                    setResult(null);
                    setError(null);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && checkVideo()}
                />
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={checkVideo}
                  disabled={!youtubeUrl.trim() || isProcessing || isCheckingVideo}
                >
                  {isCheckingVideo ? 'Sprawdzam...' : 'Sprawdź film'}
                </button>
              </div>

              {youtubePreview && (
                <div className="youtube-preview">
                  {youtubePreview.video.thumbnail && (
                    <img src={youtubePreview.video.thumbnail} alt="" />
                  )}
                  <div>
                    <strong>{youtubePreview.video.title}</strong>
                    <span>
                      {youtubePreview.video.uploader} · {formatDuration(youtubePreview.video.durationSeconds)}
                    </span>
                    <span>
                      Szacowany koszt: ${(selectedModel === 'economy'
                        ? youtubePreview.estimate.totalCostEconomy
                        : youtubePreview.estimate.totalCostQuality).toFixed(4)}
                    </span>
                  </div>
                </div>
              )}

              <p className="youtube-note">
                Serwer pobiera tylko ścieżkę audio i usuwa ją po przetworzeniu. Przetwarzaj filmy, do których masz prawo.
              </p>
            </div>
          )}

          {source === 'file' && (
          <>
          <div className="supported-formats">
            <h4>Obsługiwane formaty:</h4>
            <div className="format-list">
              <div className="format-category">
                <strong>Audio:</strong> MP3, WAV, FLAC, AAC, OGG, M4A, WMA
              </div>
              <div className="format-category">
                <strong>Wideo:</strong> MP4, MKV, AVI, MOV, WMV, FLV, WebM, M4V, 3GP, OGV, TS, MTS, M2TS
              </div>
            </div>
          </div>
          
          <div className="upload-area">
            <input
              type="file"
              accept="audio/*,video/*,.mkv,.avi,.mov,.wmv,.flv,.webm,.m4v,.3gp,.ogv,.ts,.mts,.m2ts"
              onChange={handleFileChange}
              className="file-input"
              id="file-input"
            />
            <label htmlFor="file-input" className="upload-label">
              <Upload className="upload-icon" />
              <span>
                {file ? file.name : 'Wybierz plik audio/wideo (MP3, MP4, MKV, AVI, MOV, WMV, FLV, WebM, M4V, 3GP, OGV, TS, MTS, M2TS)'}
              </span>
              {file && (
                <span className="file-info">
                  {file.type.includes('audio') ? <FileAudio /> : <FileVideo />}
                  {(file.size / 1024 / 1024).toFixed(2)} MB
                </span>
              )}
            </label>
          </div>
          </>
          )}

          <div className="model-selection">
            <h4>Język nagrania:</h4>
            <div className="model-options language-options">
              {([['pl', 'Polski'], ['en', 'Angielski']] as const).map(([value, label]) => (
                <label key={value} className="model-option">
                  <input
                    type="radio"
                    name="language"
                    value={value}
                    checked={language === value}
                    disabled={isProcessing}
                    onChange={() => setLanguage(value)}
                  />
                  <div className="model-info">
                    <strong>{label}</strong>
                  </div>
                </label>
              ))}
            </div>
            <p className="language-note">
              Transkrypcja powstaje w języku nagrania, a streszczenie i analizy po polsku.
            </p>
          </div>

          <div className="model-selection">
            <h4>Wybierz model AI:</h4>
            <div className="model-options">
              <label className="model-option">
                <input
                  type="radio"
                  name="model"
                  value="economy"
                  checked={selectedModel === 'economy'}
                  onChange={() => setSelectedModel('economy')}
                />
                <div className="model-info">
                  <strong>{models.economy}</strong>
                  <span className="model-description">Szybki i ekonomiczny (zalecany)</span>
                </div>
              </label>
              <label className="model-option">
                <input
                  type="radio"
                  name="model"
                  value="quality"
                  checked={selectedModel === 'quality'}
                  onChange={() => setSelectedModel('quality')}
                />
                <div className="model-info">
                  <strong>{models.quality}</strong>
                  <span className="model-description">Lepsze streszczenie, wyższy koszt</span>
                </div>
              </label>
            </div>
          </div>

          <button
            className="btn submit-btn"
            onClick={handleSubmit}
            disabled={!canSubmit || isProcessing || isCheckingVideo}
          >
            {isProcessing ? 'Przetwarzanie...' : 'Generuj podsumowanie'}
          </button>

          {isProcessing && (
            <div className="progress-container">
              <div className="progress">
                <div 
                  className="progress-bar" 
                  style={{ width: `${processingProgress.progress}%` }}
                ></div>
              </div>
              <div className="progress-details">
                <p className="progress-text">
                  {processingProgress.progress}% - {processingProgress.currentStep}
                </p>
                {processingProgress.startTime && (
                  <div className="progress-stats">
                    <span className="progress-time">
                      ⏱️ Czas: {Math.round((Date.now() - processingProgress.startTime) / 1000)}s
                    </span>
                    {processingProgress.fileName && (
                      <span className="progress-file">
                        📁 {processingProgress.fileName}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="error-message">
              <p>❌ {error}</p>
            </div>
          )}
        </div>

        {result && (
          <>
            <div className="card">
              <h3>Transkrypcja</h3>
              <div className="result-content">
                <p>{result.transcription}</p>
                <div className="action-buttons">
                  <button
                    className="btn action-btn"
                    onClick={() => copyToClipboard(result.transcription)}
                  >
                    {copied ? <Check /> : <Copy />}
                    {copied ? 'Skopiowano!' : 'Kopiuj'}
                  </button>
                  <button
                    className="btn action-btn"
                    onClick={() => downloadText(result.transcription, 'transkrypcja.txt')}
                  >
                    <Download />
                    Pobierz
                  </button>
                </div>
              </div>
            </div>

            <div className="card">
              <h3>Streszczenie</h3>
              <div className="result-content">
                <p>{result.summary}</p>
                <div className="action-buttons">
                  <button
                    className="btn action-btn"
                    onClick={() => copyToClipboard(result.summary)}
                  >
                    {copied ? <Check /> : <Copy />}
                    {copied ? 'Skopiowano!' : 'Kopiuj'}
                  </button>
                  <button
                    className="btn action-btn"
                    onClick={() => downloadText(result.summary, 'streszczenie.txt')}
                  >
                    <Download />
                    Pobierz
                  </button>
                </div>
              </div>
            </div>

            <div className="card">
              <h3>Najważniejsze punkty</h3>
              <div className="result-content">
                <ul className="key-points">
                  {result.keyPoints.map((point, index) => (
                    <li key={index}>{point}</li>
                  ))}
                </ul>
                <div className="action-buttons">
                  <button
                    className="btn action-btn"
                    onClick={() => copyToClipboard(result.keyPoints.join('\n'))}
                  >
                    {copied ? <Check /> : <Copy />}
                    {copied ? 'Skopiowano!' : 'Kopiuj'}
                  </button>
                  <button
                    className="btn action-btn"
                    onClick={() => downloadText(result.keyPoints.join('\n'), 'kluczowe_punkty.txt')}
                  >
                    <Download />
                    Pobierz
                  </button>
                </div>
              </div>
            </div>

            <div className="card">
              <h3>Analiza sentymentu</h3>
              <div className="result-content">
                <div className="sentiment-analysis">
                  <div className="sentiment-item">
                    <strong>Sentyment:</strong> 
                    <span className={`sentiment-${result.sentiment.sentiment}`}>
                      {result.sentiment.sentiment}
                    </span>
                  </div>
                  <div className="sentiment-item">
                    <strong>Intensywność:</strong> 
                    <div className="intensity-bar">
                      <div 
                        className="intensity-fill" 
                        style={{ width: `${result.sentiment.intensity * 10}%` }}
                      ></div>
                    </div>
                    <span>{result.sentiment.intensity}/10</span>
                  </div>
                  <div className="sentiment-item">
                    <strong>Uzasadnienie:</strong> 
                    <p>{result.sentiment.reason}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <h3>Pytania do treści</h3>
              <div className="result-content">
                <ul className="questions-list">
                  {result.questions.map((question, index) => (
                    <li key={index}>{question}</li>
                  ))}
                </ul>
                <div className="action-buttons">
                  <button
                    className="btn action-btn"
                    onClick={() => copyToClipboard(result.questions.join('\n'))}
                  >
                    {copied ? <Check /> : <Copy />}
                    {copied ? 'Skopiowano!' : 'Kopiuj'}
                  </button>
                  <button
                    className="btn action-btn"
                    onClick={() => downloadText(result.questions.join('\n'), 'pytania.txt')}
                  >
                    <Download />
                    Pobierz
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default App; 