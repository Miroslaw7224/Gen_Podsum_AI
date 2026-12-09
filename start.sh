#!/usr/bin/env bash
# Uruchamia backend (port 5001) i frontend (port 3000) w jednym terminalu.
# Ctrl+C zatrzymuje oba procesy.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [ ! -f .env ]; then
  echo "⚠️  Brak pliku .env — kopiuję z .env.example (klucz możesz też wkleić w aplikacji)."
  cp .env.example .env
fi

[ -d node_modules ] || npm install
[ -d server/node_modules ] || (cd server && npm install)

# yt-dlp (źródło "Link YouTube"); brak nie blokuje przetwarzania plików z dysku
if [ ! -x server/bin/yt-dlp ] && ! command -v yt-dlp >/dev/null; then
  (cd server && node scripts/install-ytdlp.js) || echo "⚠️  Nie udało się pobrać yt-dlp — linki YouTube nie będą działać."
fi

BACKEND_PID=""
cleanup() {
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "🛑 Zatrzymuję backend..."
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

echo "🚀 Startuję backend (http://localhost:5001)..."
(cd server && exec node server.js) > >(sed -u 's/^/[backend] /') 2>&1 &
BACKEND_PID=$!

# Poczekaj, aż backend odpowie (max ~15 s)
for _ in $(seq 1 30); do
  curl -s -o /dev/null http://localhost:5001/api/health && break
  sleep 0.5
done

echo "🌐 Startuję frontend (http://localhost:3000)..."
# PORT z .env dotyczy backendu — frontend wymuszamy na 3000
PORT=3000 npm start
