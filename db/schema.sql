-- Создание базы данных telegram_service
-- Выполнить от имени суперпользователя PostgreSQL:
-- CREATE DATABASE telegram_service;

-- Подключиться к базе telegram_service и выполнить:

-- Таблица для хранения информации о группах и чатах
CREATE TABLE IF NOT EXISTS telegram_groups (
    id BIGSERIAL PRIMARY KEY,
    chat_id VARCHAR(255) UNIQUE NOT NULL,
    chat_name VARCHAR(500),
    chat_type VARCHAR(50) NOT NULL, -- 'group', 'channel', 'personal'
    username VARCHAR(255),
    is_channel BOOLEAN DEFAULT FALSE,
    is_group BOOLEAN DEFAULT FALSE,
    first_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_message_at TIMESTAMP,
    message_count INTEGER DEFAULT 0,
    is_monitored BOOLEAN DEFAULT FALSE,
    full_info_loaded BOOLEAN DEFAULT FALSE, -- Флаг, что полная информация загружена
    full_info_json JSONB, -- Полная информация о группе (загружается только на странице выбора)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Индекс для быстрого поиска по chat_id
CREATE INDEX IF NOT EXISTS idx_telegram_groups_chat_id ON telegram_groups(chat_id);

-- Индекс для поиска по типу чата
CREATE INDEX IF NOT EXISTS idx_telegram_groups_chat_type ON telegram_groups(chat_type);

-- Индекс для поиска мониторируемых групп
CREATE INDEX IF NOT EXISTS idx_telegram_groups_is_monitored ON telegram_groups(is_monitored);

-- Функция для автоматического обновления updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Триггер для автоматического обновления updated_at
DROP TRIGGER IF EXISTS update_telegram_groups_updated_at ON telegram_groups;
CREATE TRIGGER update_telegram_groups_updated_at
    BEFORE UPDATE ON telegram_groups
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

