# 🎙 Gen Podsum AI

[![Wersja](https://img.shields.io/badge/wersja-1.0.0-blue.svg)]()
[![Stack](https://img.shields.io/badge/stack-HTML5%20%7C%20Vanilla%20JS%20%7C%20CSS3-333.svg)](https://developer.mozilla.org/)
[![Licencja](https://img.shields.io/badge/licencja-MIT-green.svg)]()
[![Status](https://img.shields.io/badge/status-demo-orange.svg)]()

## 📌 O projekcie

**Gen Podsum AI** to lekka aplikacja w przeglądarce: wgrywasz nagranie audio lub wideo, otrzymujesz transkrypcję (Whisper), streszczenie z kluczowymi punktami oraz analizę sentymentu przy użyciu modeli GPT.  
Klucz **OpenAI API** podajesz wyłącznie w interfejsie i jest on przechowywany w **`sessionStorage`** — **nie ma backendu**, danych na serwerze ani zapisu klucza w repozytorium.

## ✨ Funkcje

- **Transkrypcja** — OpenAI Whisper API  
- **Streszczenie + kluczowe punkty** — GPT-4o / GPT-4o-mini (wybór w UI)  
- **Analiza sentymentu** — na podstawie transkrypcji / treści  
- **Szacowanie kosztów** — orientacyjny koszt przed uruchomieniem przetwarzania  
- **Formaty** — typowe pliki **audio** (m.in. MP3, WAV, M4A, AAC, OGG, FLAC, WebM jako audio) oraz **wideo** (m.in. MP4, WebM, MOV, AVI, MKV, M4V); dokładna obsługa zależy od przeglądarki i ekstrakcji ścieżki audio przed wysłaniem do API

## 🖥 Demo

**Konfiguracja i upload** — klucz API, koszty, formaty, wybór modelu, plik do przetworzenia:

![Konfiguracja i upload — Gen Podsum AI](docs/Demo1.png)

**Wyniki** — najważniejsze punkty oraz analiza sentymentu:

![Wyniki — kluczowe punkty i sentyment](docs/Demo2.png)

## 🛠 Tech Stack

| Warstwa        | Technologia                                      |
|----------------|--------------------------------------------------|
| Frontend       | HTML5 / Vanilla JS / CSS3                        |
| Transkrypcja   | OpenAI Whisper API                             |
| Analiza        | GPT-4o / GPT-4o-mini                             |
| Storage        | `sessionStorage` (klucz API), brak bazy danych   |

## 🚀 Uruchomienie

1. **Sklonuj repozytorium**  
   `git clone <url-repozytorium>`  
   `cd Gen_Podsum_AI`
2. **Otwórz** `index.html` **w przeglądarce** (lub użyj rozszerzenia typu Live Server / podglądu lokalnego).
3. **Wklej klucz OpenAI** w polu w aplikacji (zostanie zapisany tylko w `sessionStorage` na czas sesji karty).

## 🔐 Bezpieczeństwo klucza API

- Klucz **nie** powinien trafiać do kodu źródłowego, commitów ani historii **git**.  
- W tej wersji żyje wyłącznie w **`sessionStorage`** — po zamknięciu karty / sesji zwykle znika.  
- Rozwiązanie jest **do demo i własnego użytku**; **nie** nadaje się do produkcji z kluczami użytkowników końcowych bez backendu i bezpiecznego proxy.

## 💰 Szacowane koszty OpenAI

Ceny API się zmieniają — poniżej **orientacyjne** wartości do planowania budżetu:

| Model           | ~Koszt                          |
|-----------------|----------------------------------|
| Whisper         | ok. **$0.006 / min** audio       |
| GPT-4o          | ok. **$0.01–0.03 / plik** (zależy od długości tekstu) |
| GPT-4o-mini     | ok. **$0.001–0.005 / plik**     |

*Szczegóły: [OpenAI Pricing](https://openai.com/pricing).*

## 📁 Struktura projektu

```
Gen_Podsum_AI/
├── index.html          # Aplikacja (UI + logika po stronie klienta)
├── README.md           # Ten plik
├── docs/
│   ├── README.md       # Plany rozwoju (bez opisu bieżącej wersji)
│   ├── Demo1.png       # Zrzut: konfiguracja, upload, wybór modelu
│   └── Demo2.png       # Zrzut: wyniki (punkty, sentyment)
├── .gitignore
└── LICENSE             # (opcjonalnie) licencja MIT
```

*Jeśli w repozytorium współistnieją inne katalogi (np. starszy stack), traktuj powyższe jako docelowy układ wersji „tylko frontend”.*

## 🗺 Roadmap

Krótkie kierunki — **szczegóły i długoterminowe pomysły**: [docs/README.md](docs/README.md).

- [ ] Backend (Node.js / FastAPI) z bezpiecznym proxy do API  
- [ ] Obsługa plików **> 25 MB** (dzielenie / chunking)  
- [ ] **Historia analiz** w `localStorage` lub zapis po stronie serwera  

## 👤 Autor

**Mirosław** — [GitHub @Miroslaw7224](https://github.com/Miroslaw7224)  
Email: [miro.job7224@gmail.com](mailto:miro.job7224@gmail.com)
