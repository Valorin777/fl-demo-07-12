(() => {
  const tokenLifetime = 15 * 60 * 1000;
  const deals = new Map();
  const tokens = new Map();
  const chats = new Map();
  const updates = new Map();
  const reply = (status, message) => ({ status, message });

  async function digest(value) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function opaqueStart() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
  }

  async function form(body) {
    const { name, phone, purpose, simulateFailure, expiresNow } = body;
    if (typeof name !== 'string' || !name.trim() || name.length > 80
      || typeof purpose !== 'string' || !purpose.trim() || purpose.length > 250
      || typeof phone !== 'string' || !/^\+?[0-9 ()-]+$/.test(phone)
      || !/^\d{6,15}$/.test(phone.replace(/[^0-9]/g, ''))) {
      throw new Error('Проверьте имя, тестовый телефон и вопрос.');
    }
    if (simulateFailure) throw new Error('Тестовая CRM отклонила форму. Отключите имитацию сбоя и повторите.');
    const start = opaqueStart();
    const hash = await digest(start);
    const dealId = deals.size + 1;
    deals.set(dealId, { displayName: name, note: purpose, messageCount: 0 });
    tokens.set(hash, { dealId, expiresAt: Date.now() + (expiresNow ? -1 : tokenLifetime), chatId: null });
    return { start };
  }

  function welcome(chatId, start, tokenHash) {
    if (!start) return reply('welcome', 'Здравствуйте! Чтобы связать диалог с заявкой, откройте ссылку из формы.');
    const token = tokens.get(tokenHash);
    if (!token) return reply('invalid_link', 'Ссылка не распознана. Получите новую через форму.');
    if (token.chatId !== null) {
      if (token.chatId === chatId) return reply('already_linked', 'Диалог уже связан с этой тестовой заявкой.');
      return reply('used_link', 'Ссылка уже использована. Получите новую через форму.');
    }
    if (Date.now() >= token.expiresAt) {
      return reply('expired_link', 'Время действия ссылки истекло. Получите новую через форму.');
    }
    if (chats.has(chatId)) {
      return reply('chat_already_linked', 'Этот тестовый диалог уже связан с другой заявкой.');
    }
    token.chatId = chatId;
    chats.set(chatId, token.dealId);
    const { displayName } = deals.get(token.dealId);
    return reply('linked', `Здравствуйте, ${displayName}! Диалог связан с вашей тестовой заявкой. Как я могу помочь?`);
  }

  function receive(chatId) {
    const deal = deals.get(chats.get(chatId));
    if (!deal) return reply('start_required', 'Откройте ссылку из формы, чтобы связать сообщение с заявкой.');
    deal.messageCount += 1;
    return reply('received', 'Сообщение принято и связано с тестовой заявкой.');
  }

  async function telegramUpdate(path, { chatId, updateId, start, text }) {
    if (typeof chatId !== 'string' || typeof updateId !== 'string' || !chatId || !updateId) {
      throw new Error('Не удалось определить тестовый диалог.');
    }
    const signature = await digest(JSON.stringify([path, chatId, start, text]));
    const tokenHash = typeof start === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(start) ? await digest(start) : undefined;
    const prior = updates.get(updateId);
    if (prior) {
      if (prior.signature === signature) return prior.response;
      throw new Error('Идентификатор уже использован для другого события.');
    }
    if (path === '/api/message' && (typeof text !== 'string' || !text.trim() || text.length > 500)) {
      throw new Error('Напишите сообщение до 500 символов.');
    }
    const response = path === '/api/start' ? welcome(chatId, start, tokenHash) : receive(chatId);
    updates.set(updateId, { signature, response });
    return response;
  }

  window.modxDemoPost = async (path, body = {}) => {
    switch (path) {
      case '/api/form': return form(body);
      case '/api/start':
      case '/api/message': return telegramUpdate(path, body);
      case '/api/max': return reply('disabled', 'Ветка MAX отключена в браузерном демо.');
      default: throw new Error('Раздел демонстрации недоступен.');
    }
  };
})();
