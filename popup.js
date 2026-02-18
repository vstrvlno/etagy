const statusEl = document.getElementById('status');
const fieldsEl = document.getElementById('fields');
const outputEl = document.getElementById('output');
const generateBtn = document.getElementById('generateBtn');
const copyBtn = document.getElementById('copyBtn');
const downloadPhotosBtn = document.getElementById('downloadPhotosBtn');
const photoMetaEl = document.getElementById('photoMeta');

let collected = null;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderFieldComparison(comparison) {
  fieldsEl.innerHTML = '';
  const entries = Object.values(comparison);

  if (!entries.length) {
    fieldsEl.innerHTML = '<p class="muted">Не удалось найти поля. Проверьте, что карточка объекта открыта полностью.</p>';
    return;
  }

  entries.forEach((field, index) => {
    const fieldNode = document.createElement('div');
    fieldNode.className = `field ${field.hasConflict ? 'conflict' : ''}`;

    const badgeClass = field.hasConflict ? 'badge warn' : 'badge';
    const badgeText = field.hasConflict ? 'Есть расхождения' : 'Совпадает';

    const optionsHtml = field.candidates
      .map((candidate, cIdx) => {
        const checked = cIdx === 0 ? 'checked' : '';
        const value = escapeHtml(candidate.value);
        const source = escapeHtml(candidate.source);
        return `
          <label class="option">
            <input type="radio" name="field-${field.fieldId}" value="${value}" ${checked} data-field-id="${field.fieldId}">
            ${value}
            <small>Источник: ${source}</small>
          </label>
        `;
      })
      .join('');

    fieldNode.innerHTML = `
      <div class="field-name">
        <span>${index + 1}. ${escapeHtml(field.fieldName)}</span>
        <span class="${badgeClass}">${badgeText}</span>
      </div>
      ${optionsHtml}
    `;

    fieldsEl.appendChild(fieldNode);
  });
}

function getSelectedValues() {
  const selected = {};
  const radioNodes = fieldsEl.querySelectorAll('input[type="radio"]:checked');
  radioNodes.forEach((node) => {
    const fieldId = node.getAttribute('data-field-id');
    selected[fieldId] = node.value;
  });
  return selected;
}

function buildKrishaText(selected, objectId, url) {
  const lines = [];
  const header = selected.title || `Объект ${objectId}`;
  lines.push(`${header}`);

  if (selected.price) {
    lines.push(`Цена: ${selected.price}`);
  }

  const core = [];
  if (selected.rooms) core.push(`${selected.rooms} комн.`);
  if (selected.areaTotal) core.push(`${selected.areaTotal} м²`);
  if (selected.floor || selected.floorsTotal) {
    core.push(`Этаж: ${selected.floor || '?'} / ${selected.floorsTotal || '?'}`);
  }
  if (core.length) {
    lines.push(core.join(' • '));
  }

  if (selected.address) lines.push(`Адрес: ${selected.address}`);
  if (selected.renovation) lines.push(`Ремонт: ${selected.renovation}`);
  if (selected.bathroom) lines.push(`Санузел: ${selected.bathroom}`);
  if (selected.yearBuilt) lines.push(`Год постройки: ${selected.yearBuilt}`);
  if (selected.ceiling) lines.push(`Высота потолков: ${selected.ceiling}`);
  if (selected.documents) lines.push(`Документы: ${selected.documents}`);

  lines.push('');
  if (selected.description) {
    lines.push(selected.description);
  } else {
    lines.push('Описание: добавьте сильные стороны объекта и инфраструктуру.');
  }

  lines.push('');
  lines.push(`ID объекта в Этажах: ${objectId}`);
  lines.push(`Источник: ${url}`);

  return lines.join('\n');
}

async function collectData() {
  try {
    const tab = await getActiveTab();
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'ETAGI_COLLECT_DATA' });
    if (!response?.ok) {
      setStatus(response?.reason || 'Не удалось считать данные со страницы.', true);
      return;
    }

    collected = response;
    renderFieldComparison(response.comparison);
    const conflictCount = Object.values(response.comparison).filter((f) => f.hasConflict).length;
    setStatus(`Объект: ${response.objectId}. Полей с расхождениями: ${conflictCount}.`);
    photoMetaEl.textContent = `Найдено фото: ${response.photoUrls.length}. Папка загрузки: ${response.objectId}/`;
  } catch (error) {
    setStatus('Откройте карточку объекта Этажи и обновите страницу.', true);
  }
}

async function copyToClipboard() {
  if (!outputEl.value.trim()) {
    setStatus('Сначала сформируйте текст.', true);
    return;
  }
  await navigator.clipboard.writeText(outputEl.value);
  setStatus('Текст скопирован в буфер обмена.');
}

async function downloadPhotos() {
  if (!collected?.photoUrls?.length) {
    setStatus('Фото не найдены для скачивания.', true);
    return;
  }

  const objectId = collected.objectId || 'etagi-object';
  let success = 0;

  for (let i = 0; i < collected.photoUrls.length; i += 1) {
    const photoUrl = collected.photoUrls[i];
    const extensionMatch = photoUrl.match(/\.(jpg|jpeg|png|webp)(\?|$)/i);
    const ext = extensionMatch ? extensionMatch[1].toLowerCase() : 'jpg';
    const fileName = `${objectId}/photo_${String(i + 1).padStart(2, '0')}.${ext}`;

    try {
      await chrome.downloads.download({
        url: photoUrl,
        filename: fileName,
        saveAs: false,
        conflictAction: 'uniquify'
      });
      success += 1;
    } catch (_error) {
      // Ignore single-photo errors to continue queue.
    }
  }

  setStatus(`Загружено фото: ${success} из ${collected.photoUrls.length}.`);
}

generateBtn.addEventListener('click', () => {
  if (!collected) {
    setStatus('Сначала считайте данные объекта.', true);
    return;
  }
  const selected = getSelectedValues();
  outputEl.value = buildKrishaText(selected, collected.objectId, collected.url);
  setStatus('Текст сформирован. Проверьте перед публикацией.');
});

copyBtn.addEventListener('click', () => {
  copyToClipboard().catch(() => {
    setStatus('Не удалось скопировать текст.', true);
  });
});

downloadPhotosBtn.addEventListener('click', () => {
  downloadPhotos().catch(() => {
    setStatus('Ошибка загрузки фото.', true);
  });
});

collectData();
