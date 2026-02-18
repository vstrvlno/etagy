(() => {
  const SECTION_ALIASES = {
    about: ['об объекте', 'обьекте', 'об’єкті'],
    passport: ['паспорт'],
    characteristics: ['характеристики'],
    documents: ['документы']
  };

  const FIELD_PATTERNS = [
    { id: 'title', labels: ['название', 'заголовок', 'тип недвижимости'] },
    { id: 'price', labels: ['цена', 'стоимость', 'цена продажи'] },
    { id: 'address', labels: ['адрес', 'локация', 'район'] },
    { id: 'rooms', labels: ['комнат', 'количество комнат'] },
    { id: 'areaTotal', labels: ['общая площадь', 'площадь общая', 'площадь'] },
    { id: 'areaKitchen', labels: ['площадь кухни', 'кухня, м²'] },
    { id: 'floor', labels: ['этаж'] },
    { id: 'floorsTotal', labels: ['этажность', 'этажей в доме'] },
    { id: 'yearBuilt', labels: ['год постройки', 'год сдачи'] },
    { id: 'ceiling', labels: ['высота потолков', 'высота потолка'] },
    { id: 'bathroom', labels: ['санузел'] },
    { id: 'renovation', labels: ['ремонт', 'состояние'] },
    { id: 'description', labels: ['описание', 'комментарий', 'примечание'] },
    { id: 'documents', labels: ['документы', 'тип собственности', 'право собственности'] }
  ];

  const FIELD_LABELS = {
    title: 'Название',
    price: 'Цена',
    address: 'Адрес',
    rooms: 'Комнат',
    areaTotal: 'Общая площадь',
    areaKitchen: 'Площадь кухни',
    floor: 'Этаж',
    floorsTotal: 'Этажность',
    yearBuilt: 'Год постройки',
    ceiling: 'Высота потолков',
    bathroom: 'Санузел',
    renovation: 'Ремонт',
    description: 'Описание',
    documents: 'Документы'
  };

  function normalizeText(value) {
    return (value || '')
      .replace(/\s+/g, ' ')
      .replace(/\u00A0/g, ' ')
      .trim();
  }

  function normalizeComparable(value) {
    return normalizeText(value).toLowerCase();
  }

  function detectSectionName(titleText) {
    const low = normalizeComparable(titleText);
    for (const [sectionId, aliases] of Object.entries(SECTION_ALIASES)) {
      if (aliases.some((alias) => low.includes(alias))) {
        return sectionId;
      }
    }
    return 'other';
  }

  function findNearestSectionLabel(node) {
    let current = node;
    for (let depth = 0; depth < 6 && current; depth += 1) {
      const heading = current.querySelector?.('h1, h2, h3, h4, [role="heading"], .title, .section-title');
      if (heading) {
        return detectSectionName(heading.textContent || '');
      }
      current = current.parentElement;
    }
    return 'other';
  }

  function detectFieldId(label) {
    const low = normalizeComparable(label);
    for (const field of FIELD_PATTERNS) {
      if (field.labels.some((candidate) => low.includes(candidate))) {
        return field.id;
      }
    }
    return null;
  }

  function extractPairsFromDl(root) {
    const pairs = [];
    root.querySelectorAll('dl').forEach((dl) => {
      const terms = dl.querySelectorAll('dt');
      terms.forEach((dt) => {
        const dd = dt.nextElementSibling;
        if (!dd || dd.tagName.toLowerCase() !== 'dd') {
          return;
        }
        pairs.push({
          label: normalizeText(dt.textContent),
          value: normalizeText(dd.textContent),
          sourceElement: dl
        });
      });
    });
    return pairs;
  }

  function extractPairsFromTable(root) {
    const pairs = [];
    root.querySelectorAll('tr').forEach((tr) => {
      const cells = tr.querySelectorAll('th, td');
      if (cells.length < 2) {
        return;
      }
      const label = normalizeText(cells[0].textContent);
      const value = normalizeText(cells[1].textContent);
      if (!label || !value) {
        return;
      }
      pairs.push({ label, value, sourceElement: tr });
    });
    return pairs;
  }

  function extractPairsFromLabeledBlocks(root) {
    const pairs = [];
    const selectors = [
      '[data-field]',
      '.field',
      '.property',
      '.characteristic',
      '.info-row',
      '.attribute'
    ];

    root.querySelectorAll(selectors.join(',')).forEach((node) => {
      const labelNode = node.querySelector('.label, .name, .key, .title, [data-label]');
      const valueNode = node.querySelector('.value, .val, .content, .text, [data-value]');
      if (!labelNode || !valueNode) {
        return;
      }
      const label = normalizeText(labelNode.textContent);
      const value = normalizeText(valueNode.textContent);
      if (!label || !value) {
        return;
      }
      pairs.push({ label, value, sourceElement: node });
    });

    return pairs;
  }

  function getObjectId() {
    const url = new URL(window.location.href);
    const fromPath = url.pathname.match(/(\d{5,})/);
    if (fromPath) {
      return fromPath[1];
    }
    const fromQuery = url.searchParams.get('id') || url.searchParams.get('objectId');
    if (fromQuery) {
      return fromQuery;
    }
    return `${url.hostname}-${Date.now()}`;
  }

  function getPhotoUrls() {
    const urls = new Set();
    document.querySelectorAll('img').forEach((img) => {
      const src = img.currentSrc || img.src;
      if (!src) {
        return;
      }
      const low = src.toLowerCase();
      const isPhoto = /\.(jpg|jpeg|png|webp)(\?|$)/i.test(low) || low.includes('photo') || low.includes('image');
      if (!isPhoto) {
        return;
      }
      if (img.naturalWidth < 400 || img.naturalHeight < 300) {
        return;
      }
      urls.add(src);
    });
    return [...urls];
  }

  function collectData() {
    const hostname = window.location.hostname.toLowerCase();
    const isEtagi = hostname.includes('etagi');
    if (!isEtagi) {
      return {
        ok: false,
        reason: 'Расширение работает только на открытой карточке объекта в системе Этажи.'
      };
    }

    const pairSources = [
      ...extractPairsFromDl(document),
      ...extractPairsFromTable(document),
      ...extractPairsFromLabeledBlocks(document)
    ];

    const valuesByField = {};
    pairSources.forEach((pair) => {
      const fieldId = detectFieldId(pair.label);
      if (!fieldId) {
        return;
      }
      if (!valuesByField[fieldId]) {
        valuesByField[fieldId] = [];
      }
      const section = findNearestSectionLabel(pair.sourceElement);
      valuesByField[fieldId].push({
        value: pair.value,
        source: section,
        sourceLabel: FIELD_LABELS[fieldId] || fieldId,
        label: pair.label
      });
    });

    const comparison = {};
    Object.entries(valuesByField).forEach(([fieldId, candidates]) => {
      const uniqueValues = [];
      const seen = new Set();
      candidates.forEach((candidate) => {
        const key = normalizeComparable(candidate.value);
        if (!key || seen.has(key)) {
          return;
        }
        seen.add(key);
        uniqueValues.push(candidate);
      });

      const hasConflict = uniqueValues.length > 1;
      comparison[fieldId] = {
        fieldId,
        fieldName: FIELD_LABELS[fieldId] || fieldId,
        hasConflict,
        candidates: uniqueValues
      };
    });

    return {
      ok: true,
      objectId: getObjectId(),
      url: window.location.href,
      comparison,
      photoUrls: getPhotoUrls()
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'ETAGI_COLLECT_DATA') {
      sendResponse(collectData());
      return;
    }
    if (message?.type === 'ETAGI_COLLECT_PHOTOS') {
      sendResponse({ ok: true, objectId: getObjectId(), photoUrls: getPhotoUrls() });
    }
  });
})();
