# Настройка PostgreSQL для Telegram Service

## Создание базы данных

1. Подключитесь к PostgreSQL от имени суперпользователя:
```bash
psql -U postgres
```

2. Создайте базу данных:
```sql
CREATE DATABASE telegram_service;
```

3. Подключитесь к созданной базе:
```sql
\c telegram_service
```

4. Выполните SQL скрипт для создания таблиц:
```bash
psql -U postgres -d telegram_service -f db/schema.sql
```

Или вручную скопируйте содержимое файла `db/schema.sql` и выполните в psql.

## Настройка подключения

Настройте переменные окружения в файле `.env`:

```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=telegram_service
DB_USER=postgres
DB_PASSWORD=your_password
```

## Оптимизация

После настройки БД:
- Обработка сообщений будет быстрее (минимальная информация о группах из БД)
- Полная информация о группах загружается только на странице выбора групп
- Информация о группах кэшируется в БД для быстрого доступа

