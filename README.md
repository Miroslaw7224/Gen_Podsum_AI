# 🎙 Gen Podsum AI

[![Wersja](https://img.shields.io/badge/wersja-3.0.0-blue.svg)]()
[![Stack](https://img.shields.io/badge/stack-React%20%7C%20TypeScript%20%7C%20Node.js%20%7C%20Express-333.svg)](https://react.dev/)
[![Licencja](https://img.shields.io/badge/licencja-MIT-green.svg)]()
[![Status](https://img.shields.io/badge/status-demo-orange.svg)]()

## 📌 O projekcie

**Gen Podsum AI** to aplikacja webowa do transkrypcji nagrań audio i wideo z podsumowaniem i analizą sentymentu: wgrywasz plik, a w odpowiedzi dostajesz transkrypcję (OpenAI `gpt-transcribe`), streszczenie z kluczowymi punktami, analizę sentymentu oraz listę pytań wygenerowanych przez modele OpenAI (`gpt-6-luna` / `gpt-6.1-terra`).

Aktualna wersja (**V2**, v3.0.0) składa się z frontendu React + TypeScript (Create React App) oraz backendu Node.js / Express. Backend przetwarza pliki przy użyciu `ffmpeg`, wysyła je do OpenAI i śledzi koszty. Klucz **OpenAI API** trzymany jest po stronie serwera (plik `.env` albo wpis w aplikacji, ważny do zatrzymania procesu Node).

## ✨ Funkcje

- **Transkrypcja** — OpenAI `gpt-transcribe`, z ponawianiem prób (retry) przy błędach sieci i timeoutach
- **Język nagrania** — polski (domyślnie) lub angielski, dla plików i linków; transkrypcja w języku nagrania, streszczenie i analizy po polsku
- **YouTube** — zamiast pliku możesz wkleić link do filmu; serwer pobiera samo audio (`yt-dlp`), pokazuje przed startem tytuł, długość i szacowany koszt, a po przetworzeniu usuwa plik
- **Długie pliki** — przyjmuje pliki do **5 GB**; wideo jest konwertowane do audio (`ffmpeg`), audio powyżej ~24 MB kompresowane, a długie nagrania dzielone na części po 20 minut (limit API transkrypcji to 25 MB)
- **Streszczenie + kluczowe punkty** — tryb ekonomiczny `gpt-6-luna` (domyślny) lub tryb jakość `gpt-6.1-terra` (wybór w UI); punkty, sentyment i pytania zawsze na `gpt-6-luna`
- **Analiza sentymentu** — ocena, natężenie i uzasadnienie
- **Pytania do materiału** — lista pytań wygenerowanych z treści nagrania
- **Postęp przetwarzania** — pasek postępu i szacowany czas (`GET /api/progress`)
- **Szacowanie kosztów** — orientacyjny koszt przed uruchomieniem oraz historia zużycia i kosztów w sesji serwera
- **Eksport** — kopiowanie do schowka i pobieranie transkrypcji oraz streszczenia jako pliki `.txt`
- **Formaty** — audio i wideo (m.in. MP3, MP4, MKV, AVI, MOV, WMV, FLV, WebM, M4V, 3GP, OGV, TS, MTS, M2TS); serwer odrzuca typy MIME spoza listy dozwolonych

## 🖥 Demo

**Konfiguracja i upload** — klucz API, koszty, formaty, wybór modelu, plik do przetworzenia:

![Konfiguracja i upload — Gen Podsum AI](docs/Demo1.png)

**Wyniki** — najważniejsze punkty oraz analiza sentymentu:

![Wyniki — kluczowe punkty i sentyment](docs/Demo2.png)

> Zrzuty pochodzą z wcześniejszej wersji interfejsu i mogą różnić się od aktualnego wyglądu.

## 🛠 Tech Stack

| Warstwa        | Technologia                                                                    |
|----------------|--------------------------------------------------------------------------------|
| Frontend       | React 18 + TypeScript, Create React App (`react-scripts` 5.0.1), port **3000** |
| Backend        | Node.js, Express 4, multer, `ffmpeg-static` + `fluent-ffmpeg`, port **5001**   |
| Transkrypcja   | OpenAI `gpt-transcribe`                                                        |
| Analiza        | `gpt-6-luna` / `gpt-6.1-terra` (SDK `openai` v4)                               |
| Konfiguracja   | plik `.env` w katalogu głównym repozytorium; brak bazy danych                  |

## 🚀 Uruchomienie

Wymagany jest Node.js oraz klucz OpenAI (<https://platform.openai.com/api-keys>).

1. **Sklonuj repozytorium**
   ```bash
   git clone https://github.com/Miroslaw7224/Gen_Podsum_AI.git
   cd Gen_Podsum_AI
   ```
2. **Utwórz plik `.env`** w katalogu głównym (obok `README.md`) na podstawie wzoru:
   ```bash
   cp .env.example .env
   ```
   Wpisz w nim `OPENAI_API_KEY=sk-...`. Możesz też zostawić placeholder i wkleić klucz w aplikacji. Backend startuje także bez klucza.
3. **Najprościej — jedna komenda (Linux / WSL / macOS)**, z katalogu głównego:
   ```bash
   npm run dev      # albo: ./start.sh
   ```
   Skrypt w razie potrzeby instaluje zależności, startuje backend (5001) i frontend (3000) w jednym terminalu; **Ctrl+C** zatrzymuje oba. Kroki 4–5 poniżej to wariant ręczny w dwóch terminalach.

4. **Uruchom backend** (port 5001):
   ```bash
   cd server
   npm install
   npm start
   ```
5. **Uruchom frontend** w osobnym terminalu, z katalogu głównego (port 3000):
   ```bash
   npm install
   PORT=3000 npm start   # PORT z .env dotyczy backendu; bez tego React próbuje zająć 5001
   ```
6. Otwórz <http://localhost:3000>.

Repozytorium ma **dwa** pliki `package.json`: w katalogu głównym (frontend) i w `server/` (backend), dlatego `npm install` trzeba wykonać w obu miejscach. Adres backendu jest ustawiony na stałe w `src/App.tsx` (`http://localhost:5001`), więc `PORT` w `.env` musi pozostać równy `5001`.

> **Skrypty `start_v2.ps1` / `start_v2.bat`** (Windows) uruchamiają oba procesy naraz, ale mają znane błędy: wypisują backend pod portem 5000 (faktyczny to 5001) i szukają `server/env.example`, którego nie ma w repozytorium. Do uruchamiania używaj kroków powyżej.

### YouTube (`yt-dlp`)

Źródło „Link YouTube” wymaga programu `yt-dlp`. `./start.sh` pobiera go w razie potrzeby; ręcznie (także na Windows):

```bash
cd server
npm run setup:ytdlp   # zapisuje server/bin/yt-dlp i sprawdza sumę SHA-256
```

- YouTube często się zmienia. Gdy pobieranie przestanie działać, uruchom tę komendę ponownie, żeby zaktualizować `yt-dlp`.
- Własną instalację wskażesz przez `YTDLP_PATH` w `.env`. Do obsługi YouTube `yt-dlp` używa tego samego Node, który uruchamia serwer (zalecany Node 22+).
- Obsługiwane są pojedyncze filmy (także Shorts) do 240 min (`YOUTUBE_MAX_DURATION_MIN`). Playlisty bez wskazanego filmu, transmisje na żywo oraz filmy prywatne i wymagające logowania nie są obsługiwane.
- Pobieraj tylko materiały, do których masz prawo; zasady korzystania określa regulamin YouTube.

## 🔌 API backendu

| Metoda i ścieżka                                                  | Opis                                                                          |
|-------------------------------------------------------------------|-------------------------------------------------------------------------------|
| `POST /api/process`                                               | pełna analiza pliku, streszczenie w trybie jakość (`gpt-6.1-terra`)           |
| `POST /api/process-mini`                                          | to samo, streszczenie w trybie ekonomicznym (`gpt-6-luna`)                    |
| `POST /api/youtube/info`                                          | tytuł, długość i szacowany koszt filmu (`{ "url" }`)                         |
| `POST /api/process-youtube`                                       | pobranie audio z YouTube i pełna analiza (`{ "url", "mode": "economy" lub "quality" }`) |
| `GET  /api/models`                                                | modele używane przez backend                                                  |
| `GET  /api/progress`                                              | postęp aktualnie przetwarzanego pliku                                         |
| `POST /api/costs/estimate`                                        | szacowanie kosztów dla pliku                                                  |
| `GET  /api/costs`, `POST /api/costs/reset`                        | statystyki kosztów i ich reset                                                |
| `POST /api/translate`                                             | tłumaczenie tekstu                                                            |
| `GET  /api/health`                                                | status serwera                                                                |
| `GET  /api/check-key`, `POST /api/set-key`, `POST /api/clear-key` | sprawdzenie, ustawienie i usunięcie klucza OpenAI                             |

Endpointy przetwarzające (`/api/process`, `/api/process-mini`, `/api/process-youtube`) przyjmują opcjonalne pole `language`: `pl` (domyślnie) lub `en`.

## 🔐 Bezpieczeństwo klucza API

- Klucz **nie** powinien trafiać do kodu źródłowego, commitów ani historii **git** (plik `.env` nie może być commitowany).
- Klucz żyje po stronie serwera: w `.env` albo w pamięci procesu po wpisaniu go w aplikacji (`POST /api/set-key`) i znika po restarcie Node.
- Projekt jest **do demo i własnego użytku**: serwer nie ma uwierzytelniania użytkowników, więc **nie** wystawiaj go publicznie z własnym kluczem.

## 💰 Szacowane koszty OpenAI

Ceny API się zmieniają — poniżej **orientacyjne** wartości do planowania budżetu:

| Model            | Cena (stan na 11.2026)                       |
|------------------|----------------------------------------------|
| `gpt-transcribe` | **$0.0045 / min** audio                      |
| `gpt-6-luna`     | $0.10 / 1M tokenów wejścia, $0.50 / 1M wyjścia |
| `gpt-6.1-terra`  | $1.00 / 1M tokenów wejścia, $5.00 / 1M wyjścia |

Godzinne nagranie kosztuje orientacyjnie **ok. $0.28** (z czego ~$0.27 to transkrypcja). Modele można zmienić w `.env` (`OPENAI_TRANSCRIBE_MODEL`, `OPENAI_QUALITY_MODEL`, `OPENAI_ECONOMY_MODEL`); przy zmianie zaktualizuj cennik w `server/server.js` (`TOKEN_PRICING`).

*Szczegóły: [OpenAI Pricing](https://developers.openai.com/api/docs/pricing).*

## 📁 Struktura projektu

```
Gen_Podsum_AI/
├── package.json        # frontend (react-scripts)
├── .env.example        # wzór zmiennych środowiskowych (kopiuj do .env)
├── src/                # frontend: App.tsx, LandingPage.tsx, style
├── public/             # szablon CRA
├── server/
│   ├── server.js       # backend Express (domyślnie port 5001)
│   ├── youtube.js      # pobieranie audio z YouTube (yt-dlp)
│   ├── scripts/        # instalator yt-dlp
│   ├── bin/            # pobrany yt-dlp (poza gitem)
│   ├── package.json
│   └── uploads/        # pliki tymczasowe (czyszczone automatycznie)
├── start_v2.bat        # launcher Windows (patrz uwaga w „Uruchomienie”)
├── start_v2.ps1        # launcher PowerShell
├── docs/
│   ├── README.md       # plany rozwoju (bez opisu bieżącej wersji)
│   ├── Demo1.png       # zrzut: konfiguracja, upload, wybór modelu
│   └── Demo2.png       # zrzut: wyniki (punkty, sentyment)
└── README.md           # ten plik
```

## 🗺 Roadmap

Krótkie kierunki — **szczegóły i długoterminowe pomysły**: [docs/README.md](docs/README.md).

- [x] Backend (Node.js / Express) z kluczem po stronie serwera
- [x] Obsługa plików **> 25 MB** (kompresja i dzielenie na części)
- [ ] **Historia analiz** w `localStorage` lub zapis po stronie serwera
- [ ] Eksport wyników do PDF / DOCX (dziś tylko `.txt`)
- [ ] Znaczniki czasu (timestamps) w transkrypcji

## 👤 Autor

**Mirosław** — [GitHub @Miroslaw7224](https://github.com/Miroslaw7224)  
Email: [miro.job7224@gmail.com](mailto:miro.job7224@gmail.com)
