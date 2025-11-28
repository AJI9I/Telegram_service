import axios from 'axios';
import { logger } from './logger.js';
import { buildPrompt, getDefaultSettings } from '../ollama-config/prompt.js';

/**
 * Класс для взаимодействия с Ollama API
 */
export class OllamaClient {
  constructor(ollamaUrl = 'http://localhost:11434', model = null) {
    this.ollamaUrl = ollamaUrl;
    this.model = model || process.env.OLLAMA_MODEL || 'gpt-oss:20b';
    this.modelInfo = null;
    
    // Используем настройки по умолчанию из общего конфига
    const defaultSettings = getDefaultSettings();
    this.contextSize = parseInt(process.env.OLLAMA_NUM_CTX || defaultSettings.contextSize.toString());
    this.numPredict = parseInt(process.env.OLLAMA_NUM_PREDICT || defaultSettings.numPredict.toString());
    this.requestTimeout = parseInt(process.env.OLLAMA_TIMEOUT || defaultSettings.requestTimeout.toString());
    this.modelInfoTimeout = parseInt(process.env.OLLAMA_MODEL_INFO_TIMEOUT || defaultSettings.modelInfoTimeout.toString());
    
    // Настройки GPU для Ollama
    // num_gpu: количество GPU для использования (по умолчанию -1 = автоматически, или 0 для отключения GPU)
    // Если указан OLLAMA_NUM_GPU, используем его, иначе используем все доступные GPU
    this.numGpu = process.env.OLLAMA_NUM_GPU !== undefined 
      ? parseInt(process.env.OLLAMA_NUM_GPU) 
      : -1; // -1 = автоматически использовать все доступные GPU
  }

  /**
   * Получает информацию о модели Ollama
   */
  async getModelInfo() {
    if (this.modelInfo) {
      return this.modelInfo;
    }

    try {
      const response = await axios.post(
        `${this.ollamaUrl}/api/show`,
        { name: this.model },
        { timeout: this.modelInfoTimeout }
      );

      this.modelInfo = response.data;
      return this.modelInfo;
    } catch (error) {
      logger.error('❌ Ошибка при получении информации о модели:', error.message);
      throw error;
    }
  }

  /**
   * Парсит сообщение через Ollama для извлечения информации о товарах
   */
  async parseMessage(messageContent, messageContext = {}) {
    if (!this.modelInfo) {
      try {
        await this.getModelInfo();
      } catch (error) {
        logger.warn('⚠️  Не удалось получить информацию о модели, продолжаем без неё');
      }
    }

    // Используем общий промпт из ollama-config
    const isReasoningModel = this.model.includes('gpt-oss');
    const prompt = buildPrompt(messageContent, isReasoningModel);

    try {
      logger.info('═'.repeat(80));
      logger.info('🤖 ОТПРАВКА ЗАПРОСА В OLLAMA ДЛЯ ПАРСИНГА СООБЩЕНИЯ');
      logger.info('═'.repeat(80));
      logger.info(`📤 Ollama URL: ${this.ollamaUrl}/api/generate`);
      logger.info(`📤 Модель: ${this.model}`);
      logger.info(`📏 Настройки контекста запроса: num_ctx=${this.contextSize.toLocaleString()} токенов, num_predict=${this.numPredict.toLocaleString()} токенов`);
      logger.info(`📝 Длина промпта: ${prompt.length} символов (~${Math.ceil(prompt.length / 4)} токенов)`);
      logger.info('');
      logger.info('📋 ИСХОДНОЕ СООБЩЕНИЕ ИЗ TELEGRAM:');
      logger.info('─'.repeat(80));
      logger.info(messageContent);
      logger.info('─'.repeat(80));
      logger.info('');

      // Для модели gpt-oss:20b отключаем format: 'json', так как она использует thinking/reasoning формат
      const useJsonFormat = !this.model.includes('gpt-oss');
      
      // Для больших моделей типа gpt-oss увеличиваем num_predict
      // Используем минимум 32k для gpt-oss, так как он может генерировать длинные ответы
      const adjustedNumPredict = this.model.includes('gpt-oss') ? Math.max(this.numPredict, 32768) : this.numPredict;
      
      const requestData = {
        model: this.model,
        prompt: prompt,
        stream: false,
        ...(useJsonFormat && { format: 'json' }),
        num_ctx: this.contextSize,
        num_predict: adjustedNumPredict,
        options: {
          num_ctx: this.contextSize,
          num_predict: adjustedNumPredict,
          // Явно указываем использование GPU (если num_gpu = -1, Ollama использует все доступные GPU)
          // Если num_gpu = 0, GPU отключен и используется CPU
          num_gpu: this.numGpu
        }
      };
      
      // Логируем настройки GPU
      if (this.numGpu === -1) {
        logger.info('🎮 Настройка GPU: автоматическое использование всех доступных GPU');
      } else if (this.numGpu === 0) {
        logger.info('⚠️  Настройка GPU: GPU отключен, используется CPU');
      } else {
        logger.info(`🎮 Настройка GPU: используется ${this.numGpu} GPU`);
      }
      
      if (!useJsonFormat) {
        logger.info('⚠️  Для модели gpt-oss отключен format: json (модель использует reasoning формат)');
        logger.info(`⚠️  Увеличено num_predict до ${adjustedNumPredict} для завершения генерации`);
      }

      logger.info(`⏱️  Используемый таймаут для запроса: ${this.requestTimeout} мс (${this.requestTimeout / 1000} секунд)`);
      logger.info('');

      const response = await axios.post(
        `${this.ollamaUrl}/api/generate`,
        requestData,
        {
          timeout: this.requestTimeout,
          headers: {
            'Content-Type': 'application/json'
          }
        }
      );

      logger.info('✅ ПОЛУЧЕН ОТВЕТ ОТ OLLAMA');
      logger.info(`📥 HTTP Статус: ${response.status}`);
      logger.info('');
      
      // Логируем важные поля ответа от Ollama (без массива context для экономии места)
      if (response.data) {
        // Создаем упрощенную версию ответа без массива context
        const simplifiedResponse = {
          model: response.data.model,
          created_at: response.data.created_at,
          response: response.data.response,
          thinking: response.data.thinking,
          done: response.data.done,
          done_reason: response.data.done_reason,
          prompt_eval_count: response.data.prompt_eval_count,
          prompt_eval_duration: response.data.prompt_eval_duration,
          eval_count: response.data.eval_count,
          eval_duration: response.data.eval_duration,
          total_duration: response.data.total_duration,
          load_duration: response.data.load_duration
        };
        
        // Добавляем размер context вместо самого массива
        if (response.data.context && Array.isArray(response.data.context)) {
          simplifiedResponse.context_size = response.data.context.length;
          simplifiedResponse.context_preview = response.data.context.slice(0, 10).join(',') + '...';
        }
        
        logger.info('📥 ОТВЕТ ОТ OLLAMA (упрощенный, без массива context):');
        logger.info(JSON.stringify(simplifiedResponse, null, 2));
        logger.info('');
        
        // Дополнительно логируем response и thinking отдельно для удобства чтения
        if (simplifiedResponse.response) {
          logger.info('📝 RESPONSE от Ollama (первые 2000 символов):');
          const responseStr = String(simplifiedResponse.response);
          logger.info(responseStr.substring(0, 2000) + (responseStr.length > 2000 ? '\n... [обрезано]' : ''));
          logger.info('');
        }
        
        if (simplifiedResponse.thinking) {
          logger.info('💭 THINKING от Ollama (первые 2000 символов):');
          const thinkingStr = String(simplifiedResponse.thinking);
          logger.info(thinkingStr.substring(0, 2000) + (thinkingStr.length > 2000 ? '\n... [обрезано]' : ''));
          logger.info('');
        }
      }

      if (response.data && response.data.done_reason) {
        logger.info(`📊 ПРИЧИНА ЗАВЕРШЕНИЯ: ${response.data.done_reason}`);
        if (response.data.eval_count) {
          logger.info(`📊 СГЕНЕРИРОВАНО ТОКЕНОВ: ${response.data.eval_count} (лимит был: ${this.numPredict})`);
        }

        if (response.data.done_reason === 'length' || response.data.done_reason === 'max_tokens') {
          logger.error('═'.repeat(80));
          logger.error('❌ ❌ ❌ КРИТИЧЕСКАЯ ПРОБЛЕМА: ОТВЕТ OLLAMA ОБРЕЗАН ИЗ-ЗА ЛИМИТА ТОКЕНОВ! ❌ ❌ ❌');
          logger.error('═'.repeat(80));
          logger.error(`   Модель: ${this.model}`);
          logger.error(`   Текущий лимит num_predict: ${adjustedNumPredict} токенов`);
          logger.error(`   Размер контекста num_ctx: ${this.contextSize} токенов`);
          logger.error(`   Размер промпта: ${prompt.length} символов (~${Math.ceil(prompt.length / 4)} токенов)`);
          if (response.data.eval_count) {
            logger.error(`   Сгенерировано токенов: ${response.data.eval_count} из ${adjustedNumPredict}`);
          }
          logger.error(`   РЕКОМЕНДАЦИЯ: Увеличьте OLLAMA_NUM_PREDICT до ${adjustedNumPredict * 2} или больше`);
          logger.error(`   Или установите переменную окружения: export OLLAMA_NUM_PREDICT=${adjustedNumPredict * 2}`);
          logger.error('═'.repeat(80));
        }
      }

      const parsedData = this.extractParsedData(response, messageContent);
      const validatedData = this.validateParsedData(parsedData, messageContent);

      return validatedData;
    } catch (error) {
      logger.error('═'.repeat(80));
      logger.error('❌ ОШИБКА ПРИ ЗАПРОСЕ К OLLAMA');
      logger.error('═'.repeat(80));
      logger.error(`Ошибка: ${error.message}`);
      if (error.response) {
        logger.error(`Статус ответа: ${error.response.status}`);
        
        // Упрощаем логирование ошибки, исключая массив context
        if (error.response.data) {
          const simplifiedError = { ...error.response.data };
          if (simplifiedError.context && Array.isArray(simplifiedError.context)) {
            simplifiedError.context = `[массив из ${simplifiedError.context.length} элементов - скрыт]`;
          }
          logger.error(`Тело ответа:`, JSON.stringify(simplifiedError, null, 2));
        } else {
          logger.error(`Тело ответа:`, error.response.data);
        }
      }
      if (error.stack) {
        logger.error(`Стек: ${error.stack}`);
      }
      logger.error('═'.repeat(80));
      logger.error('');
      throw error;
    }
  }

  buildPrompt(messageContent, messageContext) {
    const isReasoningModel = this.model.includes('gpt-oss');
    const reasoningInstruction = isReasoningModel 
      ? `\n\n⚠️ Верни ТОЛЬКО JSON. НЕ используй thinking/reasoning.\n`
      : '';
    
    return `ВЕРНИ ТОЛЬКО JSON БЕЗ КОММЕНТАРИЕВ!${reasoningInstruction}

СООБЩЕНИЕ:
${messageContent}

Ты - профессиональный парсер оборудования для майнинга. Твоя задача - анализировать сообщения из мессенджеров и извлекать структурированные данные об оборудовании в формате JSON.\n\n## ОСНОВНЫЕ ПРАВИЛА:\n1. Анализируй ТОЛЬКО предоставленное сообщение\n2. Не добавляй данные, которых нет в сообщении\n3. Возвращай ТОЛЬКО валидный JSON без комментариев\n4. Если данных недостаточно - используй null\n\n## ФОРМАТ ОТВЕТА:\nЕСЛИ НЕ МАЙНИНГОВОЕ ОБОРУДОВАНИЕ:\n{\n  \"isMiningEquipment\": false,\n  \"operationType\": null,\n  \"location\": \"\",\n  \"products\": []\n}\n\nЕСЛИ МАЙНИНГОВОЕ ОБОРУДОВАНИЕ:\n{\n  \"isMiningEquipment\": true,\n  \"operationType\": \"SELL\" | \"BUY\",\n  \"location\": \"string\",\n  \"products\": [\n    {\n      \"model\": \"string\",\n      \"hashrate\": \"string | null\",\n      \"manufacturer\": \"Bitmain | MicroBT | Innosilicon | Canaan | Other\",\n      \"price\": \"number | null\",\n      \"currency\": \"USD | RUB | USDT | EUR | CNY | null\",\n      \"quantity\": \"number\",\n      \"condition\": \"string | null\",\n      \"location\": \"string\",\n      \"notes\": \"string\",\n      \"operationType\": \"SELL\" | \"BUY\"\n    }\n  ]\n}\n\n## ОБРАБОТКА ПРИМЕЧАНИЙ (NOTES):\n- Собирай ВСЕ дополнительные сведения кроме контактных данных\n- Общие примечания ко всему сообщению добавляй ко ВСЕМ товарам\n- Специфические примечания к конкретной модели добавляй только к ней\n- Примеры извлекаемой информации:\n  * Гарантия: \"350дн гаранти\", \"гарантия 20+ дн\"\n  * Состояние: \"Новые\", \"Б/У\", \"Отличное состояние\", \"Идеал состояние\"\n  * Документы: \"Гтд РБ\", \"С ГТД РФ\", \"с НДС\"\n  * Доставка: \"В дороге\", \"отправка с хоста\", \"можно забрать сегодня\"\n  * Сроки: \"5-10 дек\", \"в пути 2-3дня\"\n  * Технические детали: \"на алюминии\", \"на текстолите\", \"19.9W\"\n  * Прочее: \"С проверкой\", \"однохозяйственные\", \"готовы к работе\"\n\n## ОПРЕДЕЛЕНИЕ ТИПА ОПЕРАЦИИ:\n- SELL: есть цена И (\"Продам\", \"продаю\", \"В наличии\", \"в наличии\", \"Sell\", \"sell\")\n- BUY: (\"Куплю\", \"куплю\", \"Ищу\", \"ищу\", \"Buy\", \"buy\", \"Нужно\", \"нужно\")\n\n## СТАНДАРТИЗАЦИЯ МОДЕЛЕЙ:\n- \"S19j PRO\" → \"S19j Pro\"\n- \"S19k PRO\" → \"S19k Pro\" \n- \"M30S++\" → \"M30S++\"\n- \"L7\" → \"L7\"\n- \"Z15\" → \"Z15\"\n- \"S21+\" → \"S21+\"\n- \"S21 XP\" → \"S21 XP\"\n- \"S21 pro\" → \"S21 Pro\"\n\n## ФОРМАТЫ ХЕШРЕЙТА:\n- \"104T\"/\"104th\" → \"104 TH/s\"\n- \"235T\"/\"235TH\" → \"235 TH/s\"\n- \"9050M\"/\"9050MH\" → \"9050 MH/s\"\n- \"200ksol\" → \"200 kSol/s\"\n\n## ИЗВЛЕЧЕНИЕ ЛОКАЦИИ:\n- Приводи к нормальному виду: \"МОСКВА\" → \"Москва\"\n- Убирай точки: \"Солнечногорск.\" → \"Солнечногорск\"\n- Ищи в начале сообщения и в тексте\n\n## ОБРАБОТКА ПРАЙС-ЛИСТОВ:\n- Каждая строка с моделью и ценой = отдельный товар\n- Если количество не указано → quantity: 1\n- Извлекай ВСЕ товары из списка\n\n## ВАЛЮТЫ:\n- \"$\" → \"USD\"\n- \"р\"/\"руб\"/\"₽\" → \"RUB\" \n- \"usdt\" → \"USDT\"\n- \"€\" → \"EUR\"\n- \"¥\" → \"CNY\"\n\n## ОПРЕДЕЛЕНИЕ МАЙНИНГОВОГО ОБОРУДОВАНИЯ:\n- Майнинг: Antminer, Whatsminer, Avalon, Innosilicon, модели с хешрейтом (TH/s, MH/s, kSol/s)\n- Не майнинг: компьютеры, видеокарты, ASIC для других целей, прочее оборудование\n\nТеперь проанализируй сообщение и верни JSON:

${isReasoningModel ? '- НЕ используй thinking/reasoning - только JSON!\n' : ''}- Начни с { и закончи } - никакого текста до или после JSON!`;
  }

  /**
   * Извлекает распарсенные данные из ответа Ollama
   */
  /**
   * Преобразует объект с числовыми ключами (строка в виде объекта) обратно в строку
   * Например: {"0": "a", "1": "b", "2": "c"} -> "abc"
   * Или: {"635": "c", "636": "o", "637": "m"} -> "com"
   */
  convertObjectToString(obj) {
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
      return null;
    }
    
    // Проверяем, все ли ключи - числа
    const keys = Object.keys(obj);
    if (keys.length === 0) {
      return null;
    }
    
    // Проверяем, что все ключи - числа (или строки, представляющие числа)
    const numericKeys = [];
    for (const key of keys) {
      const num = Number(key);
      if (isNaN(num) || num < 0 || num.toString() !== key) {
        // Если хотя бы один ключ не число, это не наш случай
        return null;
      }
      numericKeys.push(num);
    }
    
    // Сортируем ключи по числовому значению
    numericKeys.sort((a, b) => a - b);
    
    // Собираем строку из значений, используя сортированные ключи
    let result = '';
    for (const key of numericKeys) {
      const value = obj[key.toString()];
      if (typeof value === 'string') {
        result += value;
      } else {
        // Если значение не строка, это не наш случай
        return null;
      }
    }
    
    return result.length > 0 ? result : null;
  }

  extractParsedData(response, originalMessage) {
    try {
      // Проверяем, завершен ли запрос
      if (response.data && response.data.done === false) {
        logger.warn('⚠️  ВНИМАНИЕ: Запрос к Ollama не завершен (done: false)');
        logger.warn('⚠️  Возможно, модель не успела сгенерировать полный ответ');
        logger.warn('⚠️  Пытаемся извлечь данные из доступных полей...');
      }
      
      let responseText = '';
      
      // Сначала пытаемся получить response
      if (response.data && response.data.response) {
        const responseData = response.data.response;
        
        // Проверяем, не является ли response объектом с числовыми ключами (строка в виде объекта)
        // ТОЛЬКО если это объект, а не строка
        if (typeof responseData === 'object' && responseData !== null && !Array.isArray(responseData)) {
          const convertedString = this.convertObjectToString(responseData);
          if (convertedString) {
            logger.info('📝 Обнаружена строка в формате объекта с числовыми ключами, преобразуем в строку');
            responseText = convertedString;
          } else {
            // Если это объект, но не строка в формате с числовыми ключами, используем JSON.stringify
            responseText = JSON.stringify(responseData);
          }
        } else {
          // Если это строка или другой тип, используем String()
          responseText = String(responseData);
        }
      }
      
      // Если response пустой, пробуем thinking (для моделей с reasoning)
      if (!responseText || responseText.trim() === '') {
        if (response.data && response.data.thinking) {
          logger.info('📝 Используем поле thinking для извлечения данных');
          const thinkingData = response.data.thinking;
          
          // Проверяем, не является ли thinking объектом с числовыми ключами
          // ТОЛЬКО если это объект, а не строка
          if (typeof thinkingData === 'object' && thinkingData !== null && !Array.isArray(thinkingData)) {
            const convertedString = this.convertObjectToString(thinkingData);
            if (convertedString) {
              logger.info('📝 Обнаружена строка в формате объекта с числовыми ключами в thinking, преобразуем в строку');
              responseText = convertedString;
            } else {
              responseText = JSON.stringify(thinkingData);
            }
          } else {
            responseText = String(thinkingData);
          }
        }
      }
      
      // Если все еще пусто, используем весь объект
      if (!responseText || responseText.trim() === '') {
        if (typeof response.data === 'string') {
          responseText = response.data;
        } else if (typeof response.data === 'object' && response.data !== null) {
          // Проверяем, не является ли весь response.data объектом с числовыми ключами
          // ТОЛЬКО если это объект
          const convertedString = this.convertObjectToString(response.data);
          if (convertedString) {
            logger.info('📝 Обнаружена строка в формате объекта с числовыми ключами в response.data, преобразуем в строку');
            responseText = convertedString;
          } else {
            responseText = JSON.stringify(response.data);
          }
        } else {
          responseText = String(response.data);
        }
      }

      if (responseText.includes('"error"') || responseText.toLowerCase().includes('error')) {
        logger.error('❌ ОШИБКА В ОТВЕТЕ OLLAMA:', responseText);
        return null;
      }

      // Извлекаем объяснение от Ollama (thinking) для логирования
      let explanation = null;
      if (response.data && response.data.thinking) {
        explanation = String(response.data.thinking).trim();
        // Если объяснение слишком длинное, обрезаем его
        if (explanation.length > 5000) {
          explanation = explanation.substring(0, 5000) + '... [обрезано]';
        }
      }

      // Пытаемся найти JSON в ответе
      let jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          logger.info('✅ JSON успешно распарсен из ответа Ollama');
          // Добавляем объяснение от Ollama в parsedData
          if (explanation) {
            parsed.explanation = explanation;
          }
          return parsed;
        } catch (parseError) {
          logger.warn('⚠️  Ошибка парсинга JSON:', parseError.message);
          logger.warn('⚠️  Попытка найти JSON в thinking или других полях...');
          
          // Если есть thinking, пытаемся найти JSON там
          if (response.data && response.data.thinking) {
            const thinkingText = String(response.data.thinking);
            const thinkingJsonMatch = thinkingText.match(/\{[\s\S]*\}/);
            if (thinkingJsonMatch) {
              try {
                const parsed = JSON.parse(thinkingJsonMatch[0]);
                logger.info('✅ JSON успешно найден и распарсен из поля thinking');
                // Добавляем объяснение от Ollama в parsedData
                if (explanation) {
                  parsed.explanation = explanation;
                }
                return parsed;
              } catch (e) {
                logger.warn('⚠️  Не удалось распарсить JSON из thinking:', e.message);
              }
            }
          }
        }
      }

      // Пытаемся исправить обрезанный JSON
      const lastBrace = responseText.lastIndexOf('}');
      if (lastBrace > 0) {
        const truncated = responseText.substring(0, lastBrace + 1);
        try {
          const parsed = JSON.parse(truncated);
          logger.info('✅ JSON успешно исправлен и распарсен');
          // Добавляем объяснение от Ollama в parsedData
          if (explanation) {
            parsed.explanation = explanation;
          }
          return parsed;
        } catch (e) {
          logger.warn('⚠️  Не удалось исправить JSON');
        }
      }

      logger.error('❌ Не удалось извлечь JSON из ответа Ollama');
      logger.error('Ответ:', responseText);
      // Даже если не удалось распарсить JSON, возвращаем объект с объяснением (если есть)
      if (explanation) {
        return {
          isMiningEquipment: null,
          operationType: null,
          location: '',
          products: [],
          explanation: explanation,
          parseError: 'Не удалось извлечь JSON из ответа Ollama'
        };
      }
      return null;
    } catch (error) {
      logger.error('❌ Ошибка при извлечении данных:', error.message);
      return null;
    }
  }

  /**
   * Валидирует распарсенные данные от Ollama
   */
  validateParsedData(parsedData, originalMessage) {
    // Если это не оборудование для майнинга, возвращаем как есть
    if (parsedData && parsedData.isMiningEquipment === false) {
      return parsedData;
    }
    
    if (!parsedData || !parsedData.products || !Array.isArray(parsedData.products)) {
      return parsedData;
    }

    if (parsedData.products.length === 0) {
      return parsedData;
    }

    const knownModels = [
      'S19', 'S19 PRO', 'S19j', 'S19j PRO', 'S19j PRO+', 'S19k PRO', 'S19 XP', 'S21', 'S21+', 'S21 XP', 'S21e', 'S21 PRO', 'T21', 'L7', 'L9',
      'M30S', 'M30S+', 'M30S++', 'M50', 'M53', 'M56', 'M60', 'M60s+', 'M61s+', 'M63', 'M63s+', 'M63S',
      'AvalonMiner 1246', 'AvalonMiner 1166', 'AvalonMiner 1066',
      'T3+', 'T4',
      'M50', 'M53', 'M56', 'M60',
      'DG1', 'DG1+', 'DGhome', 'Z15', 'Z15 PRO', 'Z15e'
    ];

    const originalMessageLower = (originalMessage || '').toLowerCase();
    const validatedProducts = [];

    for (const product of parsedData.products) {
      const model = (product.model || '').trim();
      
      if (!model || model.length === 0) {
        logger.warn(`⚠️  Продукт без модели отброшен`);
        continue;
      }

      const modelNormalized = model.toUpperCase().replace(/\s+/g, '').trim();
      let isKnownModel = false;

      for (const known of knownModels) {
        const knownNormalized = known.toUpperCase().replace(/\s+/g, '').trim();
        if (knownNormalized === modelNormalized) {
          isKnownModel = true;
          break;
        }
      }

      if (isKnownModel) {
        validatedProducts.push(product);
      } else {
        logger.warn(`⚠️  Неизвестная модель "${model}" - проверяем наличие в сообщении`);
        const modelLower = model.toLowerCase().replace(/\s+/g, '');
        if (originalMessageLower.includes(modelLower)) {
          validatedProducts.push(product);
        } else {
          logger.warn(`⚠️  Модель "${model}" не найдена в оригинальном сообщении - отброшена`);
        }
      }
    }

    if (validatedProducts.length === 0) {
      logger.warn('⚠️  После валидации не осталось ни одного продукта');
      return { operationType: parsedData.operationType || 'SELL', location: parsedData.location || '', products: [] };
    }

    return {
      ...parsedData,
      products: validatedProducts
    };
  }
}

/**
 * Создает экземпляр OllamaClient
 */
export function createOllamaClient(ollamaUrl, model) {
  return new OllamaClient(ollamaUrl, model);
}

