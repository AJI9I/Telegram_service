// Глобальные переменные
let allGroups = [];
let selectedGroupIds = new Set();
let currentFilteredGroups = [];

// Инициализация при загрузке страницы
document.addEventListener('DOMContentLoaded', () => {
    loadSelectedGroups();
    refreshGroups();
    
    // Обработчики событий для поиска и фильтров
    document.getElementById('searchInput').addEventListener('input', applyFilters);
    document.getElementById('typeFilter').addEventListener('change', applyFilters);
    document.getElementById('sortBy').addEventListener('change', applyFilters);
});

/**
 * Загружает список групп с сервера
 * @param {boolean} forceRefresh - принудительно обновить кэш
 */
async function refreshGroups(forceRefresh = false) {
    const loadingIndicator = document.getElementById('loadingIndicator');
    const errorMessage = document.getElementById('errorMessage');
    const groupsTableContainer = document.getElementById('groupsTableContainer');
    
    loadingIndicator.style.display = 'block';
    errorMessage.style.display = 'none';
    groupsTableContainer.style.display = 'none';
    
    try {
        // Добавляем параметр refresh для принудительного обновления
        const url = forceRefresh ? '/api/chats?refresh=true' : '/api/chats';
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        });
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const data = await response.json();
        
        if (data.groups && Array.isArray(data.groups)) {
            allGroups = data.groups;
            updateStats();
            applyFilters();
            loadingIndicator.style.display = 'none';
            groupsTableContainer.style.display = 'block';
            
            if (forceRefresh) {
                console.log('✅ Список групп обновлен с сервера');
            } else {
                console.log('✅ Список групп загружен (возможно из кэша)');
            }
        } else {
            throw new Error('Неверный формат данных от сервера');
        }
    } catch (error) {
        console.error('Ошибка загрузки групп:', error);
        loadingIndicator.style.display = 'none';
        errorMessage.textContent = `Ошибка загрузки групп: ${error.message}. Попробуйте обновить страницу.`;
        errorMessage.style.display = 'block';
        
        // Показываем кнопку повтора
        if (!errorMessage.querySelector('.retry-button')) {
            const retryButton = document.createElement('button');
            retryButton.className = 'btn btn-primary mt-2 retry-button';
            retryButton.textContent = 'Повторить попытку';
            retryButton.onclick = () => refreshGroups(true);
            errorMessage.appendChild(retryButton);
        }
    }
}

/**
 * Загружает выбранные группы из конфигурации
 */
async function loadSelectedGroups() {
    try {
        const response = await fetch('/api/config');
        const config = await response.json();
        
        if (config.groups && Array.isArray(config.groups)) {
            selectedGroupIds = new Set(config.groups.map(id => String(id)));
        }
    } catch (error) {
        console.error('Ошибка загрузки выбранных групп:', error);
    }
}

/**
 * Применяет фильтры и поиск
 */
function applyFilters() {
    const searchText = document.getElementById('searchInput').value.toLowerCase().trim();
    const typeFilter = document.getElementById('typeFilter').value;
    const sortBy = document.getElementById('sortBy').value;
    
    // Фильтруем группы
    // ВАЖНО: Выбранные группы всегда показываются, независимо от фильтров
    let filtered = allGroups.filter(group => {
        const isSelected = selectedGroupIds.has(String(group.id));
        
        // Выбранные группы всегда проходят фильтр
        if (isSelected) {
            return true;
        }
        
        // Проверка типа (только для невыбранных)
        if (typeFilter === 'group' && group.isChannel) {
            return false;
        }
        if (typeFilter === 'channel' && !group.isChannel) {
            return false;
        }
        
        // Проверка поиска (только для невыбранных групп)
        if (searchText) {
            const nameMatch = (group.name || '').toLowerCase().includes(searchText);
            const fullNameMatch = (group.fullName || '').toLowerCase().includes(searchText);
            const idMatch = String(group.id).includes(searchText);
            const usernameMatch = (group.username || '').toLowerCase().includes(searchText);
            
            if (!nameMatch && !fullNameMatch && !idMatch && !usernameMatch) {
                return false;
            }
        }
        
        return true;
    });
    
    // Сортируем: сначала выбранные, потом остальные
    filtered.sort((a, b) => {
        const aSelected = selectedGroupIds.has(String(a.id));
        const bSelected = selectedGroupIds.has(String(b.id));
        
        // Выбранные всегда сверху
        if (aSelected && !bSelected) return -1;
        if (!aSelected && bSelected) return 1;
        
        // Если оба выбраны или оба не выбраны, применяем сортировку
        if (sortBy === 'name') {
            return (a.name || '').localeCompare(b.name || '');
        } else if (sortBy === 'id') {
            return String(a.id).localeCompare(String(b.id));
        } else {
            // Сначала выбранные уже обработано выше
            return (a.name || '').localeCompare(b.name || '');
        }
    });
    
    currentFilteredGroups = filtered;
    renderGroups();
}

/**
 * Отображает группы в таблице
 */
function renderGroups() {
    const tbody = document.getElementById('groupsTableBody');
    
    if (currentFilteredGroups.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center text-muted py-5">
                    <i class="bi bi-inbox"></i> Группы не найдены
                </td>
            </tr>
        `;
        return;
    }
    
    tbody.innerHTML = currentFilteredGroups.map(group => {
        const isSelected = selectedGroupIds.has(String(group.id));
        const rowClass = isSelected ? 'selected-group' : '';
        const checkboxId = `group_${group.id}`;
        
        return `
            <tr class="${rowClass}" onclick="toggleGroup('${group.id}')">
                <td onclick="event.stopPropagation()">
                    <input type="checkbox" 
                           id="${checkboxId}" 
                           ${isSelected ? 'checked' : ''} 
                           onchange="toggleGroup('${group.id}')"
                           onclick="event.stopPropagation()">
                </td>
                <td>
                    <strong>${escapeHtml(group.name || 'Unknown')}</strong>
                </td>
                <td>
                    <code>${group.id}</code>
                </td>
                <td>
                    ${group.username ? `<span class="text-muted">@${escapeHtml(group.username)}</span>` : '<span class="text-muted">—</span>'}
                </td>
                <td>
                    ${group.isChannel 
                        ? '<span class="badge badge-channel">Канал</span>' 
                        : '<span class="badge badge-group">Группа</span>'}
                </td>
                <td>
                    ${isSelected 
                        ? '<span class="badge bg-success"><i class="bi bi-check-circle"></i> Выбрано</span>' 
                        : '<span class="badge bg-secondary">Не выбрано</span>'}
                </td>
            </tr>
        `;
    }).join('');
    
    // Обновляем чекбокс "Выбрать все"
    updateSelectAllCheckbox();
    updateStats();
}

/**
 * Переключает выбор группы
 */
function toggleGroup(groupId) {
    const idStr = String(groupId);
    
    if (selectedGroupIds.has(idStr)) {
        selectedGroupIds.delete(idStr);
    } else {
        selectedGroupIds.add(idStr);
    }
    
    // Перерисовываем таблицу (выбранные группы автоматически поднимутся наверх)
    applyFilters();
}

/**
 * Выбирает все видимые группы
 */
function selectAll() {
    currentFilteredGroups.forEach(group => {
        selectedGroupIds.add(String(group.id));
    });
    applyFilters();
}

/**
 * Снимает выбор со всех видимых групп
 */
function deselectAll() {
    currentFilteredGroups.forEach(group => {
        selectedGroupIds.delete(String(group.id));
    });
    applyFilters();
}

/**
 * Переключает выбор всех групп
 */
function toggleSelectAll() {
    const checkbox = document.getElementById('selectAllCheckbox');
    if (checkbox.checked) {
        selectAll();
    } else {
        deselectAll();
    }
}

/**
 * Обновляет чекбокс "Выбрать все"
 */
function updateSelectAllCheckbox() {
    const checkbox = document.getElementById('selectAllCheckbox');
    const allSelected = currentFilteredGroups.length > 0 && 
                       currentFilteredGroups.every(group => selectedGroupIds.has(String(group.id)));
    checkbox.checked = allSelected;
}

/**
 * Обновляет статистику
 */
function updateStats() {
    document.getElementById('selectedCount').textContent = selectedGroupIds.size;
    document.getElementById('totalCount').textContent = allGroups.length;
}

/**
 * Сохраняет выбранные группы на сервер
 */
async function saveSelection() {
    const loadingOverlay = document.getElementById('loadingOverlay');
    loadingOverlay.style.display = 'flex';
    
    try {
        const selectedArray = Array.from(selectedGroupIds);
        
        const response = await fetch('/api/config/groups', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                groups: selectedArray,
                monitorAll: false
            })
        });
        
        if (response.ok) {
            const data = await response.json();
            alert('✅ Выбор групп успешно сохранен!');
            console.log('Сохранено групп:', selectedArray.length);
        } else {
            const error = await response.json();
            throw new Error(error.error || 'Ошибка сохранения');
        }
    } catch (error) {
        console.error('Ошибка сохранения:', error);
        alert('❌ Ошибка сохранения: ' + error.message);
    } finally {
        loadingOverlay.style.display = 'none';
    }
}

/**
 * Экспорт групп в файл
 * @param {string} format - формат экспорта: 'json', 'csv', 'txt'
 */
function exportGroups(format = 'json') {
    if (!allGroups || allGroups.length === 0) {
        alert('Нет групп для экспорта. Сначала загрузите список групп.');
        return;
    }
    
    let content = '';
    let filename = '';
    let mimeType = '';
    
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    
    switch (format) {
        case 'json':
            content = JSON.stringify({
                exportDate: new Date().toISOString(),
                totalGroups: allGroups.length,
                selectedGroups: Array.from(selectedGroupIds),
                groups: allGroups.map(group => ({
                    id: group.id,
                    name: group.name,
                    fullName: group.fullName,
                    username: group.username,
                    isChannel: group.isChannel,
                    isGroup: group.isGroup,
                    isSelected: selectedGroupIds.has(String(group.id))
                }))
            }, null, 2);
            filename = `telegram-groups-export-${timestamp}.json`;
            mimeType = 'application/json';
            break;
            
        case 'csv':
            // Заголовки CSV
            const headers = ['ID', 'Название', 'Полное название', 'Username', 'Тип', 'Выбрано'];
            const rows = allGroups.map(group => [
                group.id,
                `"${(group.name || '').replace(/"/g, '""')}"`,
                `"${(group.fullName || '').replace(/"/g, '""')}"`,
                group.username || '',
                group.isChannel ? 'Канал' : 'Группа',
                selectedGroupIds.has(String(group.id)) ? 'Да' : 'Нет'
            ]);
            
            content = [
                headers.join(','),
                ...rows.map(row => row.join(','))
            ].join('\n');
            
            // Добавляем BOM для правильного отображения кириллицы в Excel
            content = '\ufeff' + content;
            filename = `telegram-groups-export-${timestamp}.csv`;
            mimeType = 'text/csv;charset=utf-8;';
            break;
            
        case 'txt':
            const lines = [
                `Экспорт групп Telegram`,
                `Дата экспорта: ${new Date().toLocaleString('ru-RU')}`,
                `Всего групп: ${allGroups.length}`,
                `Выбрано групп: ${selectedGroupIds.size}`,
                '',
                '='.repeat(80),
                ''
            ];
            
            allGroups.forEach((group, index) => {
                lines.push(`${index + 1}. ${group.fullName || group.name}`);
                lines.push(`   ID: ${group.id}`);
                if (group.username) {
                    lines.push(`   Username: @${group.username}`);
                }
                lines.push(`   Тип: ${group.isChannel ? 'Канал' : 'Группа'}`);
                lines.push(`   Выбрано: ${selectedGroupIds.has(String(group.id)) ? 'Да' : 'Нет'}`);
                lines.push('');
            });
            
            content = lines.join('\n');
            filename = `telegram-groups-export-${timestamp}.txt`;
            mimeType = 'text/plain;charset=utf-8';
            break;
            
        default:
            alert('Неизвестный формат экспорта');
            return;
    }
    
    // Создаем blob и скачиваем файл
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    console.log(`✅ Группы экспортированы в ${format.toUpperCase()}: ${filename}`);
}

/**
 * Экранирование HTML
 */
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

