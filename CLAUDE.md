# CLAUDE.md

**Najpierw przeczytaj kartę projektu** `~/projects/Brain_7224/NEXUS/Vault/Projects/gen-podsum-ai/index.md`:
po co i dlaczego, stack, architektura, komendy i główna gałąź, zmienne środowiskowe, pułapki. Czytaj ją przed
pracą nad projektem, także gdy zaczyna ją globalny skill, zamiast zgadywać te fakty z plików. Komendy i główną
gałąź bierz z karty i nie potwierdzaj ich w `package.json` ani w skryptach startowych; zajrzyj tam dopiero, gdy
komenda zawiedzie, karta czegoś nie podaje albo zadanie dotyczy tych plików. Podział: fakty o projekcie są tylko
w karcie, zasady pracy agenta tylko w plikach instrukcji w repo; zmieniony fakt popraw w karcie, nie kopiuj go tutaj.

- Z plików `.env` nie odczytuj ani nie wypisuj wartości; nazwy zmiennych bierz z karty i `.env.example`.
- Przetwarzanie nagrań przez prawdziwe API OpenAI kosztuje: uruchamiaj je tylko za zgodą użytkownika.
