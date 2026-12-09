// Pobiera oficjalny, samodzielny plik yt-dlp do server/bin/ i weryfikuje sumę SHA-256.
// Uruchomienie: cd server && npm run setup:ytdlp  (ponowne uruchomienie = aktualizacja)
const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');

const ASSETS = {
  'linux-x64': 'yt-dlp_linux',
  'linux-arm64': 'yt-dlp_linux_aarch64',
  'darwin-x64': 'yt-dlp_macos',
  'darwin-arm64': 'yt-dlp_macos',
  'win32-x64': 'yt-dlp.exe'
};
const BASE_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';

async function download(name) {
  const response = await fetch(`${BASE_URL}/${name}`);
  if (!response.ok) throw new Error(`Pobieranie ${name}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  const asset = ASSETS[`${process.platform}-${process.arch}`];
  if (!asset) {
    throw new Error(`Brak gotowego pliku dla ${process.platform}-${process.arch}. Zainstaluj yt-dlp ręcznie i ustaw YTDLP_PATH w .env.`);
  }

  console.log(`⬇️  Pobieram ${asset}...`);
  const [binary, sums] = await Promise.all([download(asset), download('SHA2-256SUMS')]);

  const expected = sums.toString('utf8').split('\n')
    .map(line => line.trim().split(/\s+/))
    .find(([, name]) => name === asset)?.[0];
  const actual = crypto.createHash('sha256').update(binary).digest('hex');
  if (!expected || expected !== actual) {
    throw new Error(`Niezgodna suma SHA-256 dla ${asset} — nie zapisuję pliku.`);
  }

  const target = path.join(__dirname, '../bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  await fs.outputFile(`${target}.tmp`, binary, { mode: 0o755 });
  await fs.move(`${target}.tmp`, target, { overwrite: true });
  console.log(`✅ Zapisano ${target} (suma SHA-256 zgodna)`);
}

main().catch(error => {
  console.error(`❌ ${error.message}`);
  process.exit(1);
});
