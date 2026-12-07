const byId = (id) => document.getElementById(id);
const rubles = new Intl.NumberFormat('ru-RU');
const formatRubles = (amount) => `${rubles.format(amount)} ₽`;
const estimateErrors = {
  area: ['area', 'area-error'],
  planId: ['plan-base', 'plan-error'],
  addon: ['addon', 'addon-error'],
  photo: ['photo', 'photo-error'],
};

const state = {
  tariffs: null,
  quote: null,
  quoteSequence: 0,
  photo: null,
  photoSequence: 0,
  photoPending: false,
  problems: new Map(),
  sending: false,
  draft: null,
  sentSignature: null,
  managerKey: null,
};

async function api(url, options = {}) {
  return window.anezaDemoApi(url, options);
}

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = content;
  return element;
}

function feedback(id, message = '', error = false) {
  const element = byId(id);
  element.hidden = !message;
  element.classList.toggle('error', error);
  element.textContent = message;
}

function renderProblems() {
  const summary = byId('error-summary');
  const list = byId('error-list');
  list.replaceChildren();
  for (const [field, [inputId, errorId]] of Object.entries(estimateErrors)) {
    const message = state.problems.get(field);
    const input = byId(inputId);
    const error = byId(errorId);
    error.textContent = message ?? '';
    error.hidden = !message;
    input.setAttribute('aria-invalid', String(Boolean(message)));
    if (!message) continue;
    const link = node('a', message);
    link.href = `#${inputId}`;
    const item = node('li', '');
    item.append(link);
    list.append(item);
  }
  summary.hidden = !list.childElementCount;
}

function showProblem(field, message) {
  if (message) state.problems.set(field, message);
  else state.problems.delete(field);
  renderProblems();
}

function readParameters() {
  return {
    planId: byId('plan-plus').checked ? 'plus' : 'base',
    area: byId('area').valueAsNumber,
    addon: byId('addon').checked,
  };
}

function signature() {
  if (!state.quote) return null;
  const { area, planId, addon, version } = state.quote;
  return JSON.stringify([area, planId, addon, version, state.photo?.revision ?? null]);
}

function updateSend() {
  const button = byId('send-request');
  const sent = Boolean(state.quote) && signature() === state.sentSignature;
  button.disabled = state.sending || state.photoPending || !state.quote || state.problems.size > 0 || sent;
  button.textContent = state.sending ? 'Отправляем…' : sent ? 'Смета отправлена' : 'Отправить смету';
}

function renderQuote() {
  const quote = state.quote;
  byId('estimate-version').textContent = state.tariffs ? `Версия ${quote?.version ?? state.tariffs.version}` : 'Тарифы загружаются';
  byId('estimate-total').textContent = quote ? formatRubles(quote.total) : '—';
  const lines = byId('quote-lines');
  lines.replaceChildren();
  if (quote) {
    for (const { label, amount } of quote.lines) {
      const line = node('div', '', 'quote-line');
      line.append(node('dt', label), node('dd', formatRubles(amount)));
      lines.append(line);
    }
  }
  const attached = byId('estimate-attachment');
  attached.hidden = !state.photo;
  attached.textContent = state.photo ? `Фото: ${state.photo.payload.name}` : '';
  updateSend();
}

async function updateQuote() {
  if (!state.tariffs) return;
  const sequence = ++state.quoteSequence;
  const parameters = readParameters();
  const valid = Number.isInteger(parameters.area) && parameters.area >= 1 && parameters.area <= 10000;
  showProblem('area', valid ? '' : 'Введите целую площадь от 1 до 10 000 м².');
  state.quote = null;
  renderQuote();
  if (!valid) return;
  try {
    const quote = await api('/api/quote', { method: 'POST', body: parameters });
    if (sequence !== state.quoteSequence) return;
    if (quote.version !== state.tariffs.version) {
      const currentTariffs = await api('/api/tariffs');
      if (sequence === state.quoteSequence) await setTariffs(currentTariffs);
      return;
    }
    state.quote = quote;
    renderQuote();
  } catch (error) {
    if (sequence !== state.quoteSequence) return;
    if (estimateErrors[error.field]) showProblem(error.field, error.message);
    else feedback('feedback', 'Смета недоступна. Проверьте подключение к стенду.', true);
    updateSend();
  }
}

function setTariffs(tariffs) {
  state.tariffs = tariffs;
  for (const plan of tariffs.plans) {
    byId(`${plan.id}-name`).textContent = plan.name;
    byId(`${plan.id}-rate`).textContent = `${formatRubles(plan.price)}/м²`;
    byId(`${plan.id}-price`).value = plan.price;
  }
  byId('addon-name').textContent = tariffs.addon.name;
  byId('addon-rate').textContent = formatRubles(tariffs.addon.price);
  byId('addon-price').value = tariffs.addon.price;
  return updateQuote();
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function renderPhoto() {
  const photo = state.photo;
  const selectedFile = byId('photo').files[0];
  const name = photo?.payload.name ?? selectedFile?.name ?? '';
  byId('attachment').hidden = !name;
  byId('photo-name').textContent = name;
  const preview = byId('photo-preview');
  preview.hidden = !photo;
  if (photo) preview.src = photo.url;
  else preview.removeAttribute('src');
  renderQuote();
}

async function usePhoto(file, revision) {
  state.photo = null;
  showProblem('photo', '');
  if (!file) return renderPhoto();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showProblem('photo', 'Выберите изображение JPG, PNG или WebP.');
    return renderPhoto();
  }
  if (file.size > 2 * 1024 * 1024) {
    showProblem('photo', 'Выберите фото размером до 2 МБ.');
    return renderPhoto();
  }
  state.photoPending = true;
  renderPhoto();
  try {
    const url = await readPhoto(file);
    if (revision !== state.photoSequence) return;
    state.photo = {
      revision, url,
      payload: { name: file.name, type: file.type, data: url.slice(url.indexOf(',') + 1) },
    };
  } catch {
    if (revision === state.photoSequence) showProblem('photo', 'Файл не удалось прочитать. Выберите его снова.');
  } finally {
    if (revision === state.photoSequence) {
      state.photoPending = false;
      renderPhoto();
    }
  }
}

function beginPhoto() {
  state.photoPending = false;
  feedback('feedback');
  return ++state.photoSequence;
}

function addSamplePhoto() {
  const revision = beginPhoto();
  byId('photo').value = '';
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 120;
  const painter = canvas.getContext('2d');
  painter.fillStyle = '#d9e8ef';
  painter.fillRect(0, 0, 192, 120);
  painter.fillStyle = '#9bafc7';
  painter.fillRect(0, 75, 192, 45);
  painter.fillStyle = '#31507b';
  painter.fillRect(40, 35, 108, 57);
  painter.fillStyle = '#eff3f6';
  painter.fillRect(53, 47, 28, 29);
  painter.fillRect(90, 47, 17, 45);
  painter.fillRect(116, 47, 19, 22);
  state.photoPending = true;
  updateSend();
  canvas.toBlob((blob) => {
    if (revision !== state.photoSequence) return;
    state.photoPending = false;
    if (blob) usePhoto(new File([blob], 'тестовый-объект.png', { type: 'image/png' }), revision);
    else {
      showProblem('photo', 'Тестовое фото не удалось создать. Попробуйте снова.');
      renderPhoto();
    }
  }, 'image/png');
}

async function sendEstimate(event) {
  event.preventDefault();
  if (byId('send-request').disabled) return;
  const current = signature();
  if (current !== state.draft?.signature) {
    state.draft = { signature: current, key: crypto.randomUUID() };
  }
  const headers = {};
  if (byId('simulate-failure').checked) {
    headers['X-Demo-Fail'] = '1';
    byId('simulate-failure').checked = false;
  }
  state.sending = true;
  feedback('feedback');
  updateSend();
  try {
    const { request } = await api('/api/requests', {
      method: 'POST', headers,
      body: { ...readParameters(), version: state.quote.version, idempotencyKey: state.draft.key,
        photo: state.photo?.payload },
    });
    state.sentSignature = current;
    feedback('feedback', `Смета ${request.id} появилась в тестовом журнале.`);
    if (state.managerKey) refreshRequests();
  } catch (error) {
    if (estimateErrors[error.field]) {
      showProblem(error.field, error.message);
      byId('error-summary').focus();
    } else if (error.field === 'version') {
      feedback('feedback', 'Тарифы изменились. Проверьте пересчитанную смету и отправьте её снова.', true);
      await initialTariffs();
    } else {
      feedback('feedback', error.status ? error.message : 'Отправка недоступна. Повторите попытку.', true);
    }
  } finally {
    state.sending = false;
    updateSend();
  }
}

function managerHeaders() {
  return { Authorization: `Bearer ${state.managerKey}` };
}

function renderRequests(requests) {
  const list = byId('request-list');
  list.replaceChildren();
  if (!requests.length) list.append(node('li', 'Заявок пока нет.'));
  for (const { id, quote, photo } of requests) {
    const item = node('li', '');
    item.append(node('strong', `${id} · ${formatRubles(quote.total)}`));
    item.append(node('p', `${quote.planName}, ${quote.area} м². Версия ${quote.version}.`));
    for (const line of quote.lines) item.append(node('p', `${line.label} — ${formatRubles(line.amount)}`));
    if (photo) item.append(node('p', `Фото: ${photo.name}`));
    list.append(item);
  }
}

async function refreshRequests() {
  const requestedKey = state.managerKey;
  try {
    const { requests } = await api('/api/requests', { headers: managerHeaders() });
    if (state.managerKey !== requestedKey) return;
    renderRequests(requests);
    byId('manager-workspace').hidden = false;
    feedback('manager-feedback');
  } catch (error) {
    if (state.managerKey !== requestedKey) return;
    if (error.status === 401) {
      state.managerKey = null;
      byId('manager-workspace').hidden = true;
      byId('request-list').replaceChildren();
    }
    feedback('manager-feedback', error.status ? error.message : 'Журнал недоступен. Повторите попытку.', true);
  }
}

async function saveTariffs(event) {
  event.preventDefault();
  const button = byId('save-tariffs');
  button.disabled = true;
  try {
    const tariffs = await api('/api/tariffs', {
      method: 'PUT', headers: managerHeaders(),
      body: { basePrice: byId('base-price').valueAsNumber, plusPrice: byId('plus-price').valueAsNumber,
        addonPrice: byId('addon-price').valueAsNumber },
    });
    await setTariffs(tariffs);
    feedback('manager-feedback', `Тарифы сохранены. Версия ${tariffs.version}.`);
  } catch (error) {
    feedback('manager-feedback', error.status ? error.message : 'Тарифы недоступны. Повторите попытку.', true);
  } finally {
    button.disabled = false;
  }
}

async function initialTariffs() {
  try {
    await setTariffs(await api('/api/tariffs'));
  } catch {
    feedback('feedback', 'Тарифы не загрузились. Обновите страницу, когда стенд будет доступен.', true);
  }
}

byId('request-form').addEventListener('submit', sendEstimate);
for (const id of ['area', 'plan-base', 'plan-plus', 'addon']) {
  byId(id).addEventListener('input', () => {
    feedback('feedback');
    showProblem('planId', '');
    showProblem('addon', '');
    updateQuote();
  });
}
byId('photo').addEventListener('change', (event) => usePhoto(event.target.files[0], beginPhoto()));
byId('sample-photo').addEventListener('click', addSamplePhoto);
byId('remove-photo').addEventListener('click', () => {
  byId('photo').value = '';
  usePhoto(null, beginPhoto());
});
byId('manager-link').addEventListener('click', () => {
  byId('manager-panel').open = true;
  byId('manager-panel').querySelector('summary').focus({ preventScroll: true });
});
byId('manager-login').addEventListener('submit', async (event) => {
  event.preventDefault();
  state.managerKey = byId('manager-token').value;
  byId('manager-token').value = '';
  byId('manager-open').disabled = true;
  await refreshRequests();
  byId('manager-open').disabled = false;
});
byId('refresh-requests').addEventListener('click', refreshRequests);
byId('tariff-form').addEventListener('submit', saveTariffs);
initialTariffs();
