# Gen Podsum AI - V2 (AI Integration)

Generator podsumowań audio-wideo z integracją Whisper API + GPT API

## 🚀 Funkcjonalności V2

- ✅ **Upload plików audio/wideo** (MKV, MP4, AVI, MOV, WMV, FLV, WebM, M4V, 3GP, OGV, TS, MTS, M2TS)
- ✅ **Transkrypcja przez Whisper API** - rzeczywista transkrypcja audio
- ✅ **Streszczenie przez GPT API** - inteligentne podsumowanie treści
- ✅ **Kluczowe punkty** - wyodrębnienie najważniejszych informacji
- ✅ **Konwersja wideo na audio** - automatyczna ekstrakcja ścieżki audio
- ✅ **Kopiowanie i pobieranie wyników**

## 📋 Wymagania

- Node.js 16+ 
- OpenAI API Key
- FFmpeg (automatycznie instalowany przez ffmpeg-static)

## 🛠️ Instalacja i uruchomienie

### 1. Konfiguracja API Keys

```bash
# W katalogu server/
cp env.example .env
```

Edytuj plik `.env` i dodaj swój OpenAI API Key:
```env
OPENAI_API_KEY=your_openai_api_key_here
PORT=5000
```

### 2. Instalacja zależności backend

```bash
cd server
npm install
```

### 3. Uruchomienie backend

```bash
cd server
npm start
```

Backend będzie dostępny pod adresem: `http://localhost:5000`

### 4. Uruchomienie frontend

```bash
# W głównym katalogu projektu
npm start
```

Frontend będzie dostępny pod adresem: `http://localhost:3000`

## 🔧 Struktura projektu

```
Gen_Podsum_AI/
├── src/                    # Frontend React
│   ├── App.jsx            # Główny komponent aplikacji
│   └── App.css            # Style CSS
├── server/                 # Backend Node.js
│   ├── server.js          # Główny serwer Express
│   ├── package.json       # Zależności backend
│   └── .env              # Zmienne środowiskowe
├── package.json           # Zależności frontend
└── README_V2.md          # Ta dokumentacja
```

## 🌐 API Endpoints

### POST `/api/process`
Przetwarza plik audio/wideo i zwraca transkrypcję, streszczenie i kluczowe punkty.

**Request:**
- Content-Type: `multipart/form-data`
- Body: `file` (plik audio/wideo)

**Response:**
```json
{
  "success": true,
  "transcription": "Transkrypcja audio...",
  "summary": "Streszczenie treści...",
  "keyPoints": ["Punkt 1", "Punkt 2", "Punkt 3"],
  "originalFileName": "nazwa_pliku.mp4"
}
```

### GET `/api/health`
Sprawdza status serwera.

**Response:**
```json
{
  "status": "OK",
  "message": "Gen Podsum AI Backend działa poprawnie",
  "version": "2.0.0"
}
```

## 💡 Obsługiwane formaty

### Audio
- MP3, WAV, M4A, AAC, OGG

### Video
- MP4, AVI, MOV, WMV, FLV, WebM, M4V, 3GP, OGV, TS, MTS, M2TS, MKV

## 🔒 Bezpieczeństwo

- Limit rozmiaru pliku: 100MB
- Walidacja typów plików
- Automatyczne czyszczenie plików tymczasowych
- CORS skonfigurowany dla localhost

## 🐛 Rozwiązywanie problemów

### Błąd: "OPENAI_API_KEY is not defined"
- Sprawdź czy plik `.env` istnieje w katalogu `server/`
- Upewnij się, że klucz API jest poprawnie ustawiony

### Błąd: "Port 5000 is already in use"
- Zmień port w pliku `.env`: `PORT=5001`
- Zaktualizuj `API_BASE_URL` w `src/App.jsx`

### Błąd konwersji wideo
- Upewnij się, że plik wideo nie jest uszkodzony
- Sprawdź czy format jest obsługiwany

## 📈 Następne kroki (V3)

- [ ] Obsługa większych plików (chunking)
- [ ] Wiele języków (auto-detection)
- [ ] Timestamps w transkrypcji
- [ ] Eksport do różnych formatów (PDF, DOCX)
- [ ] Historia przetwarzania
- [ ] Użytkownicy i autoryzacja

## 📞 Wsparcie

W przypadku problemów sprawdź:
1. Logi serwera w konsoli
2. Network tab w DevTools przeglądarki
3. Status API: `http://localhost:5000/api/health` 