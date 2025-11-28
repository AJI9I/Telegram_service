// Менеджер статистики обработки сообщений
let stats = {
  totalReceived: 0,      // Всего получено сообщений
  totalProcessed: 0,     // Всего обработано (отправлено в API)
  totalFiltered: 0,     // Всего отфильтровано (не подошло под критерии)
  errors: 0,            // Количество ошибок
  lastResetTime: Date.now(), // Время последнего сброса статистики
  periodStartTime: Date.now() // Время начала текущего периода (для статистики за период)
};

/**
 * Сброс статистики за период (для вывода каждые 5 секунд)
 */
export function resetPeriodStats() {
  stats.periodStartTime = Date.now();
  stats.totalReceived = 0;
  stats.totalProcessed = 0;
  stats.totalFiltered = 0;
  stats.errors = 0;
}

/**
 * Увеличить счетчик полученных сообщений
 */
export function incrementReceived() {
  stats.totalReceived++;
}

/**
 * Увеличить счетчик обработанных сообщений
 */
export function incrementProcessed() {
  stats.totalProcessed++;
}

/**
 * Увеличить счетчик отфильтрованных сообщений
 */
export function incrementFiltered() {
  stats.totalFiltered++;
}

/**
 * Увеличить счетчик ошибок
 */
export function incrementErrors() {
  stats.errors++;
}

/**
 * Получить текущую статистику
 */
export function getStats() {
  return {
    ...stats,
    periodDuration: Date.now() - stats.periodStartTime // Длительность периода в мс
  };
}

/**
 * Получить статистику за период (для вывода)
 */
export function getPeriodStats() {
  const periodStats = {
    received: stats.totalReceived,
    processed: stats.totalProcessed,
    filtered: stats.totalFiltered,
    errors: stats.errors,
    duration: Date.now() - stats.periodStartTime
  };
  
  // Сбрасываем счетчики периода
  resetPeriodStats();
  
  return periodStats;
}

