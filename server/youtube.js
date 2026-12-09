// Pobieranie ścieżki audio z YouTube przez yt-dlp (uruchamiany bez powłoki, z listą argumentów).
const path = require('path');
const fs = require('fs-extra');
const { execFile, spawn } = require('child_process');

const ALLOWED_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'
]);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const INFO_TIMEOUT_MS = 90 * 1000;
const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;

class YouTubeError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'YouTubeError';
    this.status = status;
  }
}

// Zmienne czytane przy wywołaniu, bo .env ładuje się w server.js
function getMaxDurationMinutes() {
  return Number(process.env.YOUTUBE_MAX_DURATION_MIN) || 240;
}

function getYtDlpPath() {
  if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
  const local = path.join(__dirname, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  return fs.existsSync(local) ? local : 'yt-dlp';
}

// Zwraca kanoniczny adres filmu albo rzuca błąd. Do yt-dlp trafia tylko adres
// zbudowany z samego ID — serwer nie pobiera dowolnych adresów podanych przez klienta.
function normalizeYouTubeUrl(input) {
  const invalid = new YouTubeError('Nieprawidłowy link — wklej adres pojedynczego filmu z YouTube.', 400);
  if (typeof input !== 'string' || !input.trim()) throw invalid;

  let parsed;
  try {
    const raw = input.trim();
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw invalid;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) throw invalid;

  const segments = parsed.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') {
    id = segments[0];
  } else if (segments[0] === 'watch') {
    id = parsed.searchParams.get('v');
  } else if (['shorts', 'live', 'embed'].includes(segments[0])) {
    id = segments[1];
  }

  if (!id || !VIDEO_ID.test(id)) throw invalid;
  return `https://www.youtube.com/watch?v=${id}`;
}

function baseArgs() {
  return [
    '--ignore-config',
    '--no-playlist',
    // YouTube wymaga środowiska JavaScript — używamy tego samego Node, który uruchamia serwer
    '--js-runtimes', `node:${process.execPath}`
  ];
}

// Tłumaczy błąd yt-dlp na zrozumiały komunikat
function toYouTubeError(error, stderr = '') {
  if (error?.code === 'ENOENT') {
    return new YouTubeError('Brak programu yt-dlp. Uruchom: cd server && npm run setup:ytdlp', 500);
  }
  const rules = [
    [/private video/i, 'Ten film jest prywatny.', 422],
    [/confirm your age|age[- ]restricted/i, 'Film ma ograniczenie wiekowe i wymaga logowania.', 422],
    [/confirm you.{0,5}re not a bot/i, 'YouTube zażądał weryfikacji „nie jestem botem”. Spróbuj później lub z innej sieci.', 502],
    [/members[- ]only|join this channel/i, 'Film jest dostępny tylko dla wspierających kanał.', 422],
    [/video (is )?unavailable|has been removed|not available/i,'Film jest niedostępny (usunięty lub zablokowany w tym regionie).', 422]
  ];
  const match = rules.find(([pattern]) => pattern.test(stderr));
  if (match) return new YouTubeError(match[1], match[2]);

  const lastError = stderr.split('\n').filter(line => line.startsWith('ERROR:')).pop();
  return new YouTubeError(
    `Nie udało się pobrać danych z YouTube: ${lastError || error?.message || 'nieznany błąd'}. ` +
    'Jeśli problem się powtarza, zaktualizuj yt-dlp: cd server && npm run setup:ytdlp'
  );
}

// Metadane filmu (bez pobierania); odrzuca transmisje na żywo i zbyt długie filmy
async function getVideoInfo(url) {
  const stdout = await new Promise((resolve, reject) => {
    execFile(
      getYtDlpPath(),
      [...baseArgs(), '--dump-single-json', '--', url],
      { maxBuffer: 20 * 1024 * 1024, timeout: INFO_TIMEOUT_MS },
      (error, out, stderr) => (error ? reject(toYouTubeError(error, stderr)) : resolve(out))
    );
  });

  const info = JSON.parse(stdout);
  if (info.live_status === 'is_live' || info.live_status === 'is_upcoming') {
    throw new YouTubeError('Transmisje na żywo i zaplanowane premiery nie są obsługiwane.', 422);
  }
  if (!info.duration) {
    throw new YouTubeError('Nie udało się ustalić długości filmu.', 422);
  }
  const maxMinutes = getMaxDurationMinutes();
  if (info.duration > maxMinutes * 60) {
    throw new YouTubeError(
      `Film trwa ${Math.ceil(info.duration / 60)} min — limit to ${maxMinutes} min (YOUTUBE_MAX_DURATION_MIN w .env).`,
      422
    );
  }

  return {
    id: info.id,
    url,
    title: info.title || info.id,
    uploader: info.uploader || '',
    durationSeconds: info.duration,
    thumbnail: info.thumbnail || null
  };
}

// Pobiera samo audio do pustego katalogu targetDir; zwraca ścieżkę pliku
async function downloadAudio(url, targetDir, onProgress = () => {}) {
  const args = [
    ...baseArgs(),
    // Do transkrypcji mowy wystarcza niski bitrate — mniejszy plik, szybsze pobieranie
    '--format', 'bestaudio[abr<=80]/bestaudio/best',
    '--max-filesize', '1G',
    '--newline',
    '--progress-template', 'download:PROGRESS %(progress._percent_str)s',
    '--paths', targetDir,
    '--output', 'audio.%(ext)s',
    '--', url
  ];

  await new Promise((resolve, reject) => {
    const child = spawn(getYtDlpPath(), args, { timeout: DOWNLOAD_TIMEOUT_MS });
    let stderr = '';
    let stdoutRest = '';

    child.stdout.on('data', chunk => {
      const lines = (stdoutRest + chunk).split('\n');
      stdoutRest = lines.pop();
      for (const line of lines) {
        const match = line.match(/^PROGRESS\s+([\d.]+)%/);
        if (match) onProgress(Number(match[1]));
      }
    });
    child.stderr.on('data', chunk => {
      stderr = (stderr + chunk).slice(-20000);
    });
    child.on('error', error => reject(toYouTubeError(error, stderr)));
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(toYouTubeError(new Error(`yt-dlp zakończył się kodem ${code}`), stderr));
    });
  });

  const file = (await fs.readdir(targetDir)).find(name => name.startsWith('audio.') && !name.endsWith('.part'));
  if (!file) {
    throw new YouTubeError('yt-dlp nie zapisał pliku audio (plik może przekraczać limit 1 GB).');
  }
  return path.join(targetDir, file);
}

module.exports = { YouTubeError, normalizeYouTubeUrl, getVideoInfo, downloadAudio };
