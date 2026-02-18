const statusEl = document.getElementById('status');
const fieldsEl = document.getElementById('fields');
const outputEl = document.getElementById('output');
const generateBtn = document.getElementById('generateBtn');
const copyBtn = document.getElementById('copyBtn');
const saveProfileBtn = document.getElementById('saveProfileBtn');
const fillKrishaBtn = document.getElementById('fillKrishaBtn');
const downloadPhotosBtn = document.getElementById('downloadPhotosBtn');
const photoMetaEl = document.getElementById('photoMeta');

const MANUAL_FIELDS = [
  'city',
  'district',
  'residentialComplex',
  'street',
  'houseNumber',
  'rooms',
  'areaTotal',
  'areaKitchen',
  'floor',
  'floorsTotal',
  'deposit',
  'yearBuilt'
];

let collected = null;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

function escapeHtml(value) {
  return (value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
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

function getManualPayload() {
  const payload = {};
  MANUAL_FIELDS.forEach((id) => {
    const input = document.getElementById(`manual-${id}`);
    payload[id] = input?.value?.trim() || '';
  });
  return payload;
}

function setManualPayload(payload = {}) {
  MANUAL_FIELDS.forEach((id) => {
    const input = document.getElementById(`manual-${id}`);
    if (input) {
      input.value = payload[id] || '';
    }
  });
}

function renderFieldComparison(comparison) {
  fieldsEl.innerHTML = '';
  const entries = Object.values(comparison || {});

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

function buildKrishaText(selected, objectId, url) {
  const lines = [];
  const header = selected.title || `Объект ${objectId}`;
  lines.push(header);

  if (selected.price) lines.push(`Цена: ${selected.price}`);

  const core = [];
  if (selected.rooms) core.push(`${selected.rooms} комн.`);
  if (selected.areaTotal) core.push(`${selected.areaTotal} м²`);
  if (selected.floor || selected.floorsTotal) {
    core.push(`Этаж: ${selected.floor || '?'} / ${selected.floorsTotal || '?'}`);
  }
  if (core.length) lines.push(core.join(' • '));

  if (selected.address) lines.push(`Адрес: ${selected.address}`);
  if (selected.renovation) lines.push(`Ремонт: ${selected.renovation}`);
  if (selected.bathroom) lines.push(`Санузел: ${selected.bathroom}`);
  if (selected.yearBuilt) lines.push(`Год постройки: ${selected.yearBuilt}`);
  if (selected.ceiling) lines.push(`Высота потолков: ${selected.ceiling}`);
  if (selected.documents) lines.push(`Документы: ${selected.documents}`);

  lines.push('');
  lines.push(selected.description || 'Описание: добавьте сильные стороны объекта и инфраструктуру.');
  lines.push('');
  lines.push(`ID объекта в Этажах: ${objectId}`);
  lines.push(`Источник: ${url}`);

  return lines.join('\n');
}

async function loadSavedProfile() {
  const data = await chrome.storage.local.get(['krishaProfile']);
  if (data.krishaProfile) {
    setManualPayload(data.krishaProfile.manual);
  }
}

async function saveProfile() {
  if (!collected) {
    setStatus('Сначала считайте объект Этажи для сохранения профиля.', true);
    return;
  }

  const profile = {
    selected: getSelectedValues(),
    manual: getManualPayload(),
    text: outputEl.value.trim() || buildKrishaText(getSelectedValues(), collected.objectId, collected.url),
    objectId: collected.objectId,
    sourceUrl: collected.url,
    savedAt: Date.now()
  };

  await chrome.storage.local.set({ krishaProfile: profile });
  setStatus('Профиль сохранён. Теперь откройте форму Krisha.kz и нажмите автозаполнение.');
}

async function fillKrisha() {
  const data = await chrome.storage.local.get(['krishaProfile']);
  const profile = data.krishaProfile;

  if (!profile) {
    setStatus('Сначала сохраните профиль из карточки Этажи.', true);
    return;
  }

  const tab = await getActiveTab();
  const response = await chrome.tabs.sendMessage(tab.id, {
    type: 'ETAGI_FILL_KRISHA',
    payload: {
      selected: profile.selected,
      manual: profile.manual,
      text: profile.text
    }
  });

  if (!response?.ok) {
    setStatus(response?.reason || 'Не удалось автозаполнить форму Krisha.kz.', true);
    return;
  }

  setStatus(`Автозаполнение Krisha.kz: заполнено ${response.filled} из ${response.total} полей.`);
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
  } catch (_error) {
    setStatus('Откройте карточку объекта Этажи (для сбора) или форму Krisha.kz (для автозаполнения).', true);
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
      // ignore and continue
    }
  }

  setStatus(`Загружено фото: ${success} из ${collected.photoUrls.length}.`);
}

generateBtn.addEventListener('click', () => {
  if (!collected) {
    setStatus('Сначала считайте данные объекта.', true);
    return;
  }
  outputEl.value = buildKrishaText(getSelectedValues(), collected.objectId, collected.url);
  setStatus('Текст сформирован.');
});

copyBtn.addEventListener('click', () => {
  copyToClipboard().catch(() => setStatus('Не удалось скопировать текст.', true));
});

saveProfileBtn.addEventListener('click', () => {
  saveProfile().catch(() => setStatus('Не удалось сохранить профиль.', true));
});

fillKrishaBtn.addEventListener('click', () => {
  fillKrisha().catch(() => setStatus('Ошибка автозаполнения Krisha.kz.', true));
});

downloadPhotosBtn.addEventListener('click', () => {
  downloadPhotos().catch(() => setStatus('Ошибка загрузки фото.', true));
});

loadSavedProfile()
  .then(collectData)
  .catch(() => {
    setStatus('Ошибка инициализации popup.', true);
  });
