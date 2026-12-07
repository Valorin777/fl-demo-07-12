(() => {
  const maxPhotoBytes = 2 * 1024 * 1024;
  const pngMagic = '\x89PNG\r\n\x1a\n';
  const jpegMagic = '\xff\xd8\xff';
  const requests = new Map();
  let tariffs = {
    version: 1,
    plans: [
      { id: 'base', name: 'Базовый', price: 350 },
      { id: 'plus', name: 'Расширенный', price: 590 },
    ],
    addon: { id: 'priority', name: 'Приоритетный выезд', price: 2500 },
  };

  function fail(status, message, field) {
    throw Object.assign(new Error(message), { status, field });
  }

  function managerOnly(headers) {
    if (headers.Authorization !== 'Bearer demo') {
      fail(401, 'Для проверки журнала введите открытый код demo.');
    }
  }

  function calculate({ planId, area, addon }) {
    const plan = tariffs.plans.find(item => item.id === planId);
    if (!plan) fail(400, 'Выберите тариф.', 'planId');
    if (!Number.isInteger(area) || area < 1 || area > 10000) {
      fail(400, 'Введите целую площадь от 1 до 10 000 м².', 'area');
    }
    if (typeof addon !== 'boolean') fail(400, 'Укажите, нужен ли приоритетный выезд.', 'addon');
    const lines = [{ label: `${plan.name} · ${area} м² × ${plan.price} ₽`, amount: area * plan.price }];
    if (addon) lines.push({ label: tariffs.addon.name, amount: tariffs.addon.price });
    return {
      version: tariffs.version,
      planId,
      planName: plan.name,
      area,
      addon,
      lines,
      total: lines.reduce((sum, line) => sum + line.amount, 0),
    };
  }

  function imageTypeMatches(bytes, type) {
    if (type === 'image/png') return bytes.startsWith(pngMagic) && bytes.slice(12, 16) === 'IHDR';
    if (type === 'image/jpeg') return bytes.startsWith(jpegMagic) && bytes.length >= 4;
    if (type === 'image/webp') return bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
    return false;
  }

  function photoDetails(photo) {
    if (!photo) return undefined;
    const name = typeof photo.name === 'string' ? photo.name.trim() : '';
    if (!name || name.length > 150 || /[\u0000-\u001f\u007f/\\]/.test(name)) {
      fail(400, 'Имя файла должно содержать от 1 до 150 символов без пути.', 'photo');
    }
    if (typeof photo.data !== 'string') fail(400, 'Выберите изображение снова.', 'photo');
    if (photo.data.length > Math.ceil(maxPhotoBytes / 3) * 4) {
      fail(413, 'Фото должно быть не больше 2 МиБ.', 'photo');
    }
    let bytes;
    try {
      bytes = atob(photo.data);
    } catch {
      fail(415, 'Поддерживаются только файлы PNG, JPEG или WebP.', 'photo');
    }
    if (bytes.length > maxPhotoBytes) fail(413, 'Фото должно быть не больше 2 МиБ.', 'photo');
    if (btoa(bytes) !== photo.data || !imageTypeMatches(bytes, photo.type)) {
      fail(415, 'Поддерживаются только файлы PNG, JPEG или WebP.', 'photo');
    }
    return { name, type: photo.type, size: bytes.length };
  }

  function saveRequest(body, headers) {
    const { planId, area, addon, version, idempotencyKey, photo } = body;
    const photoInfo = photoDetails(photo);
    const signature = JSON.stringify([planId, area, addon, version, photoInfo, photo?.data]);
    const previous = requests.get(idempotencyKey);
    if (previous) {
      if (previous.signature !== signature) fail(409, 'Ключ уже использовался для другой заявки.');
      return { request: previous.record, duplicate: true };
    }
    if (version !== tariffs.version) fail(409, 'Тарифы обновились. Пересчитайте смету.', 'version');
    if (headers['X-Demo-Fail'] === '1') fail(503, 'Сбой тестовой отправки. Повторите попытку.');
    const record = {
      id: `ANEZA-${String(requests.size + 1).padStart(3, '0')}`,
      quote: calculate(body),
      photo: photoInfo,
      createdAt: new Date().toISOString(),
    };
    requests.set(idempotencyKey, { record, signature });
    return { request: record, duplicate: false };
  }

  function updateTariffs(body) {
    const { basePrice, plusPrice, addonPrice } = body;
    for (const [field, price] of Object.entries({ basePrice, plusPrice, addonPrice })) {
      if (!Number.isInteger(price) || price < 1 || price > 1000000) {
        fail(400, 'Укажите целую стоимость от 1 до 1 000 000 ₽.', field);
      }
    }
    tariffs = {
      version: tariffs.version + 1,
      plans: tariffs.plans.map(plan => ({ ...plan, price: plan.id === 'base' ? basePrice : plusPrice })),
      addon: { ...tariffs.addon, price: addonPrice },
    };
    return tariffs;
  }

  window.anezaDemoApi = async (path, { method = 'GET', body = {}, headers = {} } = {}) => {
    switch (`${method} ${path}`) {
      case 'GET /api/tariffs': return tariffs;
      case 'POST /api/quote': return calculate(body);
      case 'POST /api/requests': return saveRequest(body, headers);
      case 'GET /api/requests':
        managerOnly(headers);
        return { requests: [...requests.values()].map(({ record }) => record) };
      case 'PUT /api/tariffs':
        managerOnly(headers);
        return updateTariffs(body);
      default: fail(404, 'Раздел демонстрации недоступен.');
    }
  };
})();
