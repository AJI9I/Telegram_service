import { getClient, getChatInfo } from './telegram-client.js';
import { sendToAPI, sendToMultipleAPIs } from './api-client.js';
import { getOrCreateGroup, isGroupMonitored } from './db-manager.js';
import { logger } from './logger.js';
import { getMonitoringConfig } from './config-manager.js';
import { NewMessage } from 'telegram/events/index.js';
import { Api } from 'telegram/tl/index.js';
import { incrementReceived, incrementProcessed, incrementFiltered, incrementErrors } from './stats-manager.js';
import { createOllamaClient } from './ollama-client.js';
import { logIncomingMessage } from './messages-logger.js'; // Импортируем логгер сообщений

// Создаем экземпляр Ollama клиента (можно настроить через переменные окружения)
const ollamaClient = createOllamaClient(
  process.env.OLLAMA_URL || 'http://localhost:11434',
  process.env.OLLAMA_MODEL || null
);

/**
 * Проверяет, нужно ли мониторить этот чат
 * @param {string} chatId - нормализованный ID чата
 * @param {string} chatType - тип чата ('group' или 'personal')
 * @param {object} monitoringConfig - конфигурация мониторинга
 */
function shouldMonitorChat(chatId, chatType, monitoringConfig) {
  // Если мониторим все группы и это группа
  if (chatType === 'group' && monitoringConfig.monitorAllGroups) {
    return true;
  }
  
  // Если мониторим все личные чаты и это личный чат
  if (chatType === 'personal' && monitoringConfig.monitorAllPersonal) {
    return true;
  }
  
  // Проверяем по ID (нормализуем для сравнения)
  const chatIdStr = String(chatId).trim();
  
  if (chatType === 'group') {
    // Проверяем точное совпадение
    const exactMatch = monitoringConfig.groups.some(groupId => {
      const normalizedGroupId = String(groupId).trim();
      return normalizedGroupId === chatIdStr;
    });
    
    if (exactMatch) {
      return true;
    }
    
    // Дополнительная проверка: возможно ID сохранен в другом формате
    // Для групп могут быть варианты: -1001234567890, -1234567890, 1234567890
    const possibleFormats = [];
    if (chatIdStr.startsWith('-100')) {
      // Если это формат -100..., пробуем без префикса
      possibleFormats.push(chatIdStr.substring(4));
      possibleFormats.push(`-${chatIdStr.substring(4)}`);
    } else if (chatIdStr.startsWith('-')) {
      // Если это формат -..., пробуем без минуса и с -100
      possibleFormats.push(chatIdStr.substring(1));
      possibleFormats.push(`-100${chatIdStr.substring(1)}`);
    } else {
      // Если это просто число, пробуем с минусом и с -100
      possibleFormats.push(`-${chatIdStr}`);
      possibleFormats.push(`-100${chatIdStr}`);
    }
    
    const formatMatch = monitoringConfig.groups.some(groupId => {
      const normalizedGroupId = String(groupId).trim();
      return possibleFormats.includes(normalizedGroupId);
    });
    
    if (formatMatch) {
      logger.warn(`⚠️  Найдено совпадение по альтернативному формату ID: ${chatIdStr} -> ${JSON.stringify(possibleFormats)}`);
    }
    
    return formatMatch;
  } else if (chatType === 'personal') {
    return monitoringConfig.personalChats.some(chatId => String(chatId).trim() === chatIdStr);
  }
  
  return false;
}

/**
 * Получает тип медиа из сообщения
 */
function getMediaType(message) {
  if (message.photo) return 'photo';
  if (message.video) return 'video';
  if (message.document) return 'document';
  if (message.audio) return 'audio';
  if (message.voice) return 'voice';
  if (message.videoNote) return 'video_note';
  if (message.sticker) return 'sticker';
  if (message.geo) return 'location';
  if (message.contact) return 'contact';
  return null;
}

/**
 * Скачивает медиа из сообщения
 */
async function downloadMedia(message, client) {
  try {
    if (!message.media) {
      return null;
    }
    
    const buffer = await client.downloadMedia(message, {});
    if (!buffer) {
      return null;
    }
    
    // Конвертируем в base64
    const base64 = Buffer.from(buffer).toString('base64');
    
    // Определяем MIME тип
    let mimetype = 'application/octet-stream';
    if (message.photo) {
      mimetype = 'image/jpeg';
    } else if (message.video) {
      mimetype = 'video/mp4';
    } else if (message.document) {
      mimetype = message.document.mimeType || 'application/octet-stream';
    } else if (message.audio) {
      mimetype = message.audio.mimeType || 'audio/mpeg';
    }
    
    // Получаем имя файла
    let filename = null;
    if (message.document) {
      filename = message.document.attributes?.find(attr => attr instanceof Api.DocumentAttributeFilename)?.fileName;
    }
    
    return {
      data: base64,
      mimetype: mimetype,
      filename: filename,
      size: buffer.length
    };
  } catch (error) {
    logger.error(`❌ Ошибка скачивания медиа:`, error);
    return null;
  }
}

/**
 * Обрабатывает входящее сообщение из Telegram
 */
export async function handleMessage(event) {
  try {
    // Увеличиваем счетчик полученных сообщений
    incrementReceived();
    
    const client = getClient();
    if (!client) {
      logger.error('⚠️  Telegram клиент не инициализирован');
      incrementErrors();
      return;
    }
    
    const message = event.message;
    
    // Пропускаем сообщения от самого себя
    const me = await client.getMe();
    if (message.fromId && message.fromId.userId && message.fromId.userId.toString() === me.id.toString()) {
      incrementFiltered();
      return;
    }
    
    // Получаем минимальную информацию о чате (быстро, без полной загрузки)
    // Используем только базовые свойства сообщения для определения типа и ID
    let chatType = 'personal';
    let chatId = null;
    let chatName = 'Unknown';
    let username = null;
    let isChannel = false;
    let isGroup = false;
    
    // Определяем тип чата и нормализуем ID из самого сообщения (быстро, без API вызовов)
    try {
      // Пытаемся получить ID из peerId сообщения (самый быстрый способ)
      if (message.peerId) {
        const peerId = message.peerId;
        
        // Проверяем тип peerId через className (более надежно, чем instanceof)
        if (peerId.className === 'PeerChannel' && peerId.channelId) {
          chatType = 'group';
          chatId = `-100${peerId.channelId.toString()}`;
          isChannel = true;
        } else if (peerId.className === 'PeerChat' && peerId.chatId) {
          chatType = 'group';
          chatId = `-${peerId.chatId.toString()}`;
          isGroup = true;
        } else if (peerId.className === 'PeerUser' && peerId.userId) {
          chatType = 'personal';
          chatId = peerId.userId.toString();
        }
      }
      
      // ОПТИМИЗАЦИЯ ПАМЯТИ: Избегаем вызова getChat(), так как это кэширует entity
      // Используем только peerId из сообщения
      // Если chatId не определен из peerId, используем fallback на БД
      if (!chatId) {
        // Попытка извлечь ID из самого сообщения без загрузки entity
        try {
          if (message.peerId) {
            const peerId = message.peerId;
            if (peerId.className === 'PeerChannel' && peerId.channelId) {
              chatType = 'group';
              chatId = `-100${peerId.channelId.toString()}`;
              isChannel = true;
            } else if (peerId.className === 'PeerChat' && peerId.chatId) {
              chatType = 'group';
              chatId = `-${peerId.chatId.toString()}`;
              isGroup = true;
            } else if (peerId.className === 'PeerUser' && peerId.userId) {
              chatType = 'personal';
              chatId = peerId.userId.toString();
            }
          }
        } catch (error) {
          logger.debug(`⚠️  Не удалось определить chatId из peerId: ${error.message}`);
        }
        
        // Если всё ещё не определен, пробуем получить из БД по senderId
        // но НЕ вызываем getChat() чтобы не кэшировать entity
        if (!chatId) {
          logger.warn('⚠️  Не удалось определить chatId из сообщения - пропускаем');
          incrementErrors();
          return;
        }
      }
      
      // Имя чата и username получаем из БД, а не через getChat()
      // Это предотвращает кэширование entity в памяти TelegramClient
    } catch (error) {
      logger.warn(`⚠️  Не удалось получить информацию о чате: ${error.message}`);
      return;
    }
    
    if (!chatId) {
      logger.warn('⚠️  Не удалось определить ID чата - пропускаем сообщение');
      incrementErrors();
      return;
    }
    
    // ====================================================================
    // КРИТИЧНО: Проверяем мониторинг ДО любой обработки медиа/Ollama
    // Это экономит память и ресурсы - не обрабатываем ненужные чаты
    // ====================================================================
    
    // Получаем конфигурацию мониторинга
    const monitoringConfig = getMonitoringConfig();
    
    // Быстрая проверка мониторинга из БД (БЕЗ создания записи о группе)
    let shouldMonitor = false;
    try {
      shouldMonitor = await isGroupMonitored(chatId);
    } catch (dbError) {
      // Fallback на старую проверку через конфиг, если БД недоступна
      logger.debug(`⚠️  БД недоступна для проверки мониторинга, используем конфиг: ${dbError.message}`);
      shouldMonitor = shouldMonitorChat(chatId, chatType, monitoringConfig);
    }
    
    // Если в БД не найдено, проверяем через конфиг
    if (!shouldMonitor) {
      shouldMonitor = shouldMonitorChat(chatId, chatType, monitoringConfig);
    }
    
    // ЕСЛИ ЧАТ НЕ В МОНИТОРИНГЕ - ПРЕКРАЩАЕМ ОБРАБОТКУ ЗДЕСЬ
    // Не тратим ресурсы на обработку медиа, Ollama и т.д.
    if (!shouldMonitor) {
      incrementFiltered();
      // Опционально: создаем минимальную запись в БД для статистики
      try {
        await getOrCreateGroup(chatId, chatName || null, chatType, username || null, isChannel, isGroup);
      } catch (dbError) {
        // Игнорируем ошибки БД для немуниторируемых чатов
      }
      return; // ВЫХОДИМ РАНЬШЕ - не обрабатываем дальше
    }
    
    // ====================================================================
    // Только если чат в мониторинге - продолжаем обработку
    // ====================================================================
    
    // Логируем входящее сообщение для обработки (только для мониторируемых чатов)
    // Это будет сделано ниже после формирования полных данных messageData
    
    // Получаем или создаем запись о группе в БД (минимальная информация)
    let groupInfo;
    try {
      groupInfo = await getOrCreateGroup(chatId, chatName, chatType, username, isChannel, isGroup);
      chatName = groupInfo.chat_name || chatName;
      username = groupInfo.username || username;
      
      // Обновляем флаг мониторинга в БД, если он еще не установлен
      if (!groupInfo.is_monitored) {
        try {
          const { updateGroupMonitoring } = await import('./db-manager.js');
          await updateGroupMonitoring(chatId, true);
        } catch (dbError) {
          logger.debug(`⚠️  Ошибка при обновлении флага мониторинга: ${dbError.message}`);
        }
      }
    } catch (dbError) {
      logger.warn(`⚠️  Ошибка при работе с БД (продолжаем обработку): ${dbError.message}`);
    }
    
    // ОПТИМИЗАЦИЯ ПАМЯТИ: Получаем только ID отправителя, НЕ вызываем getEntity()
    // Это предотвращает кэширование entities в памяти TelegramClient
    let senderName = 'Unknown';
    let senderId = 'unknown';
    let senderUsername = null;
    let senderPhone = null;
    
    if (message.fromId) {
      // Получаем только ID из fromId без загрузки entity
      if (message.fromId.userId) {
        senderId = message.fromId.userId.toString();
      } else if (message.fromId instanceof Api.PeerUser && message.fromId.userId) {
        senderId = message.fromId.userId.toString();
      }
      
      // ОПТИМИЗАЦИЯ: НЕ вызываем client.getEntity() - это кэширует entity в памяти
      // Используем только ID, имя получим из БД если нужно
      // Если message.sender не null, можно получить имя оттуда (если доступно без кэширования)
      if (message.sender && typeof message.sender === 'object') {
        // Пытаемся получить имя из объекта sender без вызова getEntity
        try {
          if (message.sender.firstName || message.sender.lastName) {
            senderName = ((message.sender.firstName || '') + ' ' + (message.sender.lastName || '')).trim();
          }
          if (message.sender.username) {
            senderUsername = message.sender.username;
          }
        } catch (e) {
          // Игнорируем - используем значения по умолчанию
        }
      }
    }
    
    // Получаем текст сообщения
    const content = message.message || '';
    
    logger.info('═'.repeat(80));
    logger.info('📨 НОВОЕ СООБЩЕНИЕ ИЗ TELEGRAM (В МОНИТОРИНГЕ)');
    logger.info('═'.repeat(80));
    logger.info(`📱 Чат: ${chatName} (${chatType})`);
    logger.info(`👤 Отправитель: ${senderName}${senderUsername ? ` (@${senderUsername})` : ''} (ID: ${senderId})`);
    logger.info(`💬 Текст сообщения: ${content || '(пусто)'}`);
    logger.info(`⏰ Время: ${new Date(message.date * 1000).toISOString()}`);
    logger.info(`🆔 Message ID: ${message.id}`);
    
    // Парсим сообщение через Ollama (ТОЛЬКО для чатов в мониторинге)
    let parsedData = null;
    try {
      logger.info('');
      logger.info('═'.repeat(80));
      logger.info('🤖 НАЧАЛО ПАРСИНГА СООБЩЕНИЯ ЧЕРЕЗ OLLAMA');
      logger.info('═'.repeat(80));
      logger.info('');
      
      parsedData = await ollamaClient.parseMessage(content, {
        chatName: chatName,
        senderName: senderName,
        senderId: senderId
      });
      
      logger.info('');
      if (parsedData && Object.keys(parsedData).length > 0) {
        logger.info('✅ УСПЕШНО ПОЛУЧЕНЫ РАСПАРСЕННЫЕ ДАННЫЕ ОТ OLLAMA');
        logger.info(`📊 Количество товаров в ответе: ${parsedData.products ? parsedData.products.length : 0}`);
        logger.info(`📊 Тип операции: ${parsedData.operationType || 'не указан'}`);
        logger.info(`📊 Это оборудование для майнинга: ${parsedData.isMiningEquipment !== false ? 'ДА' : 'НЕТ'}`);
      } else {
        // parsedData === null - ошибка парсинга, логируем для отладки, но не отправляем в бэкенд
        logger.warn('⚠️  Ollama вернул пустые данные или не удалось распарсить');
        logger.warn('   Это сообщение будет залогировано для отладки, но не отправлено в бэкенд');
        incrementFiltered();
      }
      logger.info('');
    } catch (ollamaError) {
      logger.error('═'.repeat(80));
      logger.error('❌ ОШИБКА ПРИ ПАРСИНГЕ ЧЕРЕЗ OLLAMA');
      logger.error('═'.repeat(80));
      logger.error(`Ошибка: ${ollamaError?.message || ollamaError?.toString() || 'Неизвестная ошибка'}`);
      
      // Дополнительная информация об ошибке
      if (ollamaError?.response) {
        logger.error(`HTTP статус: ${ollamaError.response.status}`);
        if (ollamaError.response.data) {
          try {
            const errorData = typeof ollamaError.response.data === 'string' 
              ? ollamaError.response.data 
              : JSON.stringify(ollamaError.response.data, null, 2);
            logger.error(`Тело ответа от Ollama: ${errorData.substring(0, 1000)}${errorData.length > 1000 ? '...' : ''}`);
          } catch (e) {
            logger.error(`Тело ответа от Ollama: ${String(ollamaError.response.data).substring(0, 1000)}`);
          }
        }
      }
      
      if (ollamaError?.request) {
        logger.error('Запрос был отправлен, но ответа не получено');
        logger.error(`URL: ${ollamaError.config?.url || 'неизвестно'}`);
      }
      
      if (ollamaError?.code) {
        logger.error(`Код ошибки: ${ollamaError.code}`);
      }
      
      if (ollamaError?.stack) {
        logger.error(`Стек ошибки:`);
        logger.error(ollamaError.stack);
      } else {
        logger.error('Стек ошибки: недоступен');
        logger.error(`Тип ошибки: ${typeof ollamaError}`);
        logger.error(`Ошибка как строка: ${String(ollamaError)}`);
      }
      
      logger.error('═'.repeat(80));
      logger.error('');
      // Продолжаем работу даже если Ollama недоступен
      parsedData = null; // Устанавливаем parsedData в null при ошибке
    }
    
    // Формируем данные сообщения
    const messageData = {
      messageId: `telegram_${chatId}_${message.id}`,
      chatId: chatId,
      chatName: chatName,
      chatType: chatType,
      senderId: senderId,
      senderName: senderName,
      senderUsername: senderUsername,
      senderPhoneNumber: senderPhone,
      content: content,
      timestamp: new Date(message.date * 1000).toISOString(),
      hasMedia: !!getMediaType(message),
      messageType: getMediaType(message) || 'text',
      isForwarded: !!message.fwdFrom,
      source: 'telegram',
      parsedData: parsedData // Добавляем распарсенные данные от Ollama
    };
    
    // Логируем входящее сообщение для обработки (ВСЕГДА, независимо от результата парсинга)
    logIncomingMessage(messageData);
    
    // Проверяем, является ли сообщение о продаже оборудования для майнинга
    if (parsedData && parsedData.isMiningEquipment === false) {
      logger.info('⏭️  СООБЩЕНИЕ НЕ О ПРОДАЖЕ ОБОРУДОВАНИЯ ДЛЯ МАЙНИНГА - ПРОПУСКАЕМ');
      logger.info('   Это сообщение не относится к оборудованию для майнинга, обработка прекращена');
      incrementFiltered();
      return; // Прекращаем обработку, не отправляем в API, но уже залогировано выше
    }
    
    // Если есть медиа
    // Оптимизация: медиа обрабатываем только если это критично, иначе пропускаем для экономии памяти
    if (messageData.hasMedia) {
      try {
        const mediaType = getMediaType(message);
        // Для экономии памяти: скачиваем медиа только если это изображение (может содержать текст)
        // Остальные типы медиа пропускаем
        if (mediaType === 'photo') {
          const media = await downloadMedia(message, client);
          if (media) {
            messageData.mediaMimetype = media.mimetype;
            messageData.mediaFilename = media.filename;
            // Ограничиваем размер base64 данных (максимум 1MB для экономии памяти)
            if (media.size && media.size < 1024 * 1024) {
              messageData.mediaData = media.data; // base64
            } else {
              logger.warn(`⚠️  Медиа слишком большое (${Math.round(media.size / 1024)}KB), пропускаем для экономии памяти`);
              messageData.mediaData = null;
            }
            messageData.mediaSize = media.size;
          } else {
            logger.warn(`⚠️  Не удалось скачать медиа из сообщения ${message.id}`);
          }
        } else {
          // Для других типов медиа не скачиваем, только указываем тип
          logger.debug(`📎 Медиа типа ${mediaType} пропущено для экономии памяти`);
          messageData.mediaMimetype = null;
          messageData.mediaFilename = null;
          messageData.mediaData = null;
          messageData.mediaSize = null;
        }
      } catch (mediaError) {
        logger.warn(`⚠️  Ошибка обработки медиа (продолжаем без медиа): ${mediaError.message}`);
        // Не увеличиваем счетчик ошибок для медиа, так как это не критично
      }
    }
    
    // Отправляем в Spring Boot API только если есть распарсенные данные о майнинге
    // Если parsedData === null, логируем для отладки, но не отправляем
    if (!parsedData || !parsedData.isMiningEquipment) {
      logger.warn('⚠️  Сообщение залогировано, но не отправлено в бэкенд (нет данных о майнинге)');
      return; // Не отправляем в бэкенд, но уже залогировано выше
    }
    
    const apiConfig = monitoringConfig.api;
    
    // Список API для отправки: localhost и production
    const apiTargets = [
      {
        url: 'http://localhost:8050',
        endpoint: apiConfig.endpoint || '/api/webhook/telegram',
        apiKey: apiConfig.apiKey || null
      },
      {
        url: 'https://minerhive.ru',
        endpoint: apiConfig.endpoint || '/api/webhook/telegram',
        apiKey: apiConfig.apiKey || null
      }
    ];
    
    const results = await sendToMultipleAPIs(messageData, apiTargets);
    
    // Логируем только ошибки
    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;
    
    if (failCount > 0) {
      results.forEach(result => {
        if (!result.success) {
          logger.error(`❌ Ошибка отправки в ${result.url}: ${result.error}`);
          incrementErrors();
        }
      });
    }
    
    // Увеличиваем счетчик обработанных сообщений только если хотя бы один API успешно получил сообщение
    if (successCount > 0) {
      incrementProcessed();
    } else {
      incrementErrors();
    }
    
  } catch (error) {
    logger.error('═'.repeat(80));
    logger.error('❌ КРИТИЧЕСКАЯ ОШИБКА ПРИ ОБРАБОТКЕ СООБЩЕНИЯ ИЗ TELEGRAM');
    logger.error('═'.repeat(80));
    
    /**
     * Преобразует объект с числовыми ключами (строка в виде объекта) обратно в строку
     * Например: {"0": "a", "1": "b", "2": "c"} -> "abc"
     */
    const convertObjectToString = (obj) => {
      if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
        return null;
      }
      
      const keys = Object.keys(obj);
      if (keys.length === 0) {
        return null;
      }
      
      const numericKeys = [];
      for (const key of keys) {
        const num = Number(key);
        if (isNaN(num) || num < 0 || num.toString() !== key) {
          return null;
        }
        numericKeys.push(num);
      }
      
      numericKeys.sort((a, b) => a - b);
      
      let result = '';
      for (const key of numericKeys) {
        const value = obj[key.toString()];
        if (typeof value === 'string') {
          result += value;
        } else {
          return null;
        }
      }
      
      return result.length > 0 ? result : null;
    };
    
    // Детальное логирование ошибки
    try {
      // Тип ошибки
      if (error?.name) {
        logger.error(`Тип ошибки: ${error.name}`);
      }
      
      // Код ошибки
      if (error?.code) {
        logger.error(`Код ошибки: ${error.code}`);
      }
      
      // Сообщение об ошибке
      let errorMessage = 'Неизвестная ошибка';
      if (error?.message) {
        // Проверяем, не является ли error.message объектом с числовыми ключами
        if (typeof error.message === 'object' && error.message !== null && !Array.isArray(error.message)) {
          const converted = convertObjectToString(error.message);
          if (converted) {
            errorMessage = converted;
          } else {
            errorMessage = JSON.stringify(error.message);
          }
        } else {
          errorMessage = String(error.message);
        }
      } else if (error?.toString && typeof error.toString === 'function') {
        try {
          const str = error.toString();
          if (str && str !== '[object Object]') {
            errorMessage = str;
          }
        } catch (e) {
          // Игнорируем ошибку при вызове toString
        }
      }
      
      // Если сообщение пустое, пытаемся получить информацию из объекта
      if (!errorMessage || errorMessage.trim() === '' || errorMessage === 'Неизвестная ошибка') {
        try {
          // Проверяем, не является ли сам error объектом с числовыми ключами
          const converted = convertObjectToString(error);
          if (converted) {
            errorMessage = converted;
          } else {
            // Пытаемся сериализовать ошибку в JSON
            const errorJson = JSON.stringify(error, Object.getOwnPropertyNames(error), 2);
            if (errorJson && errorJson !== '{}' && errorJson !== 'null') {
              logger.error(`Данные об ошибке (JSON):`);
              logger.error(errorJson.substring(0, 2000) + (errorJson.length > 2000 ? '\n... [обрезано]' : ''));
            }
          }
        } catch (e) {
          // Если не удалось сериализовать, пробуем другие способы
          logger.error(`Данные об ошибке (попытка 1): ${String(error)}`);
          logger.error(`Данные об ошибке (попытка 2): ${JSON.stringify(error)}`);
        }
      }
      
      logger.error(`Ошибка: ${errorMessage}`);
      
      // Стек ошибки
      let errorStack = 'Стек недоступен';
      if (error?.stack) {
        // Проверяем, не является ли error.stack объектом с числовыми ключами
        if (typeof error.stack === 'object' && error.stack !== null && !Array.isArray(error.stack)) {
          const converted = convertObjectToString(error.stack);
          if (converted) {
            errorStack = converted;
          } else {
            errorStack = JSON.stringify(error.stack);
          }
        } else {
          errorStack = String(error.stack);
        }
      } else if (error?.stackTrace) {
        if (typeof error.stackTrace === 'object' && error.stackTrace !== null && !Array.isArray(error.stackTrace)) {
          const converted = convertObjectToString(error.stackTrace);
          if (converted) {
            errorStack = converted;
          } else {
            errorStack = JSON.stringify(error.stackTrace);
          }
        } else {
          errorStack = String(error.stackTrace);
        }
      }
      
      logger.error(`Стек:`);
      logger.error(errorStack);
      
    } catch (logError) {
      // Если даже логирование ошибки вызвало ошибку, логируем это
      logger.error(`ОШИБКА ПРИ ЛОГИРОВАНИИ ОШИБКИ: ${logError?.message || logError?.toString() || 'Неизвестная ошибка'}`);
      logger.error(`Исходная ошибка (сырые данные): ${String(error)}`);
    }
    
    logger.error('═'.repeat(80));
    logger.error('');
    incrementErrors();
  }
}

/**
 * Обрабатывает тестовое сообщение (симуляция сообщения из Telegram)
 * @param {string} content - Текст сообщения
 * @param {string} chatName - Название чата (по умолчанию "Test Group")
 * @param {string} senderName - Имя отправителя (по умолчанию "Test User")
 * @param {string} senderId - ID отправителя (по умолчанию "999999999")
 * @param {string} chatId - ID чата (по умолчанию "-1000000000000")
 */
export async function handleTestMessage(
  content,
  chatName = 'Test Group',
  senderName = 'Test User',
  senderId = '999999999',
  chatId = '-1000000000000'
) {
  try {
    logger.info('═'.repeat(80));
    logger.info('🧪 ТЕСТОВОЕ СООБЩЕНИЕ (СИМУЛЯЦИЯ ИЗ TELEGRAM)');
    logger.info('═'.repeat(80));
    logger.info(`📱 Чат: ${chatName} (группа)`);
    logger.info(`👤 Отправитель: ${senderName} (ID: ${senderId})`);
    logger.info(`💬 Текст сообщения: ${content || '(пусто)'}`);
    logger.info(`⏰ Время: ${new Date().toISOString()}`);
    logger.info(`🆔 Chat ID: ${chatId}`);
    logger.info('');
    
    incrementReceived();
    
    // Парсим сообщение через Ollama
    let parsedData = null;
    try {
      logger.info('');
      logger.info('═'.repeat(80));
      logger.info('🤖 НАЧАЛО ПАРСИНГА ТЕСТОВОГО СООБЩЕНИЯ ЧЕРЕЗ OLLAMA');
      logger.info('═'.repeat(80));
      logger.info('');
      
      parsedData = await ollamaClient.parseMessage(content, {
        chatName: chatName,
        senderName: senderName,
        senderId: senderId
      });
      
      logger.info('');
      if (parsedData && Object.keys(parsedData).length > 0) {
        logger.info('✅ УСПЕШНО ПОЛУЧЕНЫ РАСПАРСЕННЫЕ ДАННЫЕ ОТ OLLAMA');
        logger.info(`📊 Количество товаров в ответе: ${parsedData.products ? parsedData.products.length : 0}`);
        logger.info(`📊 Тип операции: ${parsedData.operationType || 'не указан'}`);
        logger.info(`📊 Это оборудование для майнинга: ${parsedData.isMiningEquipment !== false ? 'ДА' : 'НЕТ'}`);
      } else {
        logger.warn('⚠️  Ollama вернул пустые данные или не удалось распарсить');
      }
      logger.info('');
    } catch (ollamaError) {
      logger.error('═'.repeat(80));
      logger.error('❌ ОШИБКА ПРИ ПАРСИНГЕ ТЕСТОВОГО СООБЩЕНИЯ ЧЕРЕЗ OLLAMA');
      logger.error('═'.repeat(80));
      logger.error(`Ошибка: ${ollamaError.message}`);
      if (ollamaError.stack) {
        logger.error(`Стек: ${ollamaError.stack}`);
      }
      logger.error('═'.repeat(80));
      logger.error('');
    }
    
    // Формируем данные сообщения
    const messageData = {
      messageId: `test_telegram_${chatId}_${Date.now()}`,
      chatId: chatId,
      chatName: chatName,
      chatType: 'group',
      senderId: senderId,
      senderName: senderName,
      senderUsername: null,
      senderPhoneNumber: null,
      content: content,
      timestamp: new Date().toISOString(),
      hasMedia: false,
      messageType: 'text',
      isForwarded: false,
      source: 'telegram',
      parsedData: parsedData
    };
    
    // Логируем входящее сообщение для обработки
    logIncomingMessage(messageData);
    
    // Проверяем, является ли сообщение о продаже оборудования для майнинга
    if (parsedData && parsedData.isMiningEquipment === false) {
      logger.info('⏭️  СООБЩЕНИЕ НЕ О ПРОДАЖЕ ОБОРУДОВАНИЯ ДЛЯ МАЙНИНГА - ПРОПУСКАЕМ');
      logger.info('   Это сообщение не относится к оборудованию для майнинга, обработка прекращена');
      incrementFiltered();
      return {
        success: true,
        message: 'Сообщение обработано, но не является оборудованием для майнинга',
        parsedData: parsedData,
        sentToBackend: false
      };
    }
    
    // Отправляем в Spring Boot API только если есть распарсенные данные о майнинге
    if (!parsedData || !parsedData.isMiningEquipment) {
      logger.warn('⚠️  Сообщение залогировано, но не отправлено в бэкенд (нет данных о майнинге)');
      incrementFiltered();
      return {
        success: true,
        message: 'Сообщение обработано, но не отправлено в бэкенд (нет данных о майнинге)',
        parsedData: parsedData,
        sentToBackend: false
      };
    }
    
    const monitoringConfig = getMonitoringConfig();
    const apiConfig = monitoringConfig.api;
    
    // Список API для отправки: localhost и production
    const apiTargets = [
      {
        url: 'http://localhost:8050',
        endpoint: apiConfig.endpoint || '/api/webhook/telegram',
        apiKey: apiConfig.apiKey || null
      },
      {
        url: 'https://minerhive.ru',
        endpoint: apiConfig.endpoint || '/api/webhook/telegram',
        apiKey: apiConfig.apiKey || null
      }
    ];
    
    const results = await sendToMultipleAPIs(messageData, apiTargets);
    
    // Логируем результаты
    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;
    
    logger.info(`📊 Результаты отправки тестового сообщения: ${successCount} успешно, ${failCount} ошибок`);
    results.forEach(result => {
      if (result.success) {
        logger.info(`✅ ${result.url}: успешно отправлено`);
      } else {
        logger.error(`❌ ${result.url}: ${result.error}`);
      }
    });
    
    if (successCount > 0) {
      incrementProcessed();
    } else {
      incrementErrors();
    }
    
    logger.info('═'.repeat(80));
    logger.info('✅ ОБРАБОТКА ТЕСТОВОГО СООБЩЕНИЯ ЗАВЕРШЕНА');
    logger.info('═'.repeat(80));
    logger.info('');
    
    return {
      success: true,
      message: 'Тестовое сообщение успешно обработано',
      parsedData: parsedData,
      sentToBackend: successCount > 0,
      results: results
    };
    
  } catch (error) {
    logger.error('═'.repeat(80));
    logger.error('❌ КРИТИЧЕСКАЯ ОШИБКА ПРИ ОБРАБОТКЕ ТЕСТОВОГО СООБЩЕНИЯ');
    logger.error('═'.repeat(80));
    logger.error('Ошибка:', error.message);
    logger.error('Стек:', error.stack);
    logger.error('═'.repeat(80));
    logger.error('');
    incrementErrors();
    
    throw error;
  }
}

/**
 * Инициализирует обработчик сообщений
 */
export function initializeMessageHandler() {
  const client = getClient();
  if (!client) {
    logger.error('❌ Не удалось инициализировать обработчик: клиент не создан');
    return;
  }
  
  logger.info('📨 Инициализация обработчика сообщений Telegram...');
  
  // Обработчик новых сообщений
  client.addEventHandler(handleMessage, new NewMessage({}));
  
  // Обработчик отредактированных сообщений
  client.addEventHandler(handleMessage, new NewMessage({ func: (e) => e.message.editDate !== undefined }));
  
  logger.info('✅ Обработчик сообщений Telegram инициализирован');
}

