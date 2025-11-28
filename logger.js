import winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { addLog } from './log-buffer.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Создаем директорию для логов, если её нет
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.printf(({ level, message, timestamp, stack, ...meta }) => {
    // Добавляем лог в буфер для веб-интерфейса
    addLog({
      timestamp: timestamp || new Date().toISOString(),
      level: level.toUpperCase(),
      message: stack || message,
      data: Object.keys(meta).length > 0 ? meta : null
    });
    
    return `${timestamp} [${level.toUpperCase()}]: ${stack || message}`;
  })
);

// Настройки ротации логов
// Максимальный размер файла перед ротацией (500 КБ)
const MAX_LOG_SIZE = process.env.MAX_LOG_SIZE || '500k';
// Количество дней хранения логов
const MAX_LOG_DAYS = process.env.MAX_LOG_DAYS || '7d';

// Транспорт для combined.log с ротацией по размеру и дате
const combinedFileTransport = new DailyRotateFile({
  filename: path.join(logsDir, 'combined-%DATE%.log'),
  datePattern: 'YYYY-MM-DD',
  maxSize: MAX_LOG_SIZE, // Максимальный размер файла (50 МБ)
  maxFiles: MAX_LOG_DAYS, // Хранить логи за последние 7 дней
  zippedArchive: false, // Не архивировать старые логи (можно включить для экономии места)
  format: logFormat
});

// Транспорт для error.log с ротацией по размеру и дате
const errorFileTransport = new DailyRotateFile({
  filename: path.join(logsDir, 'error-%DATE%.log'),
  datePattern: 'YYYY-MM-DD',
  level: 'error', // Только ошибки
  maxSize: MAX_LOG_SIZE, // Максимальный размер файла (500 КБ)
  maxFiles: MAX_LOG_DAYS, // Хранить логи за последние 7 дней
  zippedArchive: false,
  format: logFormat
});

// Транспорт для backend-sent.log - отдельный лог для сообщений, отправленных на бэкенд
const backendSentFileTransport = new DailyRotateFile({
  filename: path.join(logsDir, 'backend-sent-%DATE%.log'),
  datePattern: 'YYYY-MM-DD',
  maxSize: MAX_LOG_SIZE, // Максимальный размер файла (500 КБ)
  maxFiles: MAX_LOG_DAYS, // Хранить логи за последние 7 дней
  zippedArchive: false,
  format: logFormat
});

// Обработчик событий ротации (опционально, для логирования)
combinedFileTransport.on('rotate', (oldFilename, newFilename) => {
  console.log(`📝 Ротация логов: ${oldFilename} -> ${newFilename}`);
});

errorFileTransport.on('rotate', (oldFilename, newFilename) => {
  console.log(`📝 Ротация error логов: ${oldFilename} -> ${newFilename}`);
});

backendSentFileTransport.on('rotate', (oldFilename, newFilename) => {
  console.log(`📝 Ротация backend-sent логов: ${oldFilename} -> ${newFilename}`);
});

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: logFormat,
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        logFormat
      )
    }),
    errorFileTransport,
    combinedFileTransport
  ]
});

// Отдельный логгер для сообщений, отправленных на бэкенд
// Использует кастомный формат без добавления в буфер веб-интерфейса
const backendSentLogFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.printf(({ level, message, timestamp, stack, ...meta }) => {
    return `${timestamp} [${level.toUpperCase()}]: ${stack || message}`;
  })
);

export const backendSentLogger = winston.createLogger({
  level: 'info',
  format: backendSentLogFormat,
  transports: [
    backendSentFileTransport
  ]
});

