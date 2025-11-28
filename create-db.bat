@echo off
chcp 65001 >nul
echo ========================================
echo Создание базы данных telegram_service
echo Используются настройки из Spring Boot
echo ========================================
echo.

REM Проверяем наличие psql
where psql >nul 2>&1
if %errorlevel% neq 0 (
    echo ОШИБКА: psql не найден в PATH!
    echo Убедитесь, что PostgreSQL установлен и добавлен в PATH
    pause
    exit /b 1
)

REM Используем те же настройки, что и в Spring Boot
REM По умолчанию: localhost:5432, user=postgres, password=vasagaroot
set DB_HOST=localhost
set DB_PORT=5432
set DB_USER=postgres
set DB_PASSWORD=vasagaroot
set DB_NAME=telegram_service

echo Настройки подключения:
echo   Host: %DB_HOST%
echo   Port: %DB_PORT%
echo   User: %DB_USER%
echo   Database: %DB_NAME%
echo.
echo Если нужно изменить пароль, введите его (или нажмите Enter для использования vasagaroot):
set /p CUSTOM_PASSWORD=
if not "%CUSTOM_PASSWORD%"=="" (
    set DB_PASSWORD=%CUSTOM_PASSWORD%
)

echo.
echo Подключение к PostgreSQL...
echo Пароль: %DB_PASSWORD%
echo.

echo Создание базы данных %DB_NAME%...
set PGPASSWORD=%DB_PASSWORD%
psql -h %DB_HOST% -p %DB_PORT% -U %DB_USER% -c "CREATE DATABASE %DB_NAME%;" 2>nul
if %errorlevel% neq 0 (
    echo База данных уже существует или ошибка создания
    echo Продолжаем...
) else (
    echo База данных создана успешно
)

echo.
echo Создание таблиц...
psql -h %DB_HOST% -p %DB_PORT% -U %DB_USER% -d %DB_NAME% -f db\schema.sql
if %errorlevel% neq 0 (
    echo ОШИБКА при создании таблиц!
    echo Проверьте подключение к PostgreSQL и права доступа
    pause
    exit /b 1
)

echo.
echo ========================================
echo База данных %DB_NAME% создана успешно!
echo ========================================
echo.
echo Настройки подключения (используются те же, что и в Spring Boot):
echo   DB_HOST=%DB_HOST%
echo   DB_PORT=%DB_PORT%
echo   DB_NAME=%DB_NAME%
echo   DB_USER=%DB_USER%
echo   DB_PASSWORD=%DB_PASSWORD%
echo.
echo Эти настройки уже используются по умолчанию в config.js
echo Если нужно изменить, создайте .env файл с нужными значениями
echo.
pause

