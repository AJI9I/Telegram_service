import { initializeClient, getClientStatus } from './telegram-client.js';
import { initializeMessageHandler } from './message-handler.js';
import { startWebServer } from './web-server.js';
import { loadConfig } from './config-manager.js';
import { config } from './config.js';
import { logger } from './logger.js';
import { initializeDatabase } from './db-manager.js';
import { getPeriodStats } from './stats-manager.js';
import { clearLogs } from './log-buffer.js';
import { clearSentMessages } from './sent-messages-buffer.js';
import { initializeMessagesLogger } from './messages-logger.js'; // Импортируем инициализацию логгера сообщений

// Инициализируем логгер сообщений
initializeMessagesLogger();

// Инициализируем логгер сообщений
initializeMessagesLogger();

// Инициализируем подключение к PostgreSQL
logger.info('📦 Инициализация подключения к PostgreSQL...');
let dbInitialized = false;
try {
  await initializeDatabase();
  dbInitialized = true;
  logger.info('✅ Подключение к PostgreSQL успешно установлено');
} catch (dbError) {
  logger.warn('⚠️  ОШИБКА подключения к PostgreSQL!', dbError.message || dbError);
  logger.warn('   Проверьте настройки БД в .env файле или config.js');
  logger.warn('   Сервис будет работать, но без оптимизации через БД (используется конфиг)');
  logger.warn('   Для создания БД выполните: psql -U postgres -f db/schema.sql');
}

// Загружаем конфигурацию мониторинга
loadConfig();

// Запускаем веб-сервер
startWebServer();

// Инициализируем Telegram клиент
logger.info('🚀 Запуск Telegram сервиса...');
logger.info(`Конфигурация:`);
logger.info(`  - Веб-интерфейс: http://localhost:${config.webPort}`);
logger.info(`  - API ID: ${config.apiId || 'НЕ УСТАНОВЛЕН!'}`);
logger.info(`  - API Hash: ${config.apiHash ? '***установлен***' : 'НЕ УСТАНОВЛЕН!'}`);
logger.info(`  - Номер телефона: ${config.phoneNumber || 'не указан (будет запрошен)'}`);
logger.info('');

// Инициализация Telegram клиента
async function init() {
  try {
    if (!config.apiId || !config.apiHash) {
      logger.error('❌ TELEGRAM_API_ID и/или TELEGRAM_API_HASH не установлены!');
      logger.error('   Получите их на https://my.telegram.org/auth');
      logger.error('   1. Войдите с вашим номером телефона');
      logger.error('   2. Перейдите в "API development tools"');
      logger.error('   3. Создайте приложение и скопируйте api_id и api_hash');
      logger.error('   4. Установите их в .env файл:');
      logger.error('      TELEGRAM_API_ID=your_api_id');
      logger.error('      TELEGRAM_API_HASH=your_api_hash');
      return;
    }
    
    await initializeClient();
    initializeMessageHandler();
    
    // Выводим статистику каждые 5 секунд
    setInterval(() => {
      const stats = getPeriodStats();
      if (stats.received > 0 || stats.processed > 0 || stats.filtered > 0 || stats.errors > 0) {
        logger.info(`📊 Статистика за последние ${(stats.duration / 1000).toFixed(1)} сек: Получено: ${stats.received}, Обработано: ${stats.processed}, Отфильтровано: ${stats.filtered}, Ошибок: ${stats.errors}`);
      }
    }, 5000);
    
    // Периодическая очистка буферов для экономии памяти (каждый час)
    setInterval(() => {
      logger.info('🧹 Периодическая очистка буферов для экономии памяти...');
      clearLogs();
      clearSentMessages();
      logger.info('✅ Буферы очищены');
    }, 60 * 60 * 1000); // Каждый час
    
  } catch (error) {
    logger.error('❌ Ошибка инициализации:', error);
  }
}

init();

// Graceful shutdown
process.on('SIGINT', async () => {
  logger.info('\n🛑 Получен сигнал завершения. Закрытие клиента...');
  const { destroyClient } = await import('./telegram-client.js');
  const { closeDatabase } = await import('./db-manager.js');
  await destroyClient();
  await closeDatabase();
  logger.info('✅ Клиент закрыт. До свидания!');
  process.exit(0);
});

