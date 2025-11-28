import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { Api } from 'telegram/tl/index.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config.js';
import { logger } from './logger.js';
import readline from 'readline';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let client = null;
let clientStatus = {
  status: 'disconnected',
  isReady: false,
  userInfo: null,
  error: null,
  authCodeRequired: false,
  authPasswordRequired: false,
  phoneCodeHash: null,
  phoneNumber: null
};

// Кэш для списка чатов - храним ТОЛЬКО ID для экономии памяти
// Полная информация загружается только по требованию
let chatsCache = {
  ids: null, // Только ID чатов: { groups: [id1, id2, ...], personalChats: [id1, id2, ...] }
  timestamp: null,
  ttl: 30 * 60 * 1000 // 30 минут (увеличено, так как храним только ID)
};

// Создаем интерфейс для ввода данных из консоли (для fallback)
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function question(prompt) {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

/**
 * Загружает сохраненную сессию
 */
function loadSession() {
  const sessionFile = path.join(__dirname, config.sessionPath, 'session.txt');
  try {
    if (fs.existsSync(sessionFile)) {
      const sessionString = fs.readFileSync(sessionFile, 'utf8').trim();
      if (sessionString) {
        return new StringSession(sessionString);
      }
    }
  } catch (error) {
    logger.warn('Не удалось загрузить сессию:', error.message);
  }
  return new StringSession('');
}

/**
 * Сохраняет сессию
 */
function saveSession(sessionString) {
  const sessionDir = path.join(__dirname, config.sessionPath);
  try {
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }
    const sessionFile = path.join(sessionDir, 'session.txt');
    fs.writeFileSync(sessionFile, sessionString, 'utf8');
    logger.info('✅ Сессия сохранена');
  } catch (error) {
    logger.error('❌ Ошибка сохранения сессии:', error);
  }
}

/**
 * Инициализирует Telegram клиент
 */
export async function initializeClient() {
  try {
    if (!config.apiId || !config.apiHash) {
      throw new Error('TELEGRAM_API_ID и TELEGRAM_API_HASH не установлены. Получите их на https://my.telegram.org/auth');
    }

    logger.info('🤖 Инициализация Telegram клиента...');
    logger.info('   API ID: ' + config.apiId);
    logger.info('   API Hash: ' + (config.apiHash ? '***установлен***' : 'НЕ УСТАНОВЛЕН'));
    
    const session = loadSession();
    client = new TelegramClient(session, config.apiId, config.apiHash, {
      connectionRetries: 5,
      // Оптимизация памяти: ограничиваем кэширование entities
      // Без этих настроек GramJS может кэшировать все entities, что занимает много памяти
      deviceModel: 'Telegram Service',
      systemVersion: '1.0',
      appVersion: '1.0',
      langCode: 'ru',
    });
    
    // Периодическая очистка entityCache для контроля памяти
    // Очищаем кэш каждые 30 минут, чтобы не накапливать entities
    // Это предотвращает утечку памяти при большом количестве чатов
    const entityCacheCleanupInterval = setInterval(() => {
      if (client && client._entityCache && client._entityCache.cacheMap) {
        const sizeBefore = client._entityCache.cacheMap.size;
        try {
          // Сохраняем текущего пользователя (если есть в кэше)
          let meEntity = null;
          if (clientStatus.userInfo && clientStatus.userInfo.id) {
            const meId = clientStatus.userInfo.id;
            try {
              // Пытаемся получить entity текущего пользователя из кэша
              meEntity = client._entityCache.get(meId);
            } catch (e) {
              // Игнорируем - пользователь может не быть в кэше
            }
          }
          
          // Очищаем весь кэш
          client._entityCache.cacheMap.clear();
          
          // Восстанавливаем текущего пользователя, если был
          if (meEntity) {
            client._entityCache.add(meEntity);
          }
          
          const sizeAfter = client._entityCache.cacheMap.size;
          if (sizeBefore > 0) {
            logger.info(`🧹 Очистка entityCache: было ${sizeBefore} entities, осталось ${sizeAfter}`);
          }
        } catch (error) {
          logger.warn(`⚠️  Ошибка при очистке entityCache: ${error.message}`);
        }
      }
    }, 30 * 60 * 1000); // Каждые 30 минут
    
    // Сохраняем interval ID для возможной очистки при остановке
    client._entityCacheCleanupInterval = entityCacheCleanupInterval;

    // Обработчик ошибок
    client.addEventHandler((update) => {
      if (update.error) {
        logger.error('❌ Ошибка Telegram клиента:', update.error);
        clientStatus.status = 'error';
        clientStatus.error = update.error.message;
        clientStatus.isReady = false;
      }
    });

    logger.info('📱 Подключение к Telegram...');
    
    await client.connect();
    
    // Проверяем, авторизован ли клиент
    if (!(await client.checkAuthorization())) {
      logger.info('🔐 Требуется авторизация...');
      clientStatus.status = 'connecting';
      
      // Если номер телефона указан в конфиге, начинаем авторизацию
      if (config.phoneNumber) {
        await startAuth(config.phoneNumber);
      } else {
        // Иначе ждем авторизации через веб-интерфейс
        logger.info('📱 Ожидание авторизации через веб-интерфейс...');
        logger.info('   Откройте http://localhost:' + config.webPort + ' для авторизации');
      }
    }
    
    // Получаем информацию о пользователе
    const me = await client.getMe();
    clientStatus.userInfo = {
      id: me.id.toString(),
      firstName: me.firstName || '',
      lastName: me.lastName || '',
      username: me.username || '',
      phone: me.phone || ''
    };
    
    clientStatus.status = 'ready';
    clientStatus.isReady = true;
    clientStatus.error = null;
    clientStatus.authCodeRequired = false;
    clientStatus.authPasswordRequired = false;
    
    logger.info('✅ Telegram клиент успешно инициализирован');
    logger.info(`   Подключен как: ${me.firstName || ''} ${me.lastName || ''}${me.username ? ` (@${me.username})` : ''}`);
    logger.info(`   ID: ${me.id}, Телефон: ${me.phone || 'не указан'}`);
    
    return client;
  } catch (error) {
    logger.error('❌ Ошибка инициализации Telegram клиента:', error);
    clientStatus.status = 'error';
    clientStatus.error = error.message;
    clientStatus.isReady = false;
    throw error;
  }
}

/**
 * Получает экземпляр клиента
 */
export function getClient() {
  return client;
}

/**
 * Получает статус клиента
 */
export function getClientStatus() {
  return { ...clientStatus };
}

/**
 * Начинает процесс авторизации (отправка кода)
 */
export async function startAuth(phoneNumber) {
  try {
    if (!client) {
      throw new Error('Клиент не инициализирован');
    }
    
    logger.info(`📱 Отправка кода подтверждения на номер: ${phoneNumber}`);
    clientStatus.phoneNumber = phoneNumber;
    clientStatus.status = 'connecting';
    clientStatus.authCodeRequired = true;
    clientStatus.error = null;
    
    const result = await client.sendCode({
      apiId: config.apiId,
      apiHash: config.apiHash,
    }, phoneNumber);
    
    clientStatus.phoneCodeHash = result.phoneCodeHash;
    logger.info('✅ Код подтверждения отправлен. Проверьте Telegram.');
    
    return { success: true, phoneCodeHash: result.phoneCodeHash };
  } catch (error) {
    logger.error('❌ Ошибка отправки кода:', error);
    clientStatus.error = error.message;
    clientStatus.status = 'error';
    throw error;
  }
}

/**
 * Подтверждает код авторизации
 */
export async function confirmCode(code) {
  try {
    if (!client) {
      throw new Error('Клиент не инициализирован');
    }
    
    if (!clientStatus.phoneCodeHash || !clientStatus.phoneNumber) {
      throw new Error('Сначала отправьте код подтверждения');
    }
    
    logger.info('🔐 Подтверждение кода...');
    
    try {
      await client.invoke(
        new Api.auth.SignIn({
          phoneNumber: clientStatus.phoneNumber,
          phoneCodeHash: clientStatus.phoneCodeHash,
          phoneCode: code,
        })
      );
      
      // Успешная авторизация
      await finalizeAuth();
      return { success: true, requiresPassword: false };
    } catch (error) {
      // Если требуется пароль 2FA
      if (error.errorMessage === 'SESSION_PASSWORD_NEEDED') {
        logger.info('🔒 Требуется пароль двухфакторной аутентификации');
        clientStatus.authPasswordRequired = true;
        clientStatus.authCodeRequired = false;
        return { success: false, requiresPassword: true };
      } else {
        throw error;
      }
    }
  } catch (error) {
    logger.error('❌ Ошибка подтверждения кода:', error);
    clientStatus.error = error.message;
    throw error;
  }
}

/**
 * Подтверждает пароль 2FA
 */
export async function confirmPassword(password) {
  try {
    if (!client) {
      throw new Error('Клиент не инициализирован');
    }
    
    logger.info('🔒 Проверка пароля 2FA...');
    
    const passwordCheck = await client.invoke(
      new Api.account.GetPassword()
    );
    
    const { computeCheck } = await import('telegram/Password/index.js');
    const check = await computeCheck(passwordCheck, password);
    
    await client.invoke(
      new Api.auth.CheckPassword({
        password: check,
      })
    );
    
    // Успешная авторизация
    await finalizeAuth();
    return { success: true };
  } catch (error) {
    logger.error('❌ Ошибка проверки пароля:', error);
    clientStatus.error = error.message;
    throw error;
  }
}

/**
 * Завершает авторизацию и получает информацию о пользователе
 */
async function finalizeAuth() {
  // Сохраняем сессию после успешной авторизации
  if (client.session instanceof StringSession) {
    saveSession(client.session.save());
  }
  
  // Получаем информацию о пользователе
  const me = await client.getMe();
  clientStatus.userInfo = {
    id: me.id.toString(),
    firstName: me.firstName || '',
    lastName: me.lastName || '',
    username: me.username || '',
    phone: me.phone || ''
  };
  
  clientStatus.status = 'ready';
  clientStatus.isReady = true;
  clientStatus.error = null;
  clientStatus.authCodeRequired = false;
  clientStatus.authPasswordRequired = false;
  clientStatus.phoneCodeHash = null;
  clientStatus.phoneNumber = null;
  
  // Очищаем кэш чатов при новом подключении
  clearChatsCache();
  
  logger.info('✅ Telegram клиент успешно авторизован');
  logger.info(`   Подключен как: ${me.firstName || ''} ${me.lastName || ''}${me.username ? ` (@${me.username})` : ''}`);
  logger.info(`   ID: ${me.id}, Телефон: ${me.phone || 'не указан'}`);
}

/**
 * Останавливает клиент
 */
export async function destroyClient() {
  if (client) {
    try {
      logger.info('🛑 Остановка Telegram клиента...');
      await client.disconnect();
      client = null;
      clientStatus.status = 'disconnected';
      clientStatus.isReady = false;
      logger.info('✅ Telegram клиент остановлен');
    } catch (error) {
      logger.error('❌ Ошибка остановки клиента:', error);
    }
  }
  rl.close();
}

/**
 * Получает только ID чатов (минимальная информация для экономии памяти)
 * Полная информация загружается только по требованию через getChatsFull()
 */
export async function getChatsIds(forceRefresh = false) {
  if (!client || !clientStatus.isReady) {
    // Если есть кэш ID, возвращаем его
    if (chatsCache.ids && !forceRefresh) {
      logger.debug('📋 Используем кэшированные ID чатов');
      return chatsCache.ids;
    }
    return { groups: [], personalChats: [] };
  }
  
  // Проверяем кэш
  const now = Date.now();
  if (!forceRefresh && chatsCache.ids && chatsCache.timestamp && (now - chatsCache.timestamp) < chatsCache.ttl) {
    logger.debug('📋 Используем кэшированные ID чатов (возраст: ' + Math.round((now - chatsCache.timestamp) / 1000) + ' сек)');
    return chatsCache.ids;
  }
  
  try {
    logger.info('📋 Получение ID чатов из Telegram (только ID для экономии памяти)...');
    
    // Устанавливаем таймаут для запроса
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Таймаут получения списка чатов (30 секунд)')), 30000);
    });
    
    // Запрашиваем диалоги с ограничением
    const dialogsPromise = client.getDialogs({
      limit: 200 // Можно больше, так как храним только ID
    });
    
    const dialogs = await Promise.race([dialogsPromise, timeoutPromise]);
    
    const groupIds = [];
    const personalChatIds = [];
    
    for (const dialog of dialogs) {
      try {
        // Получаем только ID
        let chatId = null;
        
        if (dialog?.isGroup || dialog?.isChannel) {
          const entity = dialog?.entity;
          if (entity) {
            // Для каналов и супергрупп: -100 + channelId
            if (entity instanceof Api.Channel && entity.id) {
              chatId = `-100${entity.id.toString()}`;
            } 
            // Для обычных групп: -groupId
            else if (entity instanceof Api.Chat && entity.id) {
              chatId = `-${entity.id.toString()}`;
            }
          }
        } else {
          // Для личных чатов
          const entity = dialog?.entity;
          if (entity && entity.id) {
            chatId = entity.id.toString();
          }
        }
        
        if (chatId) {
          if (dialog?.isGroup || dialog?.isChannel) {
            groupIds.push(chatId);
          } else {
            personalChatIds.push(chatId);
          }
        }
      } catch (dialogError) {
        logger.debug(`⚠️ Ошибка обработки диалога для ID: ${dialogError.message}`);
        continue;
      }
    }
    
    const result = { groups: groupIds, personalChats: personalChatIds };
    
    // Сохраняем в кэш только ID
    chatsCache.ids = result;
    chatsCache.timestamp = Date.now();
    
    logger.info(`✅ Получено ${groupIds.length} ID групп и ${personalChatIds.length} ID личных чатов (кэшировано только ID)`);
    return result;
  } catch (error) {
    logger.error('❌ Ошибка получения ID чатов:', error);
    
    // Если есть кэш, возвращаем его при ошибке
    if (chatsCache.ids) {
      logger.warn('⚠️  Используем устаревшие кэшированные ID из-за ошибки');
      return chatsCache.ids;
    }
    
    return { groups: [], personalChats: [] };
  }
}

/**
 * Получает полный список чатов с полной информацией (только когда действительно нужно)
 * Используется на странице выбора групп
 */
export async function getChatsFull(forceRefresh = false) {
  if (!client || !clientStatus.isReady) {
    return { groups: [], personalChats: [] };
  }
  
  try {
    logger.info('📋 Загрузка полной информации о чатах из Telegram...');
    
    // Сначала получаем ID чатов
    const idsData = await getChatsIds(forceRefresh);
    
    // Устанавливаем таймаут для запроса
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Таймаут получения списка чатов (60 секунд)')), 60000);
    });
    
    // Запрашиваем диалоги с полной информацией
    const dialogsPromise = client.getDialogs({
      limit: 200
    });
    
    const dialogs = await Promise.race([dialogsPromise, timeoutPromise]);
    
    const groups = [];
    const personalChats = [];
    
    for (const dialog of dialogs) {
      try {
        // Получаем правильный ID для групп (отрицательный)
        let chatId = dialog?.id ? dialog.id.toString() : 'unknown';
        let chatName = (dialog?.name && typeof dialog.name === 'string') ? dialog.name : 'Unknown';
        
        // Для групп и каналов ID должен быть отрицательным
        if (dialog?.isGroup || dialog?.isChannel) {
          const entity = dialog?.entity;
          if (entity) {
            // Получаем название из entity
            if (entity.title && typeof entity.title === 'string') {
              chatName = entity.title;
            }
            
            // Для каналов и супергрупп: -100 + channelId
            if (entity instanceof Api.Channel && entity.id) {
              chatId = `-100${entity.id.toString()}`;
            } 
            // Для обычных групп: -groupId
            else if (entity instanceof Api.Chat && entity.id) {
              chatId = `-${entity.id.toString()}`;
            }
          }
        } else {
          // Для личных чатов получаем имя пользователя
          const entity = dialog?.entity;
          if (entity) {
            const firstName = (entity.firstName && typeof entity.firstName === 'string') ? entity.firstName : '';
            const lastName = (entity.lastName && typeof entity.lastName === 'string') ? entity.lastName : '';
            if (firstName || lastName) {
              chatName = `${firstName} ${lastName}`.trim();
            }
            if (entity.username && typeof entity.username === 'string') {
              chatName += ` (@${entity.username})`;
            }
            if (entity.id) {
              chatId = entity.id.toString();
            }
          }
        }
      
        // Получаем дополнительную информацию о чате
        let username = null;
        let fullName = chatName;
        
        if (dialog?.isGroup || dialog?.isChannel) {
          const entity = dialog?.entity;
          if (entity && entity.username && typeof entity.username === 'string') {
            username = entity.username;
            fullName = `${chatName} (@${username})`;
          }
        }
        
        const chatInfo = {
          id: chatId,
          name: chatName,
          fullName: fullName,
          username: username,
          isGroup: dialog?.isGroup || dialog?.isChannel || false,
          isChannel: dialog?.isChannel || false,
          unreadCount: (dialog?.unreadCount && typeof dialog.unreadCount === 'number') ? dialog.unreadCount : 0,
          lastMessage: '' // Не загружаем для экономии памяти
        };
        
        if (dialog?.isGroup || dialog?.isChannel) {
          groups.push(chatInfo);
        } else {
          personalChats.push(chatInfo);
        }
      } catch (dialogError) {
        logger.warn(`⚠️ Ошибка обработки диалога: ${dialogError.message}`);
        continue;
      }
    }
    
    // Сортируем по названию
    groups.sort((a, b) => a.name.localeCompare(b.name));
    personalChats.sort((a, b) => a.name.localeCompare(b.name));
    
    const result = { groups, personalChats };
    
    logger.info(`✅ Загружена полная информация о ${groups.length} группах и ${personalChats.length} личных чатах`);
    return result;
  } catch (error) {
    logger.error('❌ Ошибка получения полного списка чатов:', error);
    return { groups: [], personalChats: [] };
  }
}

/**
 * Получает список чатов (для обратной совместимости)
 * По умолчанию возвращает только ID, полная информация через getChatsFull()
 */
export async function getChats(forceRefresh = false) {
  // Для обратной совместимости возвращаем только ID
  return await getChatsIds(forceRefresh);
}

/**
 * Очищает кэш списка чатов
 */
export function clearChatsCache() {
  chatsCache.ids = null;
  chatsCache.timestamp = null;
  logger.info('🗑️  Кэш ID чатов очищен');
}

/**
 * Получает информацию о чате по ID
 * ОПТИМИЗАЦИЯ ПАМЯТИ: Не использует getEntity(), получает данные из БД
 */
export async function getChatInfo(chatId) {
  if (!client || !clientStatus.isReady) {
    return null;
  }
  
  // ОПТИМИЗАЦИЯ: Получаем информацию из БД, а не через getEntity()
  // Это предотвращает кэширование entity в памяти TelegramClient
  try {
    const { getAllGroups } = await import('./db-manager.js');
    const groups = await getAllGroups(false);
    const group = groups.find(g => g.chat_id === chatId);
    
    if (group) {
      return {
        id: group.chat_id,
        title: group.chat_name || 'Unknown',
        username: group.username || null,
        isGroup: group.is_group || false,
        isChannel: group.is_channel || false
      };
    }
    
    return null;
  } catch (error) {
    logger.error(`❌ Ошибка получения информации о чате ${chatId}:`, error);
    return null;
  }
}

/**
 * Очищает entityCache вручную (для тестирования или по требованию)
 * @returns {number} Количество удаленных entities
 */
export function clearEntityCache() {
  if (!client || !client._entityCache || !client._entityCache.cacheMap) {
    return 0;
  }
  
  try {
    const sizeBefore = client._entityCache.cacheMap.size;
    
    // Сохраняем текущего пользователя (если есть)
    let meEntity = null;
    if (clientStatus.userInfo && clientStatus.userInfo.id) {
      const meId = clientStatus.userInfo.id;
      try {
        meEntity = client._entityCache.get(meId);
      } catch (e) {
        // Игнорируем
      }
    }
    
    // Очищаем кэш
    client._entityCache.cacheMap.clear();
    
    // Восстанавливаем текущего пользователя
    if (meEntity) {
      client._entityCache.add(meEntity);
    }
    
    const cleared = sizeBefore - client._entityCache.cacheMap.size;
    logger.info(`🧹 Ручная очистка entityCache: удалено ${cleared} entities`);
    return cleared;
  } catch (error) {
    logger.error(`❌ Ошибка при ручной очистке entityCache: ${error.message}`);
    return 0;
  }
}

/**
 * Получает размер entityCache (количество entities в кэше)
 * @returns {number} Количество entities в кэше
 */
export function getEntityCacheSize() {
  if (!client || !client._entityCache || !client._entityCache.cacheMap) {
    return 0;
  }
  return client._entityCache.cacheMap.size;
}
