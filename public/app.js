// Флаг автоскролла логов (по умолчанию включен)
let autoScrollEnabled = true;

// Флаг автоскролла отправленных сообщений (по умолчанию включен)
let autoScrollSentEnabled = true;

// Храним последний timestamp лога для инкрементального обновления
let lastLogTimestamp = null;

// Храним количество логов для определения новых
let lastLogsCount = 0;

// Храним хеш всех логов для более точного определения изменений
let lastLogsHash = null;

// Храним последний timestamp отправленного сообщения для инкрементального обновления
let lastSentMessageTimestamp = null;

// Инициализация
document.addEventListener('DOMContentLoaded', () => {
    refreshStatus();
    loadApiConfig();
    loadMonitoringConfig();
    refreshChats();
    refreshLogs();
    refreshStats();
    refreshSentMessages();
    setInterval(refreshStatus, 3000);
    setInterval(refreshLogs, 2000);
    setInterval(refreshStats, 5000); // Обновляем статистику каждые 5 секунд
    setInterval(refreshSentMessages, 2000); // Обновляем отправленные сообщения каждые 2 секунды
    document.getElementById('apiConfigForm').addEventListener('submit', saveApiConfig);
    updateAutoScrollButton();
    updateAutoScrollSentButton();
});

// Обновление статистики
async function refreshStats() {
    try {
        const response = await fetch('/api/stats');
        const stats = await response.json();
        
        document.getElementById('statsReceived').textContent = stats.totalReceived || 0;
        document.getElementById('statsProcessed').textContent = stats.totalProcessed || 0;
        document.getElementById('statsFiltered').textContent = stats.totalFiltered || 0;
        document.getElementById('statsErrors').textContent = stats.errors || 0;
    } catch (error) {
        console.error('Ошибка обновления статистики:', error);
    }
}

// Обновление статуса
async function refreshStatus() {
    try {
        const response = await fetch('/api/status');
        const data = await response.json();
        
        const statusBadge = document.getElementById('connectionStatus');
        const botInfo = document.getElementById('botInfo');
        const authContainer = document.getElementById('authContainer');
        const phoneForm = document.getElementById('phoneForm');
        const codeForm = document.getElementById('codeForm');
        const passwordForm = document.getElementById('passwordForm');
        const authError = document.getElementById('authError');
        
        // Скрываем ошибки при успешном статусе
        if (data.status === 'ready' && data.isReady) {
            statusBadge.innerHTML = '<span class="badge bg-success">Подключен</span>';
            if (data.userInfo) {
                botInfo.textContent = `${data.userInfo.firstName || ''} ${data.userInfo.lastName || ''}${data.userInfo.username ? ` (@${data.userInfo.username})` : ''}`;
            }
            authContainer.style.display = 'none';
            authError.style.display = 'none';
            // Обновляем список чатов при успешной авторизации
            refreshChats();
        } else if (data.status === 'connecting' || data.status === 'disconnected') {
            statusBadge.innerHTML = '<span class="badge bg-warning">Требуется авторизация</span>';
            botInfo.textContent = 'Не авторизован';
            authContainer.style.display = 'block';
            
            // Показываем нужную форму
            if (data.authCodeRequired) {
                phoneForm.style.display = 'none';
                codeForm.style.display = 'block';
                passwordForm.style.display = 'none';
            } else if (data.authPasswordRequired) {
                phoneForm.style.display = 'none';
                codeForm.style.display = 'none';
                passwordForm.style.display = 'block';
            } else {
                phoneForm.style.display = 'block';
                codeForm.style.display = 'none';
                passwordForm.style.display = 'none';
            }
        } else if (data.status === 'error') {
            statusBadge.innerHTML = '<span class="badge bg-danger">Ошибка</span>';
            botInfo.textContent = data.error || 'Ошибка подключения';
            authContainer.style.display = 'block';
            authError.textContent = data.error || 'Ошибка подключения';
            authError.style.display = 'block';
        } else {
            statusBadge.innerHTML = '<span class="badge bg-warning">Отключен</span>';
            botInfo.textContent = 'Не подключен';
            authContainer.style.display = 'block';
        }
    } catch (error) {
        console.error('Ошибка обновления статуса:', error);
    }
}

// Отправка кода авторизации
async function sendAuthCode() {
    const phoneNumber = document.getElementById('phoneNumber').value.trim();
    const authError = document.getElementById('authError');
    
    if (!phoneNumber) {
        authError.textContent = 'Введите номер телефона';
        authError.style.display = 'block';
        return;
    }
    
    try {
        authError.style.display = 'none';
        const response = await fetch('/api/auth/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phoneNumber: phoneNumber })
        });
        
        const data = await response.json();
        
        if (data.success) {
            alert('Код подтверждения отправлен в Telegram!');
            refreshStatus();
        } else {
            authError.textContent = data.error || 'Ошибка отправки кода';
            authError.style.display = 'block';
        }
    } catch (error) {
        console.error('Ошибка отправки кода:', error);
        authError.textContent = 'Ошибка отправки кода: ' + error.message;
        authError.style.display = 'block';
    }
}

// Подтверждение кода авторизации
async function confirmAuthCode() {
    const code = document.getElementById('authCode').value.trim();
    const authError = document.getElementById('authError');
    
    if (!code) {
        authError.textContent = 'Введите код подтверждения';
        authError.style.display = 'block';
        return;
    }
    
    try {
        authError.style.display = 'none';
        const response = await fetch('/api/auth/confirm-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: code })
        });
        
        const data = await response.json();
        
        if (data.success) {
            alert('Авторизация успешна!');
            document.getElementById('authCode').value = '';
            refreshStatus();
            // Обновляем список чатов после авторизации
            setTimeout(refreshChats, 2000);
        } else if (data.requiresPassword) {
            alert('Требуется пароль 2FA');
            refreshStatus();
        } else {
            authError.textContent = data.error || 'Ошибка подтверждения кода';
            authError.style.display = 'block';
        }
    } catch (error) {
        console.error('Ошибка подтверждения кода:', error);
        authError.textContent = 'Ошибка подтверждения кода: ' + error.message;
        authError.style.display = 'block';
    }
}

// Подтверждение пароля 2FA
async function confirmAuthPassword() {
    const password = document.getElementById('authPassword').value;
    const authError = document.getElementById('authError');
    
    if (!password) {
        authError.textContent = 'Введите пароль 2FA';
        authError.style.display = 'block';
        return;
    }
    
    try {
        authError.style.display = 'none';
        const response = await fetch('/api/auth/confirm-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: password })
        });
        
        const data = await response.json();
        
        if (data.success) {
            alert('Авторизация успешна!');
            document.getElementById('authPassword').value = '';
            refreshStatus();
            // Обновляем список чатов после авторизации
            setTimeout(refreshChats, 2000);
        } else {
            authError.textContent = data.error || 'Ошибка подтверждения пароля';
            authError.style.display = 'block';
        }
    } catch (error) {
        console.error('Ошибка подтверждения пароля:', error);
        authError.textContent = 'Ошибка подтверждения пароля: ' + error.message;
        authError.style.display = 'block';
    }
}

// Загрузка конфигурации API
async function loadApiConfig() {
    try {
        const response = await fetch('/api/config');
        const config = await response.json();
        
        document.getElementById('apiUrl').value = config.api.url || '';
        document.getElementById('apiEndpoint').value = config.api.endpoint || '';
        document.getElementById('apiKey').value = config.api.apiKey || '';
    } catch (error) {
        console.error('Ошибка загрузки конфигурации:', error);
    }
}

// Сохранение конфигурации API
async function saveApiConfig(e) {
    e.preventDefault();
    try {
        const response = await fetch('/api/config/api', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                url: document.getElementById('apiUrl').value,
                endpoint: document.getElementById('apiEndpoint').value,
                apiKey: document.getElementById('apiKey').value
            })
        });
        
        if (response.ok) {
            alert('Конфигурация сохранена!');
        } else {
            alert('Ошибка сохранения конфигурации');
        }
    } catch (error) {
        console.error('Ошибка сохранения:', error);
        alert('Ошибка сохранения конфигурации');
    }
}

// Загрузка конфигурации мониторинга
async function loadMonitoringConfig() {
    try {
        const response = await fetch('/api/config');
        const config = await response.json();
        
        document.getElementById('monitorAllGroups').checked = config.monitorAllGroups || false;
        document.getElementById('monitorAllPersonal').checked = config.monitorAllPersonal || false;
        document.getElementById('groupsInput').value = config.groups.join(',');
        document.getElementById('personalChatsInput').value = config.personalChats.join(',');
        
        // Обновляем чекбоксы в списках
        updateChatsCheckboxes();
    } catch (error) {
        console.error('Ошибка загрузки конфигурации:', error);
    }
}

// Обновление списка чатов
async function refreshChats(forceRefresh = false) {
    try {
        const url = forceRefresh ? '/api/chats?refresh=true' : '/api/chats';
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        // Отображаем группы
        const groupsContainer = document.getElementById('groupsListContainer');
        if (data.groups && data.groups.length > 0) {
            groupsContainer.innerHTML = `
                <div class="chat-list" style="max-height: 300px; overflow-y: auto;">
                    ${data.groups.map(group => {
                        const displayName = group.fullName || group.name || 'Unknown';
                        const usernamePart = group.username ? ` <span class="text-muted">@${escapeHtml(group.username)}</span>` : '';
                        return `
                        <div class="chat-list-item" onclick="toggleGroup('${group.id}')">
                            <input type="checkbox" id="group_${group.id}" value="${group.id}" onchange="updateGroupsFromCheckboxes()">
                            <label for="group_${group.id}" class="w-100" style="cursor: pointer;">
                                <div class="chat-name">
                                    <strong>${escapeHtml(displayName)}</strong>${usernamePart}
                                </div>
                                <div class="chat-id">
                                    <small>ID: <code>${group.id}</code></small>
                                    ${group.isChannel ? '<span class="badge bg-info ms-2">Канал</span>' : '<span class="badge bg-secondary ms-2">Группа</span>'}
                                </div>
                            </label>
                        </div>
                    `;
                    }).join('')}
                </div>
            `;
        } else {
            groupsContainer.innerHTML = '<div class="text-center text-muted py-3">Группы не найдены. Убедитесь, что вы авторизованы в Telegram.</div>';
        }
        
        // Отображаем личные чаты
        const personalContainer = document.getElementById('personalChatsListContainer');
        if (data.personalChats && data.personalChats.length > 0) {
            personalContainer.innerHTML = `
                <div class="chat-list" style="max-height: 300px; overflow-y: auto;">
                    ${data.personalChats.map(chat => {
                        const displayName = chat.fullName || chat.name || 'Unknown';
                        const usernamePart = chat.username ? ` <span class="text-muted">@${escapeHtml(chat.username)}</span>` : '';
                        return `
                        <div class="chat-list-item" onclick="togglePersonalChat('${chat.id}')">
                            <input type="checkbox" id="chat_${chat.id}" value="${chat.id}" onchange="updatePersonalChatsFromCheckboxes()">
                            <label for="chat_${chat.id}" class="w-100" style="cursor: pointer;">
                                <div class="chat-name">
                                    <strong>${escapeHtml(displayName)}</strong>${usernamePart}
                                </div>
                                <div class="chat-id">
                                    <small>ID: <code>${chat.id}</code></small>
                                </div>
                            </label>
                        </div>
                    `;
                    }).join('')}
                </div>
            `;
        } else {
            personalContainer.innerHTML = '<div class="text-center text-muted py-3">Личные чаты не найдены.</div>';
        }
        
        // Обновляем чекбоксы согласно текущей конфигурации
        updateChatsCheckboxes();
    } catch (error) {
        console.error('Ошибка обновления списка чатов:', error);
        document.getElementById('groupsListContainer').innerHTML = '<div class="text-danger">Ошибка загрузки списка групп. Убедитесь, что вы авторизованы.</div>';
        document.getElementById('personalChatsListContainer').innerHTML = '<div class="text-danger">Ошибка загрузки списка чатов.</div>';
    }
}

// Обновление чекбоксов согласно конфигурации
function updateChatsCheckboxes() {
    const config = {
        groups: document.getElementById('groupsInput').value.split(',').map(g => g.trim()).filter(g => g),
        personalChats: document.getElementById('personalChatsInput').value.split(',').map(c => c.trim()).filter(c => c)
    };
    
    // Обновляем чекбоксы групп
    config.groups.forEach(groupId => {
        const checkbox = document.getElementById(`group_${groupId}`);
        if (checkbox) {
            checkbox.checked = true;
            checkbox.closest('.chat-list-item').classList.add('selected');
        }
    });
    
    // Обновляем чекбоксы личных чатов
    config.personalChats.forEach(chatId => {
        const checkbox = document.getElementById(`chat_${chatId}`);
        if (checkbox) {
            checkbox.checked = true;
            checkbox.closest('.chat-list-item').classList.add('selected');
        }
    });
}

// Переключение группы
function toggleGroup(groupId) {
    const checkbox = document.getElementById(`group_${groupId}`);
    if (checkbox) {
        checkbox.checked = !checkbox.checked;
        updateGroupsFromCheckboxes();
    }
}

// Переключение личного чата
function togglePersonalChat(chatId) {
    const checkbox = document.getElementById(`chat_${chatId}`);
    if (checkbox) {
        checkbox.checked = !checkbox.checked;
        updatePersonalChatsFromCheckboxes();
    }
}

// Обновление списка групп из чекбоксов
function updateGroupsFromCheckboxes() {
    const checkboxes = document.querySelectorAll('#groupsListContainer input[type="checkbox"]:checked');
    const groups = Array.from(checkboxes).map(cb => cb.value);
    document.getElementById('groupsInput').value = groups.join(',');
    
    // Обновляем визуальное выделение
    document.querySelectorAll('#groupsListContainer .chat-list-item').forEach(item => {
        const checkbox = item.querySelector('input[type="checkbox"]');
        if (checkbox && checkbox.checked) {
            item.classList.add('selected');
        } else {
            item.classList.remove('selected');
        }
    });
}

// Обновление списка личных чатов из чекбоксов
function updatePersonalChatsFromCheckboxes() {
    const checkboxes = document.querySelectorAll('#personalChatsListContainer input[type="checkbox"]:checked');
    const chats = Array.from(checkboxes).map(cb => cb.value);
    document.getElementById('personalChatsInput').value = chats.join(',');
    
    // Обновляем визуальное выделение
    document.querySelectorAll('#personalChatsListContainer .chat-list-item').forEach(item => {
        const checkbox = item.querySelector('input[type="checkbox"]');
        if (checkbox && checkbox.checked) {
            item.classList.add('selected');
        } else {
            item.classList.remove('selected');
        }
    });
}

// Переключение "мониторить все группы"
function toggleMonitorAllGroups() {
    const monitorAll = document.getElementById('monitorAllGroups').checked;
    if (monitorAll) {
        document.querySelectorAll('#groupsListContainer input[type="checkbox"]').forEach(cb => {
            cb.checked = true;
        });
        updateGroupsFromCheckboxes();
    }
}

// Переключение "мониторить все личные чаты"
function toggleMonitorAllPersonal() {
    const monitorAll = document.getElementById('monitorAllPersonal').checked;
    if (monitorAll) {
        document.querySelectorAll('#personalChatsListContainer input[type="checkbox"]').forEach(cb => {
            cb.checked = true;
        });
        updatePersonalChatsFromCheckboxes();
    }
}

// Сохранение конфигурации групп
async function saveGroupsConfig() {
    try {
        const groups = document.getElementById('groupsInput').value
            .split(',')
            .map(g => g.trim())
            .filter(g => g);
        
        const response = await fetch('/api/config/groups', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                groups: groups,
                monitorAll: document.getElementById('monitorAllGroups').checked
            })
        });
        
        if (response.ok) {
            alert('Конфигурация групп сохранена!');
        }
    } catch (error) {
        console.error('Ошибка сохранения:', error);
        alert('Ошибка сохранения конфигурации');
    }
}

// Сохранение конфигурации личных чатов
async function savePersonalConfig() {
    try {
        const chats = document.getElementById('personalChatsInput').value
            .split(',')
            .map(c => c.trim())
            .filter(c => c);
        
        const response = await fetch('/api/config/personal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chats: chats,
                monitorAll: document.getElementById('monitorAllPersonal').checked
            })
        });
        
        if (response.ok) {
            alert('Конфигурация личных чатов сохранена!');
        }
    } catch (error) {
        console.error('Ошибка сохранения:', error);
        alert('Ошибка сохранения конфигурации');
    }
}

// Обновление логов
async function refreshLogs() {
    try {
        // Получаем все логи без ограничения (limit=0 означает все логи)
        const response = await fetch('/api/logs?limit=0');
        const data = await response.json();
        
        // Отладочная информация в консоль браузера
        console.log(`📋 Получено логов с сервера: ${data.logs.length} записей`);
        
        const container = document.getElementById('logsContainer');
        
        // Проверяем, находится ли пользователь внизу контейнера (с небольшим допуском в 50px)
        const wasAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
        
        // Проверяем, изменились ли логи
        // Сравниваем количество логов и первый timestamp (новые логи добавляются в начало)
        const currentLogsCount = data.logs.length;
        const currentFirstTimestamp = data.logs.length > 0 ? data.logs[0].timestamp : null;
        
        // Создаем простой хеш для проверки изменений (используем первые и последние несколько логов)
        const logsHash = data.logs.length > 0 
            ? `${data.logs.length}-${data.logs[0].timestamp}-${data.logs[data.logs.length - 1].timestamp}`
            : 'empty';
        
        // Логи изменились если:
        // 1. Это первая загрузка (lastLogTimestamp === null)
        // 2. Количество логов изменилось
        // 3. Первый timestamp изменился (добавились новые логи в начало)
        // 4. Хеш логов изменился (более надежная проверка)
        const logsChanged = lastLogTimestamp === null || 
            currentLogsCount !== lastLogsCount ||
            (currentFirstTimestamp !== null && currentFirstTimestamp !== lastLogTimestamp) ||
            logsHash !== lastLogsHash;
        
        // ВСЕГДА обновляем логи при каждом запросе
        // Это гарантирует, что все логи будут отображаться
        // Особенно важно при первой загрузке (lastLogTimestamp === null)
        const isFirstLoad = lastLogTimestamp === null;
        
        if (logsChanged || isFirstLoad) {
            // Сохраняем текущую позицию скролла
            const scrollTop = container.scrollTop;
            const scrollHeight = container.scrollHeight;
            const clientHeight = container.clientHeight;
            
            // Определяем количество новых логов (добавившихся в начало списка)
            const newLogsCount = lastLogsCount > 0 ? Math.max(0, currentLogsCount - lastLogsCount) : 0;
            
            // Создаем новый контент из ВСЕХ полученных логов
            const newContent = data.logs.map(log => {
                const levelClass = `log-level-${log.level.toLowerCase()}`;
                return `<div class="log-entry">
                    <span class="log-timestamp">${log.timestamp}</span>
                    <span class="${levelClass}">[${log.level}]</span>
                    <span class="log-message">${escapeHtml(log.message)}</span>
                </div>`;
            }).join('');
            
            // Временно отключаем перерисовку для более плавного обновления
            container.style.visibility = 'hidden';
            
            // Обновляем содержимое одним действием - ВСЕ логи
            container.innerHTML = newContent;
            
            // Восстанавливаем видимость
            container.style.visibility = 'visible';
            
            // При первой загрузке прокручиваем вниз
            if (isFirstLoad) {
                container.scrollTop = container.scrollHeight;
            }
            
            // Вычисляем новую позицию скролла
            if (!wasAtBottom && scrollHeight > 0 && newLogsCount > 0) {
                const newScrollHeight = container.scrollHeight;
                if (newScrollHeight > 0) {
                    // Вычисляем высоту новых логов
                    // Для этого берем первые newLogsCount элементов и суммируем их высоту
                    const entries = container.querySelectorAll('.log-entry');
                    let newLogsHeight = 0;
                    
                    if (entries.length >= newLogsCount) {
                        for (let i = 0; i < newLogsCount; i++) {
                            newLogsHeight += entries[i].offsetHeight;
                        }
                    } else {
                        // Если не удалось точно определить, используем среднюю высоту элемента
                        if (entries.length > 0) {
                            const avgEntryHeight = newScrollHeight / entries.length;
                            newLogsHeight = avgEntryHeight * newLogsCount;
                        }
                    }
                    
                    // Смещаем scrollTop вверх на высоту новых логов
                    // Это сохранит видимую область на том же месте относительно контента
                    const newScrollTop = scrollTop + newLogsHeight;
                    
                    // Ограничиваем scrollTop допустимыми значениями
                    const maxScrollTop = Math.max(0, newScrollHeight - clientHeight);
                    container.scrollTop = Math.min(newScrollTop, maxScrollTop);
                }
            } else if (!wasAtBottom && scrollHeight > 0) {
                // Если новых логов нет, но контент изменился (например, обновились существующие)
                // Восстанавливаем позицию пропорционально
                const newScrollHeight = container.scrollHeight;
                if (newScrollHeight > 0) {
                    const ratio = scrollTop / scrollHeight;
                    const newScrollTop = newScrollHeight * ratio;
                    container.scrollTop = Math.max(0, Math.min(newScrollTop, newScrollHeight - clientHeight));
                }
            }
            
            // Сохраняем timestamp первого лога, количество логов и хеш для следующей проверки
            if (data.logs.length > 0) {
                lastLogTimestamp = data.logs[0].timestamp;
            }
            lastLogsCount = currentLogsCount;
            lastLogsHash = logsHash;
        }
        
        // Прокручиваем вниз только если:
        // 1. Автоскролл включен
        // 2. Пользователь был внизу до обновления
        // 3. Логи изменились
        if (autoScrollEnabled && wasAtBottom && logsChanged) {
            // Используем requestAnimationFrame для плавной прокрутки
            requestAnimationFrame(() => {
                container.scrollTop = container.scrollHeight;
            });
        }
    } catch (error) {
        console.error('Ошибка обновления логов:', error);
    }
}

// Переключение автоскролла
function toggleAutoScroll() {
    autoScrollEnabled = !autoScrollEnabled;
    updateAutoScrollButton();
    
    // Если включили автоскролл и пользователь внизу - прокручиваем
    if (autoScrollEnabled) {
        const container = document.getElementById('logsContainer');
        const wasAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
        if (wasAtBottom) {
            container.scrollTop = container.scrollHeight;
        }
    }
}

// Обновление кнопки автоскролла
function updateAutoScrollButton() {
    const btn = document.getElementById('autoScrollBtn');
    const text = document.getElementById('autoScrollText');
    if (btn && text) {
        if (autoScrollEnabled) {
            btn.classList.remove('btn-outline-secondary');
            btn.classList.add('btn-outline-primary');
            text.textContent = 'Автоскролл: ВКЛ';
        } else {
            btn.classList.remove('btn-outline-primary');
            btn.classList.add('btn-outline-secondary');
            text.textContent = 'Автоскролл: ВЫКЛ';
        }
    }
}

// Очистка логов
async function clearLogs() {
    try {
        await fetch('/api/logs/clear', { method: 'POST' });
        lastLogTimestamp = null; // Сбрасываем timestamp при очистке
        lastLogsCount = 0; // Сбрасываем счетчик логов
        lastLogsHash = null; // Сбрасываем хеш логов
        refreshLogs();
    } catch (error) {
        console.error('Ошибка очистки логов:', error);
    }
}

// Обновление отправленных сообщений
async function refreshSentMessages() {
    try {
        const response = await fetch('/api/sent-messages?limit=0');
        const data = await response.json();
        
        const container = document.getElementById('sentMessagesContainer');
        
        // Проверяем, находится ли пользователь внизу контейнера
        const wasAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
        
        // Проверяем, изменились ли сообщения
        const currentMessagesCount = data.messages.length;
        const currentFirstTimestamp = data.messages.length > 0 ? data.messages[0].timestamp : null;
        
        const messagesChanged = lastSentMessageTimestamp === null || 
            currentMessagesCount !== (lastSentMessageTimestamp ? currentMessagesCount : 0) ||
            (currentFirstTimestamp !== null && currentFirstTimestamp !== lastSentMessageTimestamp);
        
        const isFirstLoad = lastSentMessageTimestamp === null;
        
        if (messagesChanged || isFirstLoad) {
            // Сохраняем текущую позицию скролла
            const scrollTop = container.scrollTop;
            const scrollHeight = container.scrollHeight;
            const clientHeight = container.clientHeight;
            
            // Создаем новый контент из всех отправленных сообщений
            // Оптимизировано: отображаем только метаданные, не полный JSON
            const newContent = data.messages.map(msg => {
                const successClass = msg.success ? 'text-success' : 'text-danger';
                const successIcon = msg.success ? '✅' : '❌';
                
                return `<div class="log-entry">
                    <div class="mb-2">
                        <span class="log-timestamp">${msg.timestamp}</span>
                        <span class="${successClass}">${successIcon} ${msg.success ? 'Успешно' : 'Ошибка'}</span>
                        <span class="text-info">→ ${msg.url}</span>
                    </div>
                    <div class="mb-2">
                        <strong>Метаданные:</strong>
                        <ul class="list-unstyled ms-3">
                            <li><strong>Message ID:</strong> ${escapeHtml(msg.messageId || 'N/A')}</li>
                            <li><strong>Chat:</strong> ${escapeHtml(msg.chatName || 'N/A')} (${escapeHtml(msg.chatId || 'N/A')})</li>
                            ${msg.contentPreview ? `<li><strong>Содержимое:</strong> ${escapeHtml(msg.contentPreview)}</li>` : ''}
                            ${msg.hasParsedData ? `<li><strong>Parsed Data:</strong> ${msg.parsedDataProductsCount} товаров</li>` : ''}
                        </ul>
                    </div>
                    ${msg.response ? `<div class="mb-2"><strong>Ответ сервера:</strong><pre class="bg-dark p-2 rounded" style="max-height: 200px; overflow-y: auto; font-size: 0.75rem;">${escapeHtml(msg.response)}</pre></div>` : ''}
                    ${msg.error ? `<div class="mb-2 text-danger"><strong>Ошибка:</strong> ${escapeHtml(msg.error)}</div>` : ''}
                </div>`;
            }).join('');
            
            // Временно отключаем перерисовку
            container.style.visibility = 'hidden';
            
            // Обновляем содержимое
            container.innerHTML = newContent;
            
            // Восстанавливаем видимость
            container.style.visibility = 'visible';
            
            // При первой загрузке прокручиваем вниз
            if (isFirstLoad) {
                container.scrollTop = container.scrollHeight;
            } else if (autoScrollSentEnabled && wasAtBottom) {
                container.scrollTop = container.scrollHeight;
            } else if (!wasAtBottom && scrollHeight > 0) {
                // Восстанавливаем позицию пропорционально
                const newScrollHeight = container.scrollHeight;
                if (newScrollHeight > 0) {
                    const ratio = scrollTop / scrollHeight;
                    const newScrollTop = newScrollHeight * ratio;
                    container.scrollTop = Math.max(0, Math.min(newScrollTop, newScrollHeight - clientHeight));
                }
            }
            
            // Сохраняем timestamp первого сообщения
            if (data.messages.length > 0) {
                lastSentMessageTimestamp = data.messages[0].timestamp;
            }
        }
    } catch (error) {
        console.error('Ошибка обновления отправленных сообщений:', error);
    }
}

// Очистка отправленных сообщений
async function clearSentMessages() {
    try {
        await fetch('/api/sent-messages/clear', { method: 'POST' });
        lastSentMessageTimestamp = null;
        refreshSentMessages();
    } catch (error) {
        console.error('Ошибка очистки отправленных сообщений:', error);
    }
}

// Переключение автоскролла отправленных сообщений
function toggleAutoScrollSent() {
    autoScrollSentEnabled = !autoScrollSentEnabled;
    updateAutoScrollSentButton();
    
    if (autoScrollSentEnabled) {
        const container = document.getElementById('sentMessagesContainer');
        const wasAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
        if (wasAtBottom) {
            container.scrollTop = container.scrollHeight;
        }
    }
}

// Обновление кнопки автоскролла отправленных сообщений
function updateAutoScrollSentButton() {
    const btn = document.getElementById('autoScrollSentBtn');
    const text = document.getElementById('autoScrollSentText');
    if (btn && text) {
        if (autoScrollSentEnabled) {
            btn.classList.remove('btn-outline-secondary');
            btn.classList.add('btn-outline-primary');
            text.textContent = 'Автоскролл: ВКЛ';
        } else {
            btn.classList.remove('btn-outline-primary');
            btn.classList.add('btn-outline-secondary');
            text.textContent = 'Автоскролл: ВЫКЛ';
        }
    }
}

// Экранирование HTML
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Отправка тестового сообщения
async function sendTestMessage(event) {
    event.preventDefault();
    
    const content = document.getElementById('testMessageContent').value.trim();
    const chatName = document.getElementById('testChatName').value.trim() || 'Test Group';
    const senderName = document.getElementById('testSenderName').value.trim() || 'Test User';
    const chatId = document.getElementById('testChatId').value.trim() || '-1000000000000';
    
    if (!content) {
        alert('Пожалуйста, введите текст сообщения');
        return;
    }
    
    const btn = document.getElementById('testMessageBtn');
    const resultDiv = document.getElementById('testMessageResult');
    
    // Блокируем кнопку и показываем загрузку
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Обработка...';
    resultDiv.style.display = 'none';
    
    try {
        const response = await fetch('/api/test-message', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                content: content,
                chatName: chatName,
                senderName: senderName,
                chatId: chatId
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            resultDiv.className = 'mt-3 alert alert-success';
            resultDiv.innerHTML = `
                <h6><i class="bi bi-check-circle"></i> Сообщение успешно обработано</h6>
                <p><strong>Результат:</strong> ${data.message || 'Обработано'}</p>
                ${data.result ? `
                    <p><strong>Отправлено в бэкенд:</strong> ${data.result.sentToBackend ? 'Да' : 'Нет'}</p>
                    ${data.result.parsedData ? `
                        <p><strong>Оборудование для майнинга:</strong> ${data.result.parsedData.isMiningEquipment !== false ? 'Да' : 'Нет'}</p>
                        ${data.result.parsedData.products && data.result.parsedData.products.length > 0 ? `
                            <p><strong>Найдено товаров:</strong> ${data.result.parsedData.products.length}</p>
                        ` : ''}
                        ${data.result.parsedData.explanation ? `
                            <details class="mt-2">
                                <summary><strong>Объяснение от Ollama:</strong></summary>
                                <pre class="mt-2 p-2 bg-light border rounded" style="max-height: 300px; overflow-y: auto; white-space: pre-wrap; word-wrap: break-word;">${escapeHtml(data.result.parsedData.explanation)}</pre>
                            </details>
                        ` : ''}
                    ` : '<p><strong>ParsedData:</strong> null (ошибка парсинга)</p>'}
                    ${data.result.results ? `
                        <details class="mt-2">
                            <summary><strong>Результаты отправки в бэкенд:</strong></summary>
                            <pre class="mt-2 p-2 bg-light border rounded" style="max-height: 200px; overflow-y: auto;">${escapeHtml(JSON.stringify(data.result.results, null, 2))}</pre>
                        </details>
                    ` : ''}
            `;
        } else {
            resultDiv.className = 'mt-3 alert alert-danger';
            resultDiv.innerHTML = `
                <h6><i class="bi bi-x-circle"></i> Ошибка обработки сообщения</h6>
                <p><strong>Ошибка:</strong> ${escapeHtml(data.error || 'Неизвестная ошибка')}</p>
            `;
        }
        
        resultDiv.style.display = 'block';
        
        // Обновляем логи и статистику после обработки
        setTimeout(() => {
            refreshLogs();
            refreshStats();
            refreshSentMessages();
        }, 1000);
        
    } catch (error) {
        console.error('Ошибка отправки тестового сообщения:', error);
        resultDiv.className = 'mt-3 alert alert-danger';
        resultDiv.innerHTML = `
            <h6><i class="bi bi-x-circle"></i> Ошибка отправки тестового сообщения</h6>
            <p><strong>Ошибка:</strong> ${escapeHtml(error.message || 'Неизвестная ошибка')}</p>
        `;
        resultDiv.style.display = 'block';
    } finally {
        // Восстанавливаем кнопку
        btn.disabled = false;
        btn.innerHTML = '<i class="bi bi-send"></i> Отправить на обработку';
    }
}

