@echo off
chcp 65001 >nul
echo ========================================
echo Пересборка и перезапуск Telegram Service
echo ========================================
echo.

REM Переходим в директорию скрипта
cd /d "%~dp0"

REM Простая проверка и остановка процессов по порту 3001 (Telegram использует порт 3001)
echo Проверка запущенных процессов Telegram Service...
netstat -ano | findstr ":3001" >nul
if %errorlevel% == 0 (
    echo Найден процесс на порту 3001, остановка...
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3001" ^| findstr "LISTENING"') do (
        echo Остановка процесса с PID: %%a
        taskkill /F /PID %%a >nul 2>&1
    )
    timeout /t 2 /nobreak >nul
    echo Процесс остановлен
) else (
    echo Telegram Service не запущен
)

echo.
echo Проверка зависимостей...
if not exist "node_modules" (
    echo Установка зависимостей...
    call npm install
    if errorlevel 1 (
        echo ERROR: Установка зависимостей не удалась!
        pause
        exit /b 1
    )
) else (
    echo Зависимости установлены
)

echo.
echo Запуск Telegram Service...
cd /d "%~dp0"
start "Telegram Service - Логи" /D "%~dp0" cmd /k "npm start"

echo.
echo ========================================
echo Telegram Service запущен!
echo ========================================
echo.
echo Веб-интерфейс: http://localhost:3001
echo Логи выводятся в отдельном окне CMD
echo.
