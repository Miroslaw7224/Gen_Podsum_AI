# Gen Podsum AI - V2 Launcher (PowerShell)
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "    Gen Podsum AI - V2 Launcher" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "🚀 Sprawdzanie wymagań..." -ForegroundColor Yellow

# Sprawdź czy Node.js jest zainstalowany
try {
    $nodeVersion = node --version 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "✅ Node.js znaleziony: $nodeVersion" -ForegroundColor Green
    } else {
        throw "Node.js nie jest zainstalowany"
    }
} catch {
    Write-Host "❌ Node.js nie jest zainstalowany!" -ForegroundColor Red
    Write-Host "Pobierz z: https://nodejs.org/" -ForegroundColor Yellow
    Read-Host "Naciśnij Enter aby zakończyć"
    exit 1
}

# Sprawdź czy katalog server istnieje
if (-not (Test-Path "server")) {
    Write-Host "❌ Katalog server nie istnieje!" -ForegroundColor Red
    Write-Host "Upewnij się, że jesteś w głównym katalogu projektu." -ForegroundColor Yellow
    Read-Host "Naciśnij Enter aby zakończyć"
    exit 1
}

Write-Host "✅ Katalog server znaleziony" -ForegroundColor Green

# Sprawdź czy plik .env istnieje w server
if (-not (Test-Path "server\.env")) {
    Write-Host "⚠️  Plik .env nie istnieje w katalogu server" -ForegroundColor Yellow
    Write-Host "📝 Tworzę przykładowy plik .env..." -ForegroundColor Cyan
    
    if (Test-Path "server\env.example") {
        Copy-Item "server\env.example" "server\.env"
        Write-Host "✅ Plik .env utworzony" -ForegroundColor Green
    } else {
        Write-Host "❌ Plik env.example nie istnieje!" -ForegroundColor Red
        Read-Host "Naciśnij Enter aby zakończyć"
        exit 1
    }
    
    Write-Host ""
    Write-Host "🔑 Pamiętaj, aby dodać swój OpenAI API Key do pliku server\.env" -ForegroundColor Yellow
    Write-Host ""
}

Write-Host "✅ Konfiguracja sprawdzona" -ForegroundColor Green

Write-Host ""
Write-Host "📦 Instalowanie zależności backend..." -ForegroundColor Yellow
Set-Location "server"
npm install
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Błąd podczas instalacji zależności backend" -ForegroundColor Red
    Read-Host "Naciśnij Enter aby zakończyć"
    exit 1
}

Write-Host "✅ Zależności backend zainstalowane" -ForegroundColor Green

Write-Host ""
Write-Host "📦 Instalowanie zależności frontend..." -ForegroundColor Yellow
Set-Location ".."
npm install
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Błąd podczas instalacji zależności frontend" -ForegroundColor Red
    Read-Host "Naciśnij Enter aby zakończyć"
    exit 1
}

Write-Host "✅ Zależności frontend zainstalowane" -ForegroundColor Green

Write-Host ""
Write-Host "🚀 Uruchamianie aplikacji V2..." -ForegroundColor Yellow
Write-Host ""

# Uruchom backend w nowym oknie
Write-Host "🔧 Uruchamianie backend..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PWD\server'; npm start" -WindowStyle Normal

# Poczekaj chwilę na uruchomienie backend
Start-Sleep -Seconds 3

# Uruchom frontend
Write-Host "🌐 Uruchamianie frontend..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PWD'; npm start" -WindowStyle Normal

Write-Host ""
Write-Host "✅ Aplikacja V2 uruchomiona!" -ForegroundColor Green
Write-Host ""
Write-Host "📍 Frontend: http://localhost:3000" -ForegroundColor Cyan
Write-Host "📍 Backend:  http://localhost:5000" -ForegroundColor Cyan
Write-Host "📍 Status:   http://localhost:5000/api/health" -ForegroundColor Cyan
Write-Host ""
Write-Host "🔑 Pamiętaj o dodaniu OpenAI API Key do server\.env" -ForegroundColor Yellow
Write-Host ""
Read-Host "Naciśnij Enter aby zakończyć" 