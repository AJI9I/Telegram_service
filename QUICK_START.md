# Быстрый старт Telegram Service

## ✅ Настройки синхронизированы с Spring Boot

Telegram Service теперь использует **те же настройки PostgreSQL**, что и Spring Boot:
- **Host**: `localhost`
- **Port**: `5432`
- **User**: `postgres`
- **Password**: `vasagaroot` (по умолчанию, как в Spring Boot)

## 🚀 Запуск за 3 шага

### Шаг 1: Создание базы данных

```bash
cd telegram-service
create-db.bat
```

Скрипт автоматически:
- Использует те же настройки, что и Spring Boot
- Создает базу `telegram_service`
- Создает все необходимые таблицы

**Или вручную:**
```bash
psql -U postgres -h localhost -c "CREATE DATABASE telegram_service;"
psql -U postgres -h localhost -d telegram_service -f db/schema.sql
```

### Шаг 2: Запуск сервиса

```bash
cd telegram-service
rebuild-telegram.bat
```

Или:
```bash
npm start
```

### Шаг 3: Проверка работы

1. Откройте: http://localhost:3001
2. Проверьте логи на наличие:
   ```
   ✅ Подключение к PostgreSQL успешно установлено: localhost:5432/telegram_service
   ```

## 📝 Настройка (опционально)

Если нужно изменить настройки, создайте `.env` файл:

```env
# Можно использовать те же переменные, что и Spring Boot
SPRING_DATASOURCE_PASSWORD=your_password

# Или отдельные переменные для Telegram
DB_PASSWORD=your_password
```

## ✅ Готово!

Сервис готов к работе. Все настройки синхронизированы с Spring Boot.

