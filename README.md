# Gen Podsum AI - Generator Podsumowań Audio-Wideo

Aplikacja React do generowania podsumowań z plików audio/wideo. Aplikacja zamienia nagrania na tekst (transkrypcja) i tworzy streszczenia oraz najważniejsze punkty.

## 🚀 Status projektu

### V1 (Audio Only) - GOTOWE ✅
- ✅ Upload plików audio/wideo
- ✅ Ekstrakcja audio z wideo
- ✅ Transkrypcja (Whisper API) - symulacja
- ✅ Streszczenie i lista najważniejszych punktów (GPT) - symulacja
- ✅ Pasek postępu
- ✅ Kopiowanie i pobieranie wyników

### V2 (AI Integration) - GOTOWE ✅
- ✅ **Backend Node.js/Express** z integracją API
- ✅ **Whisper API** - rzeczywista transkrypcja audio
- ✅ **GPT API** - inteligentne streszczenia i kluczowe punkty
- ✅ **Konwersja wideo na audio** - automatyczna ekstrakcja ścieżki audio
- ✅ **Obsługa wielu formatów** - MKV, MP4, AVI, MOV, WMV, FLV, WebM, M4V, 3GP, OGV, TS, MTS, M2TS
- ✅ **Bezpieczeństwo** - walidacja plików, limity rozmiaru, CORS
- ✅ **Automatyczne uruchamianie** - skrypty dla Windows

**📖 Dokumentacja V2:** [README_V2.md](./README_V2.md)

## 📈 Plan rozwoju

### V3 – Audio + Wizja
- Analiza wizualna nagrań (OCR lub GPT Vision)
- Wyciąganie kodu i slajdów z prezentacji
- Pole z kodem do łatwego kopiowania
- Krótki opis kodu (1–2 zdania)

### V4 – Opcje zaawansowane
- Wybór języka streszczenia
- Ustalanie długości streszczenia (krótkie/długie)
- Eksport streszczenia (TXT, PDF, DOCX)
- Timestamps w transkrypcji

### V5 – UX i optymalizacja
- Obsługa większych plików (chunking)
- Cache i historia przetwarzania
- Tryb PWA (aplikacja mobilna)
- Real-time progress updates

### V6 – Funkcje dodatkowe
- Logowanie i zapisywanie streszczeń w profilu użytkownika
- Import z YouTube i wyszukiwanie w transkrypcji
- API rate limiting i monitoring

## 🛠️ Instalacja

### Szybkie uruchomienie V2

**Windows:**
```bash
# Uruchom skrypt automatyczny
start_v2.bat
# lub
powershell -ExecutionPolicy Bypass -File start_v2.ps1
```

### Ręczna instalacja

#### Wymagania
- Node.js (wersja 16 lub nowsza)
- OpenAI API Key
- npm lub yarn

#### Kroki instalacji

1. **Zainstaluj Node.js**
   - Pobierz z [nodejs.org](https://nodejs.org/)

2. **Sklonuj projekt**
   ```bash
   git clone <repository-url>
   cd Gen_Podsum_AI
   ```

3. **Skonfiguruj API Keys**
   ```bash
   cd server
   cp env.example .env
   # Edytuj .env i dodaj OPENAI_API_KEY
   ```

4. **Zainstaluj zależności**
   ```bash
   # Backend
   cd server
   npm install
   
   # Frontend
   cd ..
   npm install
   ```

5. **Uruchom aplikację**
   ```bash
   # Terminal 1 - Backend
   cd server
   npm start
   
   # Terminal 2 - Frontend
   npm start
   ```

6. **Otwórz przeglądarkę**
   - Frontend: http://localhost:3000
   - Backend: http://localhost:5000

## 📁 Struktura projektu

```
Gen_Podsum_AI/
├── src/                    # Frontend React
│   ├── App.jsx            # Główny komponent aplikacji
│   ├── App.css            # Style CSS
│   ├── index.jsx          # Punkt wejścia aplikacji
│   └── index.css          # Globalne style
├── server/                 # Backend Node.js
│   ├── server.js          # Główny serwer Express
│   ├── package.json       # Zależności backend
│   ├── .env              # Zmienne środowiskowe
│   └── .gitignore        # Git ignore dla backend
├── public/                 # Pliki publiczne
│   ├── index.html         # Główny plik HTML
│   └── manifest.json      # Manifest PWA
├── package.json           # Zależności frontend
├── tsconfig.json          # Konfiguracja TypeScript
├── start_v2.bat          # Skrypt uruchomienia (Windows)
├── start_v2.ps1          # Skrypt uruchomienia (PowerShell)
├── README_V2.md          # Dokumentacja V2
└── README.md             # Ta dokumentacja
```

## 🛠️ Technologie

### Frontend
- **React 18** - Framework UI
- **JavaScript/JSX** - Logika aplikacji
- **CSS3** - Stylowanie
- **HTML5** - Struktura

### Backend
- **Node.js** - Runtime JavaScript
- **Express.js** - Framework serwera
- **OpenAI API** - Whisper (transkrypcja) + GPT (streszczenie)
- **FFmpeg** - Konwersja wideo na audio
- **Multer** - Obsługa upload plików
- **CORS** - Cross-origin resource sharing

## 🔌 API Integration (V2 - Zaimplementowane)

### Backend Endpoints

#### POST `/api/process`
Przetwarza plik audio/wideo i zwraca transkrypcję, streszczenie i kluczowe punkty.

**Request:**
```javascript
const formData = new FormData();
formData.append('file', audioVideoFile);

const response = await fetch('http://localhost:5000/api/process', {
  method: 'POST',
  body: formData
});
```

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

#### GET `/api/health`
Sprawdza status serwera.

### Obsługiwane formaty
- **Audio:** MP3, WAV, M4A, AAC, OGG
- **Video:** MP4, AVI, MOV, WMV, FLV, WebM, M4V, 3GP, OGV, TS, MTS, M2TS, MKV

### Bezpieczeństwo
- Limit rozmiaru pliku: 100MB
- Walidacja typów plików
- Automatyczne czyszczenie plików tymczasowych
- CORS skonfigurowany dla localhost

## 🚀 Rozwój

### Dodanie nowych funkcjonalności

1. **V3 - Audio + Wizja**
   - Dodaj komponenty do analizy wizualnej
   - Integracja z GPT Vision API
   - Komponent do wyświetlania kodu

2. **V4 - Opcje zaawansowane**
   - Dodaj selektor języka
   - Dodaj opcje długości streszczenia
   - Implementuj eksport PDF/DOCX

3. **V5 - UX i optymalizacja**
   - Dodaj cache dla wyników
   - Implementuj PWA
   - Optymalizuj obsługę dużych plików

### 🐛 Rozwiązywanie problemów

#### Błąd: "OPENAI_API_KEY is not defined"
- Sprawdź czy plik `.env` istnieje w katalogu `server/`
- Upewnij się, że klucz API jest poprawnie ustawiony

#### Błąd: "Port 5000 is already in use"
- Zmień port w pliku `server/.env`: `PORT=5001`
- Zaktualizuj `API_BASE_URL` w `src/App.jsx`

#### Błąd konwersji wideo
- Upewnij się, że plik wideo nie jest uszkodzony
- Sprawdź czy format jest obsługiwany

## Licencja

MIT License - zobacz plik LICENSE dla szczegółów.

## Autor

Gen Podsum AI Team 