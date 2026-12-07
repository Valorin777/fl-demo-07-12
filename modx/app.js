const byId = (id) => document.getElementById(id);
let currentChatId;
let pendingStart;

function newChatId() {
  currentChatId = `chat-${crypto.randomUUID()}`;
  return currentChatId;
}

async function post(path, body) {
  return window.modxDemoPost(path, body);
}

byId('open-bot').addEventListener('click', event => {
  if (!pendingStart) return;
  event.preventDefault();
  const start = pendingStart;
  pendingStart = undefined;
  byId('crm-result').close();
  startChat(new URLSearchParams({ start }));
});

function formFeedback(message = '') {
  const feedback = byId('form-feedback');
  feedback.textContent = message;
  feedback.hidden = !message;
}

byId('lead-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = byId('submit-form');
  if (submit.disabled) return;
  submit.disabled = true;
  submit.textContent = 'Отправляем…';
  formFeedback();
  try {
    const { start } = await post('/api/form', {
      name: byId('name').value.trim(),
      phone: byId('phone').value.trim(),
      purpose: byId('purpose').value.trim(),
      simulateFailure: byId('simulate-failure').checked,
      expiresNow: byId('expire-now').checked,
    });
    newChatId();
    pendingStart = start;
    byId('crm-result').showModal();
  } catch (error) {
    formFeedback(error.message);
  } finally {
    submit.disabled = false;
    submit.textContent = 'Отправить заявку';
  }
});

function addMessage(message, isUser = false) {
  const feed = byId('chat-feed');
  const item = document.createElement('li');
  if (isUser) item.className = 'user';
  item.textContent = message;
  feed.append(item);
  feed.scrollTop = feed.scrollHeight;
}

const inactiveStates = {
  welcome: 'Открыт без заявки',
  invalid_link: 'Ссылка не найдена',
  expired_link: 'Срок ссылки истёк',
  used_link: 'Ссылка уже использована',
  chat_already_linked: 'В диалоге уже есть заявка',
};

async function startChat(params) {
  byId('form-view').hidden = true;
  byId('bot-view').hidden = false;
  byId('bot-title').focus();
  const chatId = currentChatId ?? newChatId();
  const start = params.get('start');
  if (start !== null) history.replaceState(null, '', '?view=bot');
  const input = byId('chat-message');
  const send = byId('send-message');
  try {
    const { status, message } = await post('/api/start', {
      ...(start === null ? {} : { start }), chatId, updateId: crypto.randomUUID(),
    });
    addMessage(message);
    const linked = status === 'linked' || status === 'already_linked';
    byId('chat-status').textContent = linked ? 'Диалог связан с заявкой' : inactiveStates[status] ?? 'Ожидает заявку';
    byId('link-state').textContent = linked
      ? 'Бот получил имя из тестовой заявки. Телефон повторно вводить не нужно.'
      : 'Вернитесь к форме, чтобы получить новую ссылку на диалог.';
    input.disabled = !linked;
    send.disabled = !linked;
  } catch {
    byId('chat-status').textContent = 'Связь со стендом прервана';
    byId('link-state').textContent = 'Вернитесь к форме и попробуйте ещё раз.';
    addMessage('Локальный демо-бот сейчас недоступен.');
  }

  let draft;
  byId('chat-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (send.disabled || !text) return;
    if (draft?.text !== text) draft = { text, updateId: crypto.randomUUID() };
    send.disabled = true;
    try {
      const { status, message } = await post('/api/message', { chatId, ...draft });
      if (status === 'received') {
        addMessage(text, true);
        input.value = '';
        draft = undefined;
      }
      addMessage(message);
    } catch (error) {
      addMessage(error.message);
    } finally {
      send.disabled = false;
      input.focus();
    }
  });
}

const params = new URLSearchParams(location.search);
if (params.has('start') || params.get('view') === 'bot') startChat(params);
