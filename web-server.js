import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { getClient, getClientStatus, getChats, getChatsFull, getChatInfo, startAuth, confirmCode, confirmPassword, clearEntityCache, getEntityCacheSize } from './telegram-client.js';
import { 
  getMonitoringConfig, 
  updateApiConfig, 
  updateMonitoredGroups, 
  updateMonitoredPersonalChats,
  loadConfig
} from './config-manager.js';
import { config } from './config.js';
import { logger } from './logger.js';
import { getLogs, clearLogs } from './log-buffer.js';
import { getStats } from './stats-manager.js';
import { getAllGroups, saveFullGroupInfo, updateMonitoredGroups as updateMonitoredGroupsDB } from './db-manager.js';
import { getSentMessages, clearSentMessages } from './sent-messages-buffer.js';
import { handleTestMessage } from './message-handler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = config.webPort || 3001;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API Routes

/**
 * Получить статус Telegram клиента
 */
app.get('/api/status', (req, res) => {
  const status = getClientStatus();
  const monitoringConfig = getMonitoringConfig();
  const entityCacheSize = getEntityCacheSize();
  
  res.json({
    ...status,
    monitoring: monitoringConfig,
    entityCacheSize: entityCacheSize // Добавляем информацию о размере entityCache
  });
});

/**
 * Получить список чатов (групп и личных)
 * Загружает полную информацию из Telegram и сохраняет в БД
 * Используется на странице выбора групп
 */
app.get('/api/chats', async (req, res) => {
  try {
    const forceRefresh = req.query.forceRefresh === 'true';
    const client = getClient();
    
    if (!client || !getClientStatus().isReady) {
      // Если клиент не готов, возвращаем данные из БД
      try {
        const dbGroups = await getAllGroups(false);
        const groups = dbGroups.map(g => ({
          id: g.chat_id,
          name: g.chat_name || 'Unknown',
          fullName: g.chat_name || 'Unknown',
          username: g.username,
          isGroup: g.is_group,
          isChannel: g.is_channel,
          isSelected: g.is_monitored
        }));
        return res.json({ groups, personalChats: [] });
      } catch (dbError) {
        logger.warn('⚠️  Ошибка получения данных из БД, возвращаем пустой список');
        return res.json({ groups: [], personalChats: [] });
      }
    }

    // Получаем полный список чатов из Telegram (только на странице выбора групп)
    logger.info('📋 Загрузка полного списка чатов из Telegram для страницы выбора групп...');
    const { groups, personalChats } = await getChatsFull(forceRefresh);
    
    // Сохраняем полную информацию о группах в БД
    for (const group of groups) {
      try {
        await saveFullGroupInfo(group.id, group);
      } catch (dbError) {
        logger.warn(`⚠️  Ошибка сохранения информации о группе ${group.id} в БД: ${dbError.message}`);
      }
    }
    
    logger.info(`✅ Загружено ${groups.length} групп, информация сохранена в БД`);
    res.json({ groups, personalChats });
  } catch (error) {
    logger.error('Ошибка получения списка чатов:', error);
    
    // Пытаемся вернуть данные из БД при ошибке
    try {
      const dbGroups = await getAllGroups(false);
      const groups = dbGroups.map(g => ({
        id: g.chat_id,
        name: g.chat_name || 'Unknown',
        fullName: g.chat_name || 'Unknown',
        username: g.username,
        isGroup: g.is_group,
        isChannel: g.is_channel,
        isSelected: g.is_monitored
      }));
      logger.warn('⚠️  Возвращаем данные из БД из-за ошибки загрузки из Telegram');
      return res.json({ groups, personalChats: [] });
    } catch (dbError) {
      logger.error('Ошибка получения данных из БД:', dbError);
    }
    
    res.status(500).json({ error: error.message });
  }
});

/**
 * Получить текущую конфигурацию мониторинга
 */
app.get('/api/config', (req, res) => {
  res.json(getMonitoringConfig());
});

/**
 * Обновить API конфигурацию
 */
app.post('/api/config/api', (req, res) => {
  try {
    const { url, endpoint, apiKey } = req.body;
    
    if (!url || !endpoint) {
      return res.status(400).json({ error: 'URL и endpoint обязательны' });
    }

    updateApiConfig(url, endpoint, apiKey);
    logger.info('API конфигурация обновлена:', { url, endpoint });
    
    res.json({ success: true, config: getMonitoringConfig().api });
  } catch (error) {
    logger.error('Ошибка обновления API конфигурации:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Обновить список групп для мониторинга
 */
app.post('/api/config/groups', async (req, res) => {
  try {
    const { groups, monitorAll } = req.body;
    
    // Обновляем конфигурацию
    updateMonitoredGroups(groups || [], monitorAll === true);
    
    // Обновляем БД
    try {
      await updateMonitoredGroupsDB(groups || [], monitorAll === true);
    } catch (dbError) {
      logger.warn(`⚠️  Ошибка обновления БД (конфиг обновлен): ${dbError.message}`);
    }
    
    logger.info('Конфигурация групп обновлена:', { groups, monitorAll });
    
    res.json({ success: true, config: getMonitoringConfig() });
  } catch (error) {
    logger.error('Ошибка обновления конфигурации групп:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Обновить список личных чатов для мониторинга
 */
app.post('/api/config/personal', (req, res) => {
  try {
    const { chats, monitorAll } = req.body;
    
    updateMonitoredPersonalChats(chats || [], monitorAll === true);
    logger.info('Конфигурация личных чатов обновлена:', { chats, monitorAll });
    
    res.json({ success: true, config: getMonitoringConfig() });
  } catch (error) {
    logger.error('Ошибка обновления конфигурации личных чатов:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Получить последние логи
 */
app.get('/api/logs', (req, res) => {
  try {
    // Получаем все логи, но фильтруем - показываем только ERROR и логи проверки связи с бэкендом
    const allLogs = getLogs(null);
    
    // Фильтруем логи: только ERROR и логи проверки связи с бэкендом
    const filteredLogs = allLogs.filter(log => {
      const message = log.message || '';
      const level = (log.level || '').toUpperCase();
      
      // Показываем все ошибки
      if (level === 'ERROR') {
        return true;
      }
      
      // Показываем логи проверки связи с бэкендом
      if (message.includes('Проверка связи с бэкендом') || 
          message.includes('Связь с бэкендом') ||
          message.includes('localhost:8050') ||
          message.includes('127.0.0.1:8050')) {
        return true;
      }
      
      return false;
    });
    
    res.json({ logs: filteredLogs, count: filteredLogs.length });
  } catch (error) {
    logger.error('Ошибка получения логов:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Получить статистику обработки сообщений
 */
app.get('/api/stats', (req, res) => {
  try {
    if (typeof getStats !== 'function') {
      logger.error('getStats не является функцией');
      return res.status(500).json({ error: 'getStats function not available' });
    }
    const stats = getStats();
    res.json(stats);
  } catch (error) {
    logger.error('Ошибка получения статистики:', error);
    logger.error('Stack:', error.stack);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Очистить логи
 */
app.post('/api/logs/clear', (req, res) => {
  try {
    clearLogs();
    res.json({ success: true, message: 'Логи очищены' });
  } catch (error) {
    logger.error('Ошибка очистки логов:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Получить логи отправленных сообщений в бэкенд
 */
app.get('/api/sent-messages', (req, res) => {
  try {
    const limitParam = req.query.limit;
    const limit = limitParam && limitParam !== '0' ? parseInt(limitParam) : null;
    const messages = getSentMessages(limit);
    
    res.json({ messages, count: messages.length });
  } catch (error) {
    logger.error('Ошибка получения логов отправленных сообщений:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Очистить логи отправленных сообщений
 */
app.post('/api/sent-messages/clear', (req, res) => {
  try {
    clearSentMessages();
    res.json({ success: true, message: 'Логи отправленных сообщений очищены' });
  } catch (error) {
    logger.error('Ошибка очистки логов отправленных сообщений:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Начать авторизацию (отправить код)
 */
app.post('/api/auth/start', async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    
    if (!phoneNumber) {
      return res.status(400).json({ error: 'Номер телефона обязателен' });
    }
    
    const result = await startAuth(phoneNumber);
    res.json({ success: true, ...result });
  } catch (error) {
    logger.error('Ошибка начала авторизации:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Подтвердить код авторизации
 */
app.post('/api/auth/confirm-code', async (req, res) => {
  try {
    const { code } = req.body;
    
    if (!code) {
      return res.status(400).json({ error: 'Код обязателен' });
    }
    
    const result = await confirmCode(code);
    res.json({ success: result.success, requiresPassword: result.requiresPassword });
  } catch (error) {
    logger.error('Ошибка подтверждения кода:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Подтвердить пароль 2FA
 */
app.post('/api/auth/confirm-password', async (req, res) => {
  try {
    const { password } = req.body;
    
    if (!password) {
      return res.status(400).json({ error: 'Пароль обязателен' });
    }
    
    const result = await confirmPassword(password);
    res.json({ success: result.success });
  } catch (error) {
    logger.error('Ошибка подтверждения пароля:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Очистить entityCache вручную
 */
app.post('/api/cache/clear', (req, res) => {
  try {
    const cleared = clearEntityCache();
    res.json({ success: true, cleared: cleared, message: `Очищено ${cleared} entities из кэша` });
    logger.info(`🧹 Ручная очистка entityCache через API: удалено ${cleared} entities`);
  } catch (error) {
    logger.error('Ошибка очистки entityCache:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Получить размер entityCache
 */
app.get('/api/cache/size', (req, res) => {
  try {
    const size = getEntityCacheSize();
    res.json({ size: size });
  } catch (error) {
    logger.error('Ошибка получения размера entityCache:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Обработать тестовое сообщение (симуляция сообщения из Telegram)
 */
app.post('/api/test-message', async (req, res) => {
  try {
    const { content, chatName, senderName, senderId, chatId } = req.body;
    
    if (!content || !content.trim()) {
      return res.status(400).json({ error: 'Текст сообщения обязателен' });
    }
    
    // Используем значения по умолчанию, если не указаны
    const testChatName = chatName || 'Test Group';
    const testSenderName = senderName || 'Test User';
    const testSenderId = senderId || '999999999';
    const testChatId = chatId || '-1000000000000';
    
    logger.info('🧪 Получен запрос на обработку тестового сообщения');
    logger.info(`📝 Содержимое: ${content.substring(0, 100)}${content.length > 100 ? '...' : ''}`);
    
    // Обрабатываем тестовое сообщение
    const result = await handleTestMessage(
      content,
      testChatName,
      testSenderName,
      testSenderId,
      testChatId
    );
    
    res.json({
      success: true,
      message: 'Тестовое сообщение обработано',
      result: result
    });
  } catch (error) {
    logger.error('Ошибка обработки тестового сообщения:', error);
    res.status(500).json({ 
      success: false,
      error: error.message,
      stack: error.stack 
    });
  }
});

/**
 * Главная страница
 */
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/**
 * Запуск веб-сервера
 */
export function startWebServer() {
  try {
    const server = app.listen(PORT, () => {
      logger.info(`🌐 Веб-сервер запущен на http://localhost:${PORT}`);
      logger.info(`🌐 Откройте в браузере: http://localhost:${PORT}`);
    });
    
    // Обработка ошибок при запуске сервера
    server.on('error', (error) => {
      logger.error(`❌ Ошибка запуска веб-сервера:`, error);
      if (error.code === 'EADDRINUSE') {
        logger.error(`❌ Порт ${PORT} уже занят! Остановите другое приложение или измените порт.`);
        logger.error(`❌ Попробуйте остановить процесс: netstat -ano | findstr :${PORT}`);
      } else {
        logger.error(`❌ Неизвестная ошибка:`, error.message);
      }
    });
  } catch (error) {
    logger.error(`❌ Критическая ошибка при запуске веб-сервера:`, error);
    process.exit(1);
  }
}

export default app;

