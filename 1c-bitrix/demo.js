const byId = (id) => document.getElementById(id);
const encoder = new TextEncoder();
const eventFields = ['event_id', 'order_external_id', 'amount_minor', 'currency', 'type'];
const completed = 'payment.completed';

function makeEvent(id, order = 'ORDER-100', amount = 129900, currency = 'RUB', type = completed) {
  return { event_id: id, order_external_id: order, amount_minor: amount, currency, type };
}

const paidEvent = makeEvent('DEMO-PAID-001');
const examples = {
  paid: paidEvent,
  repeat: paidEvent,
  missing: makeEvent('DEMO-MISSING', 'ORDER-MISSING'),
  amount: makeEvent('DEMO-AMOUNT', 'ORDER-200', 1),
  currency: makeEvent('DEMO-CURRENCY', 'ORDER-200', 49900, 'USD'),
  multiple: makeEvent('DEMO-MULTIPLE', 'ORDER-MULTI'),
  partial: makeEvent('DEMO-PARTIAL', 'ORDER-PARTIAL'),
  unsupported: makeEvent('DEMO-UNSUPPORTED', 'ORDER-200', 49900, 'RUB', 'payment.cancelled'),
  auth: makeEvent('DEMO-UNCONFIRMED', 'ORDER-200', 49900),
};

const journal = new Map();
let orders = initialOrders();
let signingKey;

function initialOrders() {
  const order = (due, paymentAmounts) => ({ due, currency: 'RUB', payments: paymentAmounts.map((amount) => ({ amount, paid: false })) });
  return new Map([
    ['ORDER-100', order(129900, [129900])],
    ['ORDER-200', order(49900, [49900])],
    ['ORDER-MULTI', order(129900, [69900, 60000])],
    ['ORDER-PARTIAL', order(129900, [50000])],
  ]);
}

function result(http, status, reason = undefined, duplicate = false) {
  return { http, body: { adapter: 'browser_mock', status, duplicate, ...(reason && { reason }) } };
}

async function authentic(raw, tampered) {
  if (!signingKey) {
    signingKey = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  }
  const now = Math.floor(Date.now() / 1000);
  const message = encoder.encode(`${now}.${raw}`);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', signingKey, message));
  if (tampered) signature[0] ^= 1;
  return crypto.subtle.verify('HMAC', signingKey, signature, message);
}

function readEvent(raw) {
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== eventFields.length) return null;
    if (![body.event_id, body.order_external_id].every((id) => typeof id === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(id))) return null;
    if (!Number.isSafeInteger(body.amount_minor) || body.amount_minor <= 0) return null;
    if (typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency) || typeof body.type !== 'string') return null;
    return Object.fromEntries(eventFields.map((field) => [field, body[field]]));
  } catch {
    return null;
  }
}

function applyPayment(event) {
  const order = orders.get(event.order_external_id);
  if (!order) return result(404, 'order_not_found');
  if (order.payments.length > 1) return result(202, 'manual_review', 'multiple_payments');
  if (order.currency !== event.currency) return result(202, 'manual_review', 'currency_mismatch');
  const [payment] = order.payments;
  if (payment.amount !== order.due) return result(202, 'manual_review', 'partial_payment');
  if (event.amount_minor !== order.due) return result(202, 'manual_review', 'amount_mismatch');
  if (payment.paid) return result(202, 'manual_review', 'already_paid');
  payment.paid = true;
  return result(200, 'paid');
}

async function send(raw, tampered) {
  if (encoder.encode(raw).length > 8192) return result(413, 'body_too_large');
  if (!(await authentic(raw, tampered))) return result(401, 'invalid_signature');
  const event = readEvent(raw);
  if (!event) return result(400, 'invalid_payload');
  if (event.type !== completed) return result(422, 'unsupported_event');

  const fingerprint = JSON.stringify(event);
  const previous = journal.get(event.event_id);
  if (previous) {
    if (fingerprint !== previous.fingerprint) return result(409, 'event_id_conflict');
    return result(previous.http, previous.body.status, previous.body.reason, true);
  }
  const response = applyPayment(event);
  journal.set(event.event_id, { event, fingerprint, ...response });
  return response;
}

function showOrder(event) {
  const id = event?.order_external_id;
  const order = orders.get(id);
  byId('order-id').textContent = id ?? '—';
  byId('paid-state').textContent = !id ? '—' : !order ? 'Заказ отсутствует'
    : order.payments.some((payment) => payment.paid) ? 'Оплата зарегистрирована' : 'Оплата не зарегистрирована';
}

function showResult(response) {
  const label = byId('response-http');
  label.textContent = response ? `HTTP ${response.http}` : 'HTTP —';
  label.classList.toggle('error', Boolean(response && response.http >= 400));
  byId('response-json').textContent = response ? JSON.stringify(response.body, null, 2) : '{}';
}

function showJournal() {
  const table = byId('journal-body');
  table.replaceChildren();
  for (const { event, http, body } of [...journal.values()].reverse()) {
    const row = table.insertRow();
    const outcome = body.reason ? `${body.status} · ${body.reason}` : body.status;
    for (const value of [event.event_id, event.order_external_id, http, outcome]) row.insertCell().textContent = value;
  }
  byId('journal-count').textContent = journal.size;
  byId('journal-empty').hidden = journal.size > 0;
}

function loadScenario() {
  const scenario = byId('scenario').value;
  const example = examples[scenario];
  byId('request-json').value = JSON.stringify(example, null, 2);
  const hint = byId('scenario-hint');
  hint.hidden = scenario !== 'repeat';
  hint.textContent = 'Для проверки повтора сначала отправьте сценарий «Полная оплата». События используют один event_id.';
  showOrder(example);
  showResult(null);
}

const submit = byId('submit-event');
byId('scenario').addEventListener('change', loadScenario);
byId('request-json').addEventListener('input', (event) => showOrder(readEvent(event.target.value)));
byId('event-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  const scenario = byId('scenario');
  const reset = byId('reset-demo');
  const field = byId('request-json');
  scenario.disabled = true;
  reset.disabled = true;
  field.readOnly = true;
  const raw = field.value;
  try {
    showResult(await send(raw, scenario.value === 'auth'));
    showOrder(readEvent(raw));
    showJournal();
  } catch {
    showResult(result(503, 'unavailable', 'web_crypto_unavailable'));
  } finally {
    submit.disabled = false;
    scenario.disabled = false;
    reset.disabled = false;
    field.readOnly = false;
  }
});

byId('reset-demo').addEventListener('click', () => {
  orders = initialOrders();
  journal.clear();
  byId('scenario').value = 'paid';
  loadScenario();
  showJournal();
});
loadScenario();
