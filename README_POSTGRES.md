# Настройка PostgreSQL для Telegram Service

## Синхронизация с Spring Boot

Telegram Service использует **те же настройки подключения к PostgreSQL**, что и Spring Boot приложение для единообразия.

### Настройки по умолчанию (из Spring Boot)

Из `shop-backend/src/main/resources/application.yml`:
- **Host**: `localhost`
- **Port**: `5432`
- **User**: `postgres`
- **Password**: `vasagaroot` (или из переменной `SPRING_DATASOURCE_PASSWORD`)
- **Database**: `telegram_service` (отдельная база для Telegram сервиса)

### Переменные окружения

Telegram Service поддерживает те же переменные окружения, что и Spring Boot:

```env
# Можно использовать переменные Spring Boot напрямую:
SPRING_DATASOURCE_USERNAME=postgres
SPRING_DATASOURCE_PASSWORD=vasagaroot

# Или отдельные переменные для Telegram сервиса:
DB_HOST=localhost
DB_PORT=5432
DB_NAME=telegram_service
DB_USER=postgres
DB_PASSWORD=vasagaroot
```

**Приоритет переменных:**
1. `DB_*` переменные (специфичные для Telegram)
2. `SPRING_DATASOURCE_*` переменные (общие с Spring Boot)
3. Значения по умолчанию из `config.js`

## Создание базы данных

### Автоматический способ (Windows)

```bash
cd telegram-service
create-db.bat
```

Скрипт автоматически:
- Использует те же настройки, что и Spring Boot
- Создает базу `telegram_service`
- Создает таблицы из `db/schema.sql`

### Ручной способ

```bash
# Подключитесь к PostgreSQL (используя те же учетные данные)
psql -U postgres -h localhost

# Создайте базу данных
CREATE DATABASE telegram_service;

# Выйдите и выполните SQL скрипт
\q
psql -U postgres -h localhost -d telegram_service -f db/schema.sql
```

Или одной командой:
```bash
psql -U postgres -h localhost -c "CREATE DATABASE telegram_service;"
psql -U postgres -h localhost -d telegram_service -f db/schema.sql
```

## Проверка подключения

### Из Spring Boot

Spring Boot подключается к базе `miners`:
```yaml
spring:
  datasource:
    url: jdbc:postgresql://localhost:5432/miners
    username: postgres
    password: vasagaroot
```

### Из Telegram Service

Telegram Service подключается к базе `telegram_service`:
```javascript
// config.js
dbHost: 'localhost'
dbPort: 5432
dbName: 'telegram_service'
dbUser: 'postgres'
dbPassword: 'vasagaroot'
```

**Оба сервиса используют один и тот же PostgreSQL сервер с одинаковыми учетными данными!**

## Структура баз данных

```
PostgreSQL Server (localhost:5432)
├── miners (база Spring Boot)
│   ├── whatsapp_messages
│   ├── products
│   ├── groups
│   └── ...
│
└── telegram_service (база Telegram Service)
    └── telegram_groups
```

## Преимущества единых настроек

1. **Единообразие**: Один пароль, один пользователь для всех сервисов
2. **Простота**: Не нужно помнить разные пароли
3. **Безопасность**: Можно использовать переменные окружения
4. **Удобство**: Один PostgreSQL сервер для всех сервисов

## Использование переменных окружения

### Для всех сервисов одновременно

Создайте `.env` файл в корне проекта:

```env
# Общие настройки PostgreSQL
SPRING_DATASOURCE_USERNAME=postgres
SPRING_DATASOURCE_PASSWORD=vasagaroot

# Spring Boot будет использовать эти переменные автоматически
# Telegram Service также может использовать их через config.js
```

### Только для Telegram Service

Создайте `.env` файл в `telegram-service/`:

```env
DB_USER=postgres
DB_PASSWORD=vasagaroot
```

## Устранение проблем

### Ошибка подключения

1. Проверьте, что PostgreSQL запущен:
   ```bash
   psql -U postgres -h localhost -c "SELECT version();"
   ```

2. Проверьте учетные данные (должны совпадать с Spring Boot):
   ```bash
   psql -U postgres -h localhost -d miners -c "SELECT 1;"
   ```

3. Убедитесь, что база `telegram_service` создана:
   ```bash
   psql -U postgres -h localhost -l | grep telegram_service
   ```

### Разные пароли

Если Spring Boot и Telegram Service используют разные пароли:

1. **Вариант 1**: Используйте переменные окружения для каждого сервиса отдельно
2. **Вариант 2**: Приведите пароли к единому значению

## Проверка работы

После настройки проверьте логи Telegram Service:

```
📦 Инициализация подключения к PostgreSQL...
✅ Подключение к PostgreSQL успешно установлено: localhost:5432/telegram_service
```

Если видите ошибку подключения, проверьте настройки и убедитесь, что база создана.

