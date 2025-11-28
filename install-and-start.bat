@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================
echo Установка зависимостей Telegram Service
echo ========================================
call npm install
if errorlevel 1 (
    echo ERROR: Установка зависимостей не удалась!
    pause
    exit /b 1
)
echo.
echo ========================================
echo Запуск Telegram Service...
echo ========================================
echo.
echo ВАЖНО: Если это первый запуск, вам потребуется:
echo   1. TELEGRAM_API_ID и TELEGRAM_API_HASH (получить на https://my.telegram.org/auth)
echo   2. Номер телефона для авторизации
echo   3. Код подтверждения из Telegram
echo   4. Пароль 2FA (если включен)
echo.
call npm start
pause



