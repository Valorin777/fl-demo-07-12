(() => {
  const form = document.getElementById('calc-form');
  if (!form) return;

  const summary = document.getElementById('error-summary');
  const errorList = document.getElementById('error-list');
  const success = document.getElementById('calc-success');
  const route = document.getElementById('summary-route');
  const cargo = document.getElementById('summary-cargo');
  const fields = Object.fromEntries(['from', 'to', 'weight', 'length', 'width', 'height']
    .map(id => [id, document.getElementById(id)]));
  const quantities = {
    weight: 'Укажите вес больше нуля в килограммах.',
    length: 'Укажите длину больше нуля в сантиметрах.',
    width: 'Укажите ширину больше нуля в сантиметрах.',
    height: 'Укажите высоту больше нуля в сантиметрах.',
  };
  const decimal = /^(?:[0-9]+(?:[.,][0-9]+)?|[.,][0-9]+)$/;

  function cityKey(text) {
    return text.normalize('NFKC').replace(/\s+/gu, ' ').toLocaleLowerCase('ru').replaceAll('ё', 'е');
  }

  function positiveDecimal(value) {
    if (!decimal.test(value)) return false;
    const amount = Number(value.replace(',', '.'));
    return Number.isFinite(amount) && amount > 0;
  }

  function displayDecimal(value) {
    return value.replace(/^([.,])/, '0$1').replace('.', ',');
  }

  function updateErrors(errors) {
    const links = [];
    for (const [id, field] of Object.entries(fields)) {
      const message = errors[id];
      const inline = document.getElementById(`${id}-error`);
      if (inline) {
        inline.textContent = message ?? '';
        inline.hidden = !message;
      }
      if (!message) {
        field.removeAttribute('aria-invalid');
        continue;
      }
      field.setAttribute('aria-invalid', 'true');
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${id}`;
      link.textContent = message;
      link.addEventListener('click', event => {
        event.preventDefault();
        field.focus();
      });
      item.append(link);
      links.push(item);
    }
    errorList.replaceChildren(...links);
    summary.hidden = links.length === 0;
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const values = Object.fromEntries(Object.entries(fields).map(([id, field]) => [id, field.value.trim()]));
    const errors = {};
    if (!values.from) errors.from = 'Укажите город отправления.';
    if (!values.to) {
      errors.to = 'Укажите город назначения.';
    } else if (values.from && cityKey(values.from) === cityKey(values.to)) {
      errors.to = 'Укажите город назначения, отличный от города отправления.';
    }
    for (const [id, message] of Object.entries(quantities)) {
      if (!positiveDecimal(values[id])) errors[id] = message;
    }
    updateErrors(errors);
    if (Object.keys(errors).length) {
      success.hidden = true;
      summary.focus();
      return;
    }
    route.textContent = `${values.from} → ${values.to}`;
    const dimensions = [values.length, values.width, values.height].map(displayDecimal).join(' × ');
    cargo.textContent = `${displayDecimal(values.weight)} кг · ${dimensions} см`;
    success.hidden = false;
    success.focus();
  });

  form.addEventListener('input', () => {
    success.hidden = true;
  });
  document.getElementById('edit-details').addEventListener('click', event => {
    event.preventDefault();
    success.hidden = true;
    fields.from.focus();
  });
})();
