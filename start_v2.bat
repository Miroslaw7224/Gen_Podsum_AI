@echo off
echo ========================================
echo    Gen Podsum AI - V2 Launcher
echo ========================================
echo.

echo 🚀 Sprawdzanie wymagań...

REM Sprawdź czy Node.js jest zainstalowany
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Node.js nie jest zainstalowany!
    echo Pobierz z: https://nodejs.org/
    pause
    exit /b 1
)

echo ✅ Node.js znaleziony

REM Sprawdź czy katalog server istnieje
if not exist "server" (
    echo ❌ Katalog server nie istnieje!
    echo Upewnij się, że jesteś w głównym katalogu projektu.
    pause
    exit /b 1
)

echo ✅ Katalog server znaleziony

REM Sprawdź czy plik .env istnieje w server
if not exist "server\.env" (
    echo ⚠️  Plik .env nie istnieje w katalogu server
    echo 📝 Tworzę przykładowy plik .env...
    copy "server\env.example" "server\.env"
    echo.
    echo 🔑 Pamiętaj, aby dodać swój OpenAI API Key do pliku server\.env
    echo.
)

echo ✅ Konfiguracja sprawdzona

echo.
echo 📦 Instalowanie zależności backend...
cd server
call npm install
if %errorlevel% neq 0 (
    echo ❌ Błąd podczas instalacji zależności backend
    pause
    exit /b 1
)

echo ✅ Zależności backend zainstalowane

echo.
echo 📦 Instalowanie zależności frontend...
cd ..
call npm install
if %errorlevel% neq 0 (
    echo ❌ Błąd podczas instalacji zależności frontend
    pause
    exit /b 1
)

echo ✅ Zależności frontend zainstalowane

echo.
echo 🚀 Uruchamianie aplikacji V2...
echo.

REM Uruchom backend w nowym oknie
start "Gen Podsum AI Backend" cmd /k "cd server && npm start"

REM Poczekaj chwilę na uruchomienie backend
timeout /t 3 /nobreak >nul

REM Uruchom frontend
echo 🌐 Uruchamianie frontend...
start "Gen Podsum AI Frontend" cmd /k "npm start"

echo.
echo ✅ Aplikacja V2 uruchomiona!
echo.
echo 📍 Frontend: http://localhost:3000
echo 📍 Backend:  http://localhost:5000
echo 📍 Status:   http://localhost:5000/api/health
echo.
echo 🔑 Pamiętaj o dodaniu OpenAI API Key do server\.env
echo.
pause 