import dotenv from 'dotenv';

dotenv.config();

export const config = {
  // Telegram API credentials (получить на https://my.telegram.org/auth)
  // ВАЖНО: API credentials настроены по умолчанию
  apiId: parseInt(process.env.TELEGRAM_API_ID || '36206697'),
  apiHash: process.env.TELEGRAM_API_HASH || 'f86e0044255b11355693f1ce05ebc7f5',
  
  // Номер телефона для авторизации (формат: +79991234567)
  phoneNumber: process.env.TELEGRAM_PHONE_NUMBER || null,
  
  // Путь для сохранения сессии
  sessionPath: process.env.SESSION_PATH || './.telegram_session',
  
  // Spring Boot API endpoint
  apiUrl: process.env.API_URL || 'http://localhost:8050',
  apiEndpoint: process.env.API_ENDPOINT || '/api/webhook/telegram',
  
  // API ключ для авторизации (опционально)
  apiKey: process.env.API_KEY || null,
  
  // ID групп для мониторинга (можно указать несколько через запятую)
  // Можно указать как ID группы, так и название группы
  monitoredGroups: process.env.MONITORED_GROUPS 
    ? process.env.MONITORED_GROUPS.split(',').map(g => g.trim())
    : [],
  
  // ID личных чатов для мониторинга
  monitoredPersonalChats: process.env.MONITORED_PERSONAL_CHATS
    ? process.env.MONITORED_PERSONAL_CHATS.split(',').map(c => c.trim())
    : [],
  
  // Настройки логирования
  logLevel: process.env.LOG_LEVEL || 'info',
  
  // Retry настройки при ошибке отправки на API
  retryAttempts: parseInt(process.env.RETRY_ATTEMPTS || '3'),
  retryDelay: parseInt(process.env.RETRY_DELAY || '5000'),
  
  // Порт веб-интерфейса
  webPort: parseInt(process.env.WEB_PORT || '3001'),
  
  // PostgreSQL настройки (синхронизированы с Spring Boot)
  // Используются те же переменные окружения, что и в Spring Boot для единообразия
  dbHost: process.env.DB_HOST || process.env.SPRING_DATASOURCE_HOST || 'localhost',
  dbPort: parseInt(process.env.DB_PORT || process.env.SPRING_DATASOURCE_PORT || '5432'),
  dbName: process.env.DB_NAME || 'telegram_service',
  dbUser: process.env.DB_USER || process.env.SPRING_DATASOURCE_USERNAME || 'postgres',
  dbPassword: process.env.DB_PASSWORD || process.env.SPRING_DATASOURCE_PASSWORD || 'vasagaroot',
};

