// Буфер для хранения логов для веб-интерфейса
// Оптимизировано: уменьшено до 1000 записей для экономии памяти
const MAX_LOG_ENTRIES = 1000;
const logs = [];

/**
 * Добавляет лог в буфер
 */
export function addLog(logEntry) {
  logs.push(logEntry);
  
  // Ограничиваем размер буфера (удаляем самые старые логи только если превышен лимит)
  if (logs.length > MAX_LOG_ENTRIES) {
    logs.shift();
  }
}

/**
 * Получает логи
 * @param {number|null} limit - Количество логов для возврата. Если null или не указано - возвращает все логи
 */
export function getLogs(limit = null) {
  if (limit === null || limit === undefined || limit <= 0) {
    // Возвращаем все логи, если лимит не указан или равен 0
    return [...logs];
  }
  // Возвращаем последние N логов
  return logs.slice(-limit);
}

/**
 * Очищает буфер логов
 */
export function clearLogs() {
  logs.length = 0;
}

