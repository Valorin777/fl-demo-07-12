(() => {
  const { it, rus } = window.photoFixture;
  const byId = id => document.getElementById(id);
  const form = byId('match-form');
  const thresholdInput = byId('threshold');
  const filter = byId('status-filter');
  const list = byId('match-rows');
  const candidateSelect = byId('candidate-select');
  const download = byId('report-download');
  const labels = { EXACT: 'Точное', REVIEW: 'Проверка', NO_MATCH: 'Без пары' };
  const counts = { EXACT: byId('count-exact'), REVIEW: byId('count-review'), NO_MATCH: byId('count-no-match') };
  const methods = { bytes: 'Совпали байты', pixels: 'Совпали нормализованные пиксели', phash: 'Сходство по pHash' };
  let threshold;
  let results = [];
  let current;

  function hamming(left, right) {
    let bits = BigInt(`0x${left}`) ^ BigInt(`0x${right}`);
    let distance = 0;
    while (bits !== 0n) {
      bits &= bits - 1n;
      distance += 1;
    }
    return distance;
  }

  function comparePhotos(target, source) {
    const pairs = target.photos.flatMap(a => source.photos.map(b => [a, b]));
    if (pairs.some(([a, b]) => a.raw === b.raw)) return { source, method: 'bytes', distance: 0 };
    if (pairs.some(([a, b]) => a.pixels === b.pixels)) return { source, method: 'pixels', distance: 0 };
    if (!pairs.length) return null;
    const distance = Math.min(...pairs.map(([a, b]) => hamming(a.phash, b.phash)));
    return { source, method: 'phash', distance };
  }

  function match(target) {
    const compared = it.map(source => comparePhotos(target, source)).filter(Boolean);
    const exact = compared.filter(row => row.method !== 'phash');
    const similar = compared.filter(row => row.method === 'phash' && row.distance <= threshold)
      .sort((a, b) => a.distance - b.distance || a.source.row - b.source.row);
    const candidates = exact.length ? exact : similar;
    const result = (status, reason, field = null) => ({ target, status, reason, field, candidates });
    if (!target.photoCount) return result('NO_MATCH', 'На строке RUS нет привязанного фото.');
    if (target.photoCount > 1) return result('REVIEW', 'На строке RUS несколько фото. Требуется выбрать нужное.');
    if (!target.photos.length) return result('REVIEW', 'Фото RUS не декодируется.');
    if (exact.length > 1) return result('REVIEW', 'Фото совпало с несколькими строками IT.');
    if (!exact.length && similar.length > 1) return result('REVIEW', 'У нескольких товаров IT близкие pHash.');
    if (!exact.length && similar.length) return result('REVIEW', 'Найден кандидат по pHash. Сходство требует проверки.');
    if (!exact.length) return result('NO_MATCH', 'Ни один кандидат не достиг выбранного порога.');
    const [{ source, method }] = exact;
    if (source.photoCount > 1) return result('REVIEW', 'На совпавшей строке IT несколько фото.');
    if (!target.id?.trim() || !source.id?.trim()) return result('REVIEW', 'В одной из двух строк нет идентификатора.');
    if (target.field != null && target.field !== '') return result('REVIEW', 'Целевая ячейка RUS уже заполнена.');
    if (!source.field?.trim()) return result('REVIEW', 'В строке IT нет значения для переноса.');
    return result('EXACT', `${methods[method]} фото.`, source.field);
  }

  function paintPhoto(side, product) {
    const image = byId(`${side}-photo`);
    const placeholder = byId(`${side}-placeholder`);
    const caption = byId(`${side}-caption`);
    const photo = product?.photos[0];
    image.hidden = !photo;
    placeholder.hidden = Boolean(photo);
    caption.textContent = product ? `${product.id}, строка ${product.row}` : side.toUpperCase();
    if (photo) image.src = photo.asset;
    else image.removeAttribute('src');
  }

  function paintCandidate() {
    const source = it.find(product => String(product.row) === candidateSelect.value);
    paintPhoto('it', source);
    const match = source ? comparePhotos(current.target, source) : null;
    const hint = byId('candidate-method');
    hint.textContent = match?.method === 'phash'
      ? `${methods[match.method]}, расстояние ${match.distance} из 64 бит.`
      : match ? `${methods[match.method]} фото.` : '';
  }

  function appendOptions(label, products) {
    if (!products.length) return;
    const group = document.createElement('optgroup');
    group.label = label;
    for (const product of products) group.append(new Option(`${product.id}, строка ${product.row}`, String(product.row)));
    candidateSelect.append(group);
  }

  function selectResult(result) {
    current = result;
    byId('row-detail').hidden = !result;
    for (const button of list.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.row) === current?.target.row));
    }
    if (!result) return;
    byId('detail-heading').textContent = `${result.target.id}, строка ${result.target.row}`;
    byId('detail-reason').textContent = result.reason;
    paintPhoto('rus', result.target);
    const candidates = result.candidates.map(item => item.source);
    const other = it.filter(product => !candidates.includes(product));
    candidateSelect.replaceChildren(new Option('Выберите строку IT', ''));
    appendOptions('Кандидаты', candidates);
    appendOptions('Остальные строки IT', other);
    candidateSelect.value = candidates.length ? String(candidates[0].row) : '';
    paintCandidate();
    const field = byId('detail-field');
    field.hidden = !result.field;
    field.textContent = result.field ? `В ячейку C${result.target.row} переносится ${result.field}.` : '';
  }

  function renderRows() {
    const visible = filter.value === 'all' ? results : results.filter(row => row.status === filter.value);
    const previous = current?.target.row;
    list.replaceChildren();
    for (const row of visible) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const key = document.createElement('span');
      const status = document.createElement('span');
      key.textContent = row.target.id;
      status.textContent = labels[row.status];
      button.type = 'button';
      button.dataset.row = row.target.row;
      button.append(key, status);
      button.addEventListener('click', () => selectResult(row));
      item.append(button);
      list.append(item);
    }
    if (!visible.length) {
      const empty = document.createElement('li');
      empty.textContent = 'Для этого фильтра нет строк.';
      list.append(empty);
    }
    selectResult(visible.find(row => row.target.row === previous) ?? visible[0]);
  }

  function runMatch() {
    threshold = thresholdInput.valueAsNumber;
    results = rus.map(match);
    for (const [status, target] of Object.entries(counts)) {
      target.textContent = results.filter(row => row.status === status).length;
    }
    byId('run-status').textContent = `Проверено ${results.length} строк при пороге ${threshold} из 64 бит.`;
    download.disabled = false;
    renderRows();
  }

  form.addEventListener('submit', event => { event.preventDefault(); runMatch(); });
  filter.addEventListener('change', renderRows);
  candidateSelect.addEventListener('change', paintCandidate);
  download.addEventListener('click', () => {
    const payload = {
      scope: 'synthetic fixture', threshold_bits: threshold,
      counts: Object.fromEntries(Object.entries(counts).map(([status, value]) => [status, Number(value.textContent)])),
      rows: results.map(({ target, status, reason, field, candidates }) => ({
        rus_row: target.row, rus_id: target.id, status, reason, proposed_value: field,
        candidates: candidates.map(({ source, method, distance }) => ({ it_row: source.row, it_id: source.id, method, distance })),
      })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `photo-match-${threshold}-bits.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  runMatch();
})();
