import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_FILE = path.join(__dirname, 'monitoring-config.json');

// Конфигурация по умолчанию
let monitoringConfig = {
  api: {
    url: config.apiUrl || 'http://localhost:8050',
    endpoint: config.apiEndpoint || '/api/webhook/telegram',
    apiKey: config.apiKey || null
  },
  groups: config.monitoredGroups || [],
  personalChats: config.monitoredPersonalChats || [],
  monitorAllGroups: false,
  monitorAllPersonal: false
};

/**
 * Загружает конфигурацию из файла
 */
export function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const data = fs.readFileSync(CONFIG_FILE, 'utf8');
      monitoringConfig = { ...monitoringConfig, ...JSON.parse(data) };
    } else {
      // Создаем файл с настройками по умолчанию
      saveConfig();
    }
  } catch (error) {
    console.error('Ошибка загрузки конфигурации:', error);
  }
  return monitoringConfig;
}

/**
 * Сохраняет конфигурацию в файл
 */
export function saveConfig() {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(monitoringConfig, null, 2));
    return true;
  } catch (error) {
    console.error('Ошибка сохранения конфигурации:', error);
    return false;
  }
}

/**
 * Получает текущую конфигурацию
 */
export function getMonitoringConfig() {
  return monitoringConfig;
}

/**
 * Обновляет конфигурацию
 */
export function updateConfig(newConfig) {
  monitoringConfig = {
    ...monitoringConfig,
    ...newConfig
  };
  return saveConfig();
}

/**
 * Обновляет API конфигурацию
 */
export function updateApiConfig(url, endpoint, apiKey) {
  monitoringConfig.api = {
    url: url || monitoringConfig.api.url,
    endpoint: endpoint || monitoringConfig.api.endpoint,
    apiKey: apiKey !== undefined ? apiKey : monitoringConfig.api.apiKey
  };
  return saveConfig();
}

/**
 * Обновляет список групп для мониторинга
 */
export function updateMonitoredGroups(groups, monitorAll = false) {
  monitoringConfig.groups = groups || [];
  monitoringConfig.monitorAllGroups = monitorAll;
  return saveConfig();
}

/**
 * Обновляет список личных чатов для мониторинга
 */
export function updateMonitoredPersonalChats(chats, monitorAll = false) {
  monitoringConfig.personalChats = chats || [];
  monitoringConfig.monitorAllPersonal = monitorAll;
  return saveConfig();
}

// Загружаем конфигурацию при импорте
loadConfig();

