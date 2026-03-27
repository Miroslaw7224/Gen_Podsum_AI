# Gen Podsum AI — plany na przyszłość

Ten dokument zbiera **wyłącznie pomysły i kierunki rozwoju**. Opis bieżącej aplikacji znajduje się w [README.md](../README.md) w katalogu głównym repozytorium.

## Architektura i infrastruktura

- [ ] **Backend** — Node.js (Express) lub **FastAPI** jako proxy do OpenAI (klucz po stronie serwera, limity, logowanie błędów)  
- [ ] **Bezpieczeństwo produkcyjne** — autoryzacja użytkowników, rotacja kluczy, audyt wywołań  
- [ ] **Rate limiting i monitoring** kosztów / wywołań API  

## Pliki i przetwarzanie

- [ ] Obsługa plików **większych niż 25 MB** (limit po stronie klienta/API) — **chunking**, kolejkowanie  
- [ ] Lepsza **ekstrakcja audio z wideo** (spójność formatów, FFmpeg po stronie serwera po dodaniu backendu)  
- [ ] **Timestamps** w transkrypcji (sekcje / znaczniki czasu)  

## Funkcje AI i treści

- [ ] **Wybór języka** streszczenia i ewentualnie auto-detekcja  
- [ ] **Długość streszczenia** (krótkie / średnie / długie)  
- [ ] **Eksport** wyników: TXT, PDF, DOCX  
- [ ] **Analiza wizualna** nagrań (OCR, GPT Vision) — slajdy, fragmenty z kodem na ekranie  
- [ ] **Import z YouTube** (po spełnieniu warunków prawnych i technicznych)  
- [ ] **Wyszukiwanie** w treści transkrypcji  

## UX, dane użytkownika

- [ ] **Historia analiz** — `localStorage` (bez backendu) lub baza po dodaniu serwera  
- [ ] **Cache** wyników i wznawianie przerwanych uploadów  
- [ ] **PWA** — instalacja na telefonie, lepsze działanie offline tam, gdzie ma to sens  
- [ ] **Konta użytkowników** i zapisywanie streszczeń w profilu (wymaga backendu)  

## Integracja ze starszymi wersjami (referencyjnie)

Wcześniejsze prototypy zakładały stack **React + backend Node** z uploadem do `/api/process`. Jeśli część tego kodu pozostanie w repozytorium, ponowne użycie lub migracja może być osobnym epikiem — powyższa lista nie opisuje stanu „tu i teraz”, tylko **możliwe następne kroki**.
