@echo off
chcp 65001 >nul
echo ========================================
echo Перезапуск Telegram Service
echo ========================================
echo.
echo Остановка старого процесса...
taskkill /F /IM node.exe /FI "WINDOWTITLE eq Telegram*" >nul 2>&1
timeout /t 2 /nobreak >nul
echo.
echo Запуск Telegram Service...
cd /d "%~dp0"
start "Telegram Service - Логи" cmd /c "npm start"
echo.
echo Telegram Service запущен!
echo Веб-интерфейс: http://localhost:3001
echo.
timeout /t 2 /nobreak >nul
