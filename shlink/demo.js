const byId = (id) => document.getElementById(id);
const state = { links: new Map(), rows: 0, repeated: 0, invalid: 0, backup: null, attachment: null, lastVisited: null, loading: false };

function parseCsv(input) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(value);
      value = '';
    } else if (character === '\n' && !quoted) {
      if (row.length || value) rows.push([...row, value]);
      row = [];
      value = '';
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error('В CSV осталась незакрытая кавычка.');
  if (row.length || value) rows.push([...row, value]);
  return rows;
}

function validDestination(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function status(message, error = false) {
  const element = byId('demo-status');
  element.textContent = message;
  element.classList.toggle('error', error);
}

function visitCount(links) {
  return [...links.values()].reduce((total, link) => total + link.visits, 0);
}

function render() {
  const selected = byId('short-link');
  byId('rows-count').textContent = state.rows;
  byId('links-count').textContent = state.links.size;
  byId('skipped-count').textContent = state.repeated + state.invalid;
  byId('visits-count').textContent = visitCount(state.links);
  byId('import-csv').disabled = state.loading || Boolean(state.rows);
  selected.disabled = !state.links.size;
  byId('test-redirect').disabled = !state.links.has(selected.value);
  byId('make-backup').disabled = !state.links.size;
  byId('clear-store').disabled = !state.backup || !state.links.size;
  byId('restore-backup').disabled = !state.backup || Boolean(state.links.size);
  const link = state.links.get(state.lastVisited);
  byId('demo-destination').hidden = !link;
  if (link) {
    byId('redirect-slug').textContent = `/${link.slug}`;
    byId('redirect-url').textContent = link.target;
    byId('redirect-name').textContent = link.title;
    byId('redirect-tags').textContent = link.tags.join(', ') || 'Без меток';
  }
}

byId('import-csv').addEventListener('click', async () => {
  state.loading = true;
  status('Загружаем учебный файл.');
  render();
  try {
    const response = await fetch('./links.csv');
    if (!response.ok) throw new Error('Учебный CSV не загрузился. Повторите импорт.');
    const [head, ...rows] = parseCsv(await response.text());
    if (head?.join(',') !== 'slug,long_url,title,tags' || !rows.length) {
      throw new Error('Проверьте заголовок и строки учебного CSV.');
    }
    const links = new Map();
    let repeated = 0;
    let invalid = 0;
    for (const row of rows) {
      const [slug, target, title, tags] = row;
      if (row.length !== 4 || !/^[a-z0-9-]+$/i.test(slug) || !validDestination(target)) {
        invalid += 1;
      } else if (links.has(slug)) {
        repeated += 1;
      } else {
        links.set(slug, { slug, target, title, tags: tags.split('|').filter(Boolean), visits: 0 });
      }
    }
    Object.assign(state, { links, repeated, invalid, rows: rows.length });
    status(`Импортировано ${links.size}. Повторяющихся коротких имён ${repeated}, некорректных адресов ${invalid}.`);
  } catch (error) {
    status(error instanceof TypeError ? 'Учебный CSV не загрузился. Повторите импорт.' : error.message, true);
  } finally {
    state.loading = false;
    render();
  }
});

byId('short-link').addEventListener('change', render);
byId('test-redirect').addEventListener('click', () => {
  const link = state.links.get(byId('short-link').value);
  if (!link) return;
  link.visits += 1;
  state.lastVisited = link.slug;
  status(`Переход по /${link.slug} записан. Проверьте адрес назначения и метки ниже.`);
  render();
});

byId('make-backup').addEventListener('click', () => {
  state.backup = { format: 1, links: structuredClone([...state.links.values()]), lastVisited: state.lastVisited };
  const json = JSON.stringify(state.backup, null, 2);
  if (state.attachment) URL.revokeObjectURL(state.attachment);
  state.attachment = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const download = byId('download-backup');
  download.href = state.attachment;
  download.hidden = false;
  status(`Копия готова. В ней ${state.links.size} ссылок и ${visitCount(state.links)} тестовых переходов.`);
  render();
});

byId('clear-store').addEventListener('click', () => {
  state.links.clear();
  state.lastVisited = null;
  status('Демобаза очищена. Ссылок и переходов 0. Копия готова к восстановлению.');
  render();
});

byId('restore-backup').addEventListener('click', () => {
  const links = structuredClone(state.backup.links);
  state.links = new Map(links.map((link) => [link.slug, link]));
  state.lastVisited = state.backup.lastVisited;
  const visits = visitCount(state.links);
  status(`Восстановлено ${state.links.size} ссылок, сохранено тестовых переходов: ${visits}. Адреса, заголовки и метки совпадают с копией.`);
  render();
});
