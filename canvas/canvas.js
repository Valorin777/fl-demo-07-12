const storageKey = 'fl-demo-07-12.canvas.v1';
const maximumStrokes = 120;
const maximumPoints = 640;
const canvas = document.querySelector('#drawing');
const painter = canvas.getContext('2d');
const state = { strokes: [], draft: null, saved: null, cssWidth: 0, cssHeight: 0, scale: 1 };
const elements = Object.fromEntries([
  'sample', 'undo', 'clear', 'save', 'load', 'fail-save', 'stroke-count', 'saved-count', 'screen-scale', 'message',
].map(id => [id, document.getElementById(id)]));

function announce(text, failed = false) {
  elements.message.textContent = text;
  elements.message.classList.toggle('error', failed);
}

function updateControls() {
  const count = state.strokes.length;
  elements['stroke-count'].textContent = count;
  elements['saved-count'].textContent = state.saved?.length ?? '0';
  elements['screen-scale'].textContent = `${state.scale}×`;
  elements.sample.disabled = count >= maximumStrokes;
  elements.undo.disabled = count === 0;
  elements.clear.disabled = count === 0;
  elements.load.disabled = state.saved === null;
}

function drawStroke(stroke) {
  const [first, ...rest] = stroke;
  const x = first[0] * state.cssWidth;
  const y = first[1] * state.cssHeight;
  painter.beginPath();
  if (rest.length === 0) {
    painter.arc(x, y, 2, 0, Math.PI * 2);
    painter.fill();
    return;
  }
  painter.moveTo(x, y);
  for (const [nextX, nextY] of rest) painter.lineTo(nextX * state.cssWidth, nextY * state.cssHeight);
  painter.stroke();
}

function render() {
  if (painter && state.cssWidth > 0) {
    painter.clearRect(0, 0, state.cssWidth, state.cssHeight);
    painter.lineWidth = 3.5;
    painter.lineCap = 'round';
    painter.lineJoin = 'round';
    painter.fillStyle = '#176f64';
    painter.strokeStyle = '#176f64';
    for (const stroke of state.strokes) drawStroke(stroke);
    if (state.draft) drawStroke(state.draft.points);
  }
  updateControls();
}

function resizeCanvas() {
  const cssWidth = canvas.clientWidth;
  const cssHeight = canvas.clientHeight;
  if (!cssWidth || !cssHeight || !painter) return;
  state.cssWidth = cssWidth;
  state.cssHeight = cssHeight;
  state.scale = window.devicePixelRatio || 1;
  const width = Math.round(cssWidth * state.scale);
  const height = Math.round(cssHeight * state.scale);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  painter.setTransform(width / cssWidth, 0, 0, height / cssHeight, 0, 0);
  render();
}

function position(event) {
  const bounds = canvas.getBoundingClientRect();
  const relative = (value, start, extent) => Number(Math.min(1, Math.max(0, (value - start) / extent)).toFixed(4));
  return [
    relative(event.clientX, bounds.left + canvas.clientLeft, state.cssWidth),
    relative(event.clientY, bounds.top + canvas.clientTop, state.cssHeight),
  ];
}

canvas.addEventListener('pointerdown', event => {
  if (!painter || !event.isPrimary || event.button !== 0 || state.draft) return;
  if (state.strokes.length >= maximumStrokes) {
    announce('Холст заполнен. Отмените штрих или очистите холст.', true);
    return;
  }
  state.draft = { pointerId: event.pointerId, points: [position(event)] };
  canvas.setPointerCapture(event.pointerId);
  render();
});
canvas.addEventListener('pointermove', event => {
  const stroke = state.draft;
  if (!stroke || stroke.pointerId !== event.pointerId || stroke.points.length >= maximumPoints) return;
  stroke.points.push(position(event));
  render();
});
canvas.addEventListener('pointerup', event => {
  if (state.draft?.pointerId !== event.pointerId) return;
  state.strokes.push(state.draft.points);
  state.draft = null;
  render();
});
for (const name of ['pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(name, event => {
    if (state.draft?.pointerId !== event.pointerId) return;
    state.draft = null;
    render();
  });
}

function validSnapshot(record) {
  return record?.version === 1 && Array.isArray(record.strokes) && record.strokes.length <= maximumStrokes
    && record.strokes.every(stroke => Array.isArray(stroke) && stroke.length > 0 && stroke.length <= maximumPoints
      && stroke.every(point => Array.isArray(point) && point.length === 2
        && point.every(value => Number.isFinite(value) && value >= 0 && value <= 1)));
}

try {
  const encoded = localStorage.getItem(storageKey);
  if (encoded) {
    const record = JSON.parse(encoded);
    if (!validSnapshot(record)) throw new Error('Invalid snapshot');
    state.saved = record.strokes;
    announce('Найден снимок. Нажмите «Загрузить снимок», чтобы восстановить его.');
  }
} catch {
  announce('Сохранённый снимок прочитать не удалось. Можно продолжить рисование.', true);
}

elements.sample.addEventListener('click', () => {
  const offset = (state.strokes.length % 6) * .065;
  state.strokes.push([[.15, .55 + offset], [.3, .45 + offset], [.45, .57 + offset], [.7, .33 + offset], [.84, .38 + offset]]);
  render();
});
elements.undo.addEventListener('click', () => {
  state.strokes.pop();
  render();
});
elements.clear.addEventListener('click', () => {
  state.strokes = [];
  render();
  announce('Холст очищен. Сохранённый снимок остаётся доступен.');
});
elements.save.addEventListener('click', () => {
  if (elements['fail-save'].checked) {
    announce('Сбой сохранения. Предыдущий снимок сохранился.', true);
    return;
  }
  const record = { version: 1, strokes: state.strokes.slice() };
  try {
    localStorage.setItem(storageKey, JSON.stringify(record));
    state.saved = record.strokes;
    announce('Снимок сохранён в этом браузере.');
  } catch {
    announce('Снимок сохранить не удалось. Ранее сохранённое состояние доступно для загрузки.', true);
  }
  updateControls();
});
elements.load.addEventListener('click', () => {
  if (state.saved === null) return;
  state.strokes = state.saved.slice();
  render();
  announce('Снимок восстановлен.');
});

new ResizeObserver(resizeCanvas).observe(canvas);
window.addEventListener('resize', resizeCanvas);
resizeCanvas();
render();
