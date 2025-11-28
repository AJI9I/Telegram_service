import pg from 'pg';
import { config } from './config.js';
import { logger } from './logger.js';

const { Pool } = pg;

// Пул соединений с PostgreSQL
let pool = null;

/**
 * Инициализирует подключение к PostgreSQL
 */
export async function initializeDatabase() {
  try {
    if (pool) {
      logger.info('📦 Подключение к БД уже инициализировано');
      return pool;
    }

    // Настройки подключения синхронизированы с Spring Boot
    // По умолчанию используются те же параметры: localhost:5432, postgres/vasagaroot
    const dbConfig = {
      host: config.dbHost || 'localhost',
      port: config.dbPort || 5432,
      database: config.dbName || 'telegram_service',
      user: config.dbUser || 'postgres',
      password: config.dbPassword || 'vasagaroot', // Синхронизировано с Spring Boot
      max: 5, // Оптимизировано: уменьшено с 20 до 5 для экономии памяти
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    };

    pool = new Pool(dbConfig);

    // Обработка ошибок пула
    pool.on('error', (err) => {
      logger.error('❌ Неожиданная ошибка на неактивном клиенте пула PostgreSQL', err);
    });

    logger.info(`✅ Подключение к PostgreSQL инициализировано: ${dbConfig.host}:${dbConfig.port}/${dbConfig.database}`);
    
    // Проверяем подключение
    return await testConnection();
  } catch (error) {
    logger.error('❌ Ошибка инициализации подключения к PostgreSQL:', error);
    throw error;
  }
}

/**
 * Проверяет подключение к БД
 */
async function testConnection() {
  try {
    const result = await pool.query('SELECT NOW()');
    logger.info('✅ Подключение к PostgreSQL успешно установлено');
    return pool;
  } catch (error) {
    logger.error('❌ Ошибка подключения к PostgreSQL:', error);
    throw error;
  }
}

/**
 * Получает или создает запись о группе в БД (минимальная информация)
 * @param {string} chatId - ID чата (нормализованный)
 * @param {string} chatName - Название чата
 * @param {string} chatType - Тип чата ('group', 'channel', 'personal')
 * @param {string|null} username - Username чата (если есть)
 * @param {boolean} isChannel - Является ли каналом
 * @param {boolean} isGroup - Является ли группой
 * @returns {Promise<Object>} Объект с информацией о группе из БД
 */
export async function getOrCreateGroup(chatId, chatName = null, chatType = 'group', username = null, isChannel = false, isGroup = false) {
  if (!pool) {
    try {
      await initializeDatabase();
    } catch (initError) {
      logger.warn(`⚠️  Не удалось инициализировать БД для getOrCreateGroup: ${initError.message}`);
      throw initError;
    }
  }

  try {
    // Сначала пытаемся найти существующую запись
    const findResult = await pool.query(
      'SELECT * FROM telegram_groups WHERE chat_id = $1',
      [chatId]
    );

    if (findResult.rows.length > 0) {
      // Обновляем информацию о последнем сообщении
      await pool.query(
        `UPDATE telegram_groups 
         SET last_message_at = CURRENT_TIMESTAMP,
             message_count = message_count + 1,
             chat_name = COALESCE($1, chat_name),
             username = COALESCE($2, username),
             updated_at = CURRENT_TIMESTAMP
         WHERE chat_id = $3`,
        [chatName, username, chatId]
      );

      return findResult.rows[0];
    }

    // Создаем новую запись с минимальной информацией
    const insertResult = await pool.query(
      `INSERT INTO telegram_groups 
       (chat_id, chat_name, chat_type, username, is_channel, is_group, first_seen_at, last_message_at, message_count, full_info_loaded)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, FALSE)
       RETURNING *`,
      [chatId, chatName, chatType, username, isChannel, isGroup]
    );

    logger.info(`📝 Создана новая запись о группе в БД: ${chatId} (${chatName || 'без названия'})`);
    return insertResult.rows[0];
  } catch (error) {
    logger.error(`❌ Ошибка при работе с БД (getOrCreateGroup): ${error.message}`, error);
    throw error;
  }
}

/**
 * Проверяет, нужно ли мониторить группу (быстрая проверка из БД)
 * @param {string} chatId - ID чата
 * @returns {Promise<boolean>} true, если группа в списке мониторинга
 */
export async function isGroupMonitored(chatId) {
  if (!pool) {
    try {
      await initializeDatabase();
    } catch (initError) {
      logger.warn(`⚠️  Не удалось инициализировать БД для isGroupMonitored: ${initError.message}`);
      return false; // Возвращаем false, чтобы использовать fallback на конфиг
    }
  }

  try {
    const result = await pool.query(
      'SELECT is_monitored FROM telegram_groups WHERE chat_id = $1',
      [chatId]
    );

    if (result.rows.length === 0) {
      return false;
    }

    return result.rows[0].is_monitored === true;
  } catch (error) {
    logger.error(`❌ Ошибка при проверке мониторинга группы в БД: ${error.message}`, error);
    return false;
  }
}

/**
 * Обновляет флаг мониторинга для группы
 * @param {string} chatId - ID чата
 * @param {boolean} isMonitored - Флаг мониторинга
 */
export async function updateGroupMonitoring(chatId, isMonitored) {
  if (!pool) {
    await initializeDatabase();
  }

  try {
    await pool.query(
      'UPDATE telegram_groups SET is_monitored = $1, updated_at = CURRENT_TIMESTAMP WHERE chat_id = $2',
      [isMonitored, chatId]
    );
  } catch (error) {
    logger.error(`❌ Ошибка при обновлении флага мониторинга: ${error.message}`, error);
    throw error;
  }
}

/**
 * Сохраняет полную информацию о группе (используется на странице выбора групп)
 * @param {string} chatId - ID чата
 * @param {Object} fullInfo - Полная информация о группе
 */
export async function saveFullGroupInfo(chatId, fullInfo) {
  if (!pool) {
    await initializeDatabase();
  }

  try {
    await pool.query(
      `UPDATE telegram_groups 
       SET full_info_loaded = TRUE,
           full_info_json = $1,
           chat_name = COALESCE($2, chat_name),
           username = COALESCE($3, username),
           is_channel = COALESCE($4, is_channel),
           is_group = COALESCE($5, is_group),
           updated_at = CURRENT_TIMESTAMP
       WHERE chat_id = $6`,
      [
        JSON.stringify(fullInfo),
        fullInfo.name || fullInfo.title || null,
        fullInfo.username || null,
        fullInfo.isChannel || false,
        fullInfo.isGroup || false,
        chatId
      ]
    );

    logger.debug(`💾 Сохранена полная информация о группе: ${chatId}`);
  } catch (error) {
    logger.error(`❌ Ошибка при сохранении полной информации о группе: ${error.message}`, error);
    throw error;
  }
}

/**
 * Получает список всех групп из БД (для страницы выбора групп)
 * @param {boolean} onlyMonitored - Только мониторируемые группы
 * @returns {Promise<Array>} Массив групп
 */
export async function getAllGroups(onlyMonitored = false) {
  if (!pool) {
    await initializeDatabase();
  }

  try {
    let query = 'SELECT * FROM telegram_groups WHERE chat_type IN ($1, $2) ORDER BY chat_name';
    const params = ['group', 'channel'];

    if (onlyMonitored) {
      query = 'SELECT * FROM telegram_groups WHERE chat_type IN ($1, $2) AND is_monitored = TRUE ORDER BY chat_name';
    }

    const result = await pool.query(query, params);
    return result.rows;
  } catch (error) {
    logger.error(`❌ Ошибка при получении списка групп из БД: ${error.message}`, error);
    throw error;
  }
}

/**
 * Получает полную информацию о группе из БД (если она была загружена)
 * @param {string} chatId - ID чата
 * @returns {Promise<Object|null>} Полная информация о группе или null
 */
export async function getFullGroupInfo(chatId) {
  if (!pool) {
    await initializeDatabase();
  }

  try {
    const result = await pool.query(
      'SELECT full_info_json FROM telegram_groups WHERE chat_id = $1 AND full_info_loaded = TRUE',
      [chatId]
    );

    if (result.rows.length === 0 || !result.rows[0].full_info_json) {
      return null;
    }

    return result.rows[0].full_info_json;
  } catch (error) {
    logger.error(`❌ Ошибка при получении полной информации о группе: ${error.message}`, error);
    return null;
  }
}

/**
 * Обновляет список мониторируемых групп на основе конфигурации
 * @param {Array<string>} monitoredGroupIds - Массив ID групп для мониторинга
 * @param {boolean} monitorAll - Если true, мониторим все группы
 */
export async function updateMonitoredGroups(monitoredGroupIds, monitorAll = false) {
  if (!pool) {
    await initializeDatabase();
  }

  try {
    if (monitorAll) {
      // Если мониторим все группы, устанавливаем флаг для всех групп
      await pool.query('UPDATE telegram_groups SET is_monitored = TRUE WHERE chat_type IN ($1, $2)', ['group', 'channel']);
      logger.info(`✅ Установлен мониторинг для всех групп`);
    } else {
      // Сначала сбрасываем все флаги мониторинга
      await pool.query('UPDATE telegram_groups SET is_monitored = FALSE');

      // Затем устанавливаем флаги для выбранных групп
      if (monitoredGroupIds && monitoredGroupIds.length > 0) {
        const placeholders = monitoredGroupIds.map((_, index) => `$${index + 1}`).join(',');
        await pool.query(
          `UPDATE telegram_groups SET is_monitored = TRUE WHERE chat_id IN (${placeholders})`,
          monitoredGroupIds
        );
      }

      logger.info(`✅ Обновлен список мониторируемых групп: ${monitoredGroupIds ? monitoredGroupIds.length : 0} групп`);
    }
  } catch (error) {
    logger.error(`❌ Ошибка при обновлении списка мониторируемых групп: ${error.message}`, error);
    throw error;
  }
}

/**
 * Закрывает все соединения с БД
 */
export async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
    logger.info('📦 Подключение к PostgreSQL закрыто');
  }
}

