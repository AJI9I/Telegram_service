// Буфер для хранения логов отправленных сообщений в бэкенд
// Оптимизировано: уменьшено до 100 записей и не храним полный JSON для экономии памяти
const MAX_SENT_MESSAGES = 100;
const sentMessages = [];

/**
 * Добавляет лог отправленного сообщения в буфер
 * @param {Object} messageData - Данные отправленного сообщения
 * @param {string} url - URL бэкенда
 * @param {boolean} success - Успешность отправки
 * @param {Object} response - Ответ от сервера (если есть)
 * @param {string} error - Ошибка (если есть)
 */
export function addSentMessage(messageData, url, success, response = null, error = null) {
  // Сохраняем только метаданные, не полный JSON для экономии памяти
  const logEntry = {
    timestamp: new Date().toISOString(),
    url: url,
    success: success,
    // Сохраняем только ключевые метаданные, не весь messageData
    messageId: messageData?.messageId || null,
    chatId: messageData?.chatId || null,
    chatName: messageData?.chatName || null,
    contentPreview: messageData?.content ? (messageData.content.substring(0, 100) + (messageData.content.length > 100 ? '...' : '')) : null,
    hasParsedData: !!messageData?.parsedData,
    parsedDataProductsCount: messageData?.parsedData?.products?.length || 0,
    response: response ? (typeof response === 'object' ? JSON.stringify(response).substring(0, 200) : String(response).substring(0, 200)) : null,
    error: error ? (error.substring(0, 200) + (error.length > 200 ? '...' : '')) : null
  };
  
  sentMessages.push(logEntry);
  
  // Ограничиваем размер буфера
  if (sentMessages.length > MAX_SENT_MESSAGES) {
    sentMessages.shift();
  }
}

/**
 * Получает последние логи отправленных сообщений
 * @param {number|null} limit - Количество логов для возврата. Если null - возвращает все логи
 */
export function getSentMessages(limit = null) {
  if (limit === null || limit === undefined || limit <= 0) {
    // Возвращаем все логи
    return [...sentMessages];
  }
  // Возвращаем последние N логов
  return sentMessages.slice(-limit);
}

/**
 * Очищает буфер отправленных сообщений
 */
export function clearSentMessages() {
  sentMessages.length = 0;
}

