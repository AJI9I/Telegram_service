# Telegram Service

Сервис для мониторинга групповых чатов и личных сообщений Telegram и отправки данных в Spring Boot API.

## Установка

1. Установите зависимости:
```bash
npm install
```

2. Получите API credentials на [my.telegram.org](https://my.telegram.org/auth):
   - Войдите с вашим номером телефона
   - Перейдите в "API development tools"
   - Создайте приложение и скопируйте `api_id` и `api_hash`

3. Создайте файл `.env` на основе `env.example`:
```bash
cp env.example .env
```

4. Укажите API credentials в `.env`:
```
TELEGRAM_API_ID=your_api_id
TELEGRAM_API_HASH=your_api_hash
TELEGRAM_PHONE_NUMBER=+79991234567
```

## Запуск

```bash
npm start
```

Или используйте batch-файл:
```bash
start.bat
```

Веб-интерфейс будет доступен на: http://localhost:3001

## Настройка

### Мониторинг групп

1. Убедитесь, что вы состоите в группе
2. Получите ID группы через веб-интерфейс (список чатов) или используйте бота [@userinfobot](https://t.me/userinfobot)
3. Укажите ID группы в веб-интерфейсе или в конфигурации

### Мониторинг личных чатов

1. Убедитесь, что у вас есть диалог с пользователем
2. Получите ID чата через веб-интерфейс (список чатов)
3. Укажите ID чата в веб-интерфейсе или в конфигурации

## Конфигурация

Основные настройки в файле `.env`:
- `TELEGRAM_API_ID` - API ID (обязательно, получить на https://my.telegram.org/auth)
- `TELEGRAM_API_HASH` - API Hash (обязательно, получить на https://my.telegram.org/auth)
- `TELEGRAM_PHONE_NUMBER` - номер телефона для авторизации (формат: +79991234567)
- `SESSION_PATH` - путь для сохранения сессии (по умолчанию: `./.telegram_session`)
- `API_URL` - URL Spring Boot приложения (по умолчанию: `http://localhost:8050`)
- `API_ENDPOINT` - endpoint для отправки сообщений (по умолчанию: `/api/webhook/telegram`)
- `WEB_PORT` - порт веб-интерфейса (по умолчанию: `3001`)

## API Endpoints

### Spring Boot Backend
- `POST /api/webhook/telegram` - прием сообщений от Telegram сервиса
- `GET /api/webhook/health` - health check

### Telegram Service
- `GET /` - веб-интерфейс управления
- `GET /api/status` - статус Telegram клиента
- `GET /api/chats` - список всех чатов (групп и личных)
- `GET /api/config` - текущая конфигурация
- `POST /api/config/api` - обновление API конфигурации
- `POST /api/config/groups` - обновление списка групп
- `POST /api/config/personal` - обновление списка личных чатов

## Структура данных

Сообщения отправляются в Spring Boot API в следующем формате:

```json
{
  "messageId": "telegram_123456789_123",
  "chatId": "-1001234567890",
  "chatName": "Название группы",
  "chatType": "group",
  "senderId": "123456789",
  "senderName": "Имя пользователя",
  "senderUsername": "username",
  "senderPhoneNumber": null,
  "content": "Текст сообщения",
  "timestamp": "2024-01-15T10:30:00Z",
  "hasMedia": false,
  "messageType": "text",
  "isForwarded": false,
  "source": "telegram"
}
```

## Логирование

Логи сохраняются в:
- `logs/combined.log` - все логи
- `logs/error.log` - только ошибки

## Интеграция с Spring Boot

Telegram Service отправляет сообщения на endpoint `/api/webhook/telegram` в Spring Boot приложение.

Убедитесь, что Spring Boot приложение запущено и доступно по адресу, указанному в `API_URL`.

