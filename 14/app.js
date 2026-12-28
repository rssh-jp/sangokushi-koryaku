'use strict';

function matchesOfficer(officer, conditions) {
  const active = conditions
    .map(({ field, value }) => ({ field, value: value.trim() }))
    .filter(({ value }) => value !== '');

  return active.length === 0 || active.some(({ field, value }) => {
    if (field === '') {
      return Object.values(officer).some(item => String(item).includes(value));
    }
    return String(officer[field] ?? '').includes(value);
  });
}

const statFields = ['統率', '武力', '知力', '政治', '魅力'];
const traitFields = ['個性1', '個性2', '個性3', '個性4', '個性5'];
const formationDetailFields = ['機動', '攻軍', '防御', '攻城', '破城', '弓', '一騎', '戦法発動', '強化戦法', 'ダメージ戦法', '攻城戦'];
const referenceAliases = {
  個性: { 諫止: '諌止', 地利: '地理' },
  戦法: { 虛誘掩殺: '虚誘掩殺' },
};
const textCollator = new Intl.Collator('ja');

function sortOfficers(officers, field, direction) {
  const valuesFor = officer => field === '個性'
    ? traitFields.map(key => officer[key] || '').filter(Boolean)
    : [officer[field] || ''];

  return [...officers].sort((left, right) => {
    const a = valuesFor(left);
    const b = valuesFor(right);
    const aEmpty = a.length === 0 || a[0] === '';
    const bEmpty = b.length === 0 || b[0] === '';
    if (aEmpty || bEmpty) return Number(aEmpty) - Number(bEmpty);

    let comparison = 0;
    if (statFields.includes(field)) {
      comparison = Number(a[0]) - Number(b[0]);
    } else {
      for (let index = 0; index < Math.min(a.length, b.length); index++) {
        comparison = textCollator.compare(a[index], b[index]);
        if (comparison !== 0) break;
      }
      if (comparison === 0) comparison = a.length - b.length;
    }
    return direction === 'ascending' ? comparison : -comparison;
  });
}

function changeSort(state, field) {
  const direction = state.field === field && state.direction === 'descending'
    ? 'ascending'
    : 'descending';
  return { field, direction, officers: sortOfficers(state.officers, field, direction) };
}

function restoreOfficerOrder(officers, names) {
  const byName = new Map(officers.map(officer => [officer.name, officer]));
  if (!Array.isArray(names) || names.length !== officers.length || byName.size !== officers.length
      || new Set(names).size !== names.length || names.some(name => !byName.has(name))) {
    throw new Error('一覧の並び順が現在の武将データと一致しません。');
  }
  return names.map(name => byName.get(name));
}

function findDetailOfficer(officers, hash) {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const entries = [...params.entries()];
  if (entries.length !== 1 || entries[0][0] !== 'officer' || !entries[0][1]) {
    throw new Error('武将の指定がありません。');
  }
  const matches = officers.filter(officer => officer.name === entries[0][1]);
  if (matches.length !== 1) {
    throw new Error(matches.length ? '同名の武将を特定できません。' : '指定された武将が見つかりません。');
  }
  return matches[0];
}

function getDetailSections(fields) {
  const numbered = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);
  const sections = [
    { title: '基本情報', entries: [
      ['読み', ['読み']], ['カテゴリ', ['category']], ['性別', ['性別']],
      ['生年', ['生年']], ['没年', ['没年']], ['寿命', ['寿命']],
    ] },
    { title: '能力', entries: statFields.map(field => [field, [field]]) },
    { title: '個性・方針', entries: [
      ['個性', traitFields], ['主義', ['主義']], ['政策', ['政策']],
    ] },
    { title: '戦法・陣形', entries: [
      ['戦法', numbered('戦法', 5)], ['陣形', numbered('陣形', 5)],
    ] },
    { title: '人物関係', wide: true, entries: [
      ['父親', ['父親']], ['母親', ['母親']], ['配偶者', ['配偶者']],
      ['義兄弟', numbered('義兄弟', 2)], ['親愛武将', numbered('親愛武将', 8)],
      ['嫌悪武将', numbered('嫌悪武将', 7)],
    ] },
    { title: '説明', wide: true, entries: [
      ['説明', ['説明']],
    ] },
  ];
  const covered = new Set(['name', 'detail_url', ...sections.flatMap(section => section.entries.flatMap(([, keys]) => keys))]);
  const extras = fields.filter(field => !covered.has(field));
  if (extras.length) {
    sections.push({ title: 'その他', wide: true, entries: extras.map(field => [field, [field]]) });
  }
  return sections;
}

function getReferenceInfo(details, field, value) {
  const match = /^(個性|戦法|陣形)[1-5]$/.exec(field);
  if (!match || !value) return null;
  const type = match[1];
  const name = referenceAliases[type]?.[value] || value;
  const collection = details[type];
  if (!Object.hasOwn(collection, name)) {
    return { title: value, entries: [['', '詳細情報は登録されていません。']] };
  }
  const item = collection[name];
  if (type === '個性') return { title: value, entries: [['説明', item['説明']]] };
  if (type === '戦法') return { title: item['戦法(条件)'], entries: [['依存・効果', item['依存・効果']]] };
  return {
    title: value,
    entries: formationDetailFields.map(key => [key, item[key] || '—']),
  };
}

async function decryptOfficers(payload) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto APIを利用できません。');
  }
  const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', decode(payload.key), 'AES-GCM', false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(payload.iv) },
    key,
    decode(payload.ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

if (typeof module !== 'undefined') {
  module.exports = {
    matchesOfficer, sortOfficers, changeSort, restoreOfficerOrder, findDetailOfficer,
    getDetailSections, getReferenceInfo, decryptOfficers,
  };
}

if (typeof document !== 'undefined') {
  const listHeader = document.getElementById('list-header');
  const listPage = document.getElementById('list-page');
  const detailPage = document.getElementById('detail-page');
  const detailError = document.getElementById('detail-error');
  const detailTitle = document.getElementById('detail-title');
  const backToList = document.getElementById('back-to-list');
  const resultsList = document.getElementById('results-list');
  const tableContainer = document.getElementById('results-table-container');
  const tableHeader = tableContainer.querySelector('thead');
  const resultCount = document.getElementById('result-count');
  const errorMessage = document.getElementById('error-message');
  const emptyMessage = document.getElementById('empty-message');
  const allFields = document.getElementById('all-fields');
  const filters = document.getElementById('filters');
  const detailContent = document.getElementById('detail-content');
  const tooltip = document.getElementById('detail-tooltip');

  async function initialize() {
    function setPageVisibility(isDetail) {
      listHeader.hidden = isDetail;
      listPage.hidden = isDetail;
      detailPage.hidden = !isDetail;
    }

    setPageVisibility(Boolean(location.hash));
    let officers;
    try {
      officers = await decryptOfficers(globalThis.OFFICERS_ENCRYPTED);
      if (!Array.isArray(officers) || officers.length === 0) {
        throw new Error('武将データが空または不正です。');
      }
    } catch (error) {
      console.error('武将データの読み込みに失敗しました。', error);
      errorMessage.textContent = '武将データを読み込めませんでした。データファイルとブラウザーの対応状況を確認してください。';
      errorMessage.hidden = false;
      detailError.textContent = errorMessage.textContent;
      detailError.hidden = false;
      resultCount.textContent = '';
      return;
    }

    let details;
    try {
      details = await decryptOfficers(globalThis.DETAILS_ENCRYPTED);
      if (!details || !['個性', '戦法', '陣形'].every(key => details[key] && typeof details[key] === 'object')) {
        throw new Error('詳細データの形式が不正です。');
      }
    } catch (error) {
      console.error('項目の詳細データの読み込みに失敗しました。', error);
      errorMessage.textContent = '個性・戦法・陣形の詳細情報を読み込めませんでした。武将検索は利用できます。';
      errorMessage.hidden = false;
    }

    const fields = Object.keys(officers[0]);
    const labels = { name: '名前', category: 'カテゴリ', detail_url: '詳細URL' };
    const labelFor = field => labels[field] || field;
    let sortState = {
      field: '読み',
      direction: 'ascending',
      officers: sortOfficers(officers, '読み', 'ascending'),
    };
    let activeTrigger = null;
    let tooltipPinned = false;
    let hideTimer;

    function hideTooltip() {
      clearTimeout(hideTimer);
      if (activeTrigger) activeTrigger.removeAttribute('aria-describedby');
      activeTrigger = null;
      tooltipPinned = false;
      tooltip.hidden = true;
    }

    function positionTooltip() {
      if (!activeTrigger || tooltip.hidden) return;
      const anchor = activeTrigger.getBoundingClientRect();
      const bounds = {
        left: 8,
        right: window.innerWidth - 8,
        top: 8,
        bottom: window.innerHeight - 8,
      };
      tooltip.style.maxWidth = `${Math.max(0, bounds.right - bounds.left)}px`;
      tooltip.style.maxHeight = `min(60dvh, 430px, ${Math.max(0, bounds.bottom - bounds.top)}px)`;
      const box = tooltip.getBoundingClientRect();
      const left = Math.max(bounds.left, Math.min(anchor.left, bounds.right - box.width));
      const below = anchor.bottom + 8;
      const top = below + box.height <= bounds.bottom
        ? below
        : Math.max(bounds.top, Math.min(anchor.top - box.height - 8, bounds.bottom - box.height));
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    }

    function showTooltip(trigger, info) {
      clearTimeout(hideTimer);
      if (activeTrigger !== trigger) {
        if (activeTrigger) activeTrigger.removeAttribute('aria-describedby');
        tooltipPinned = false;
      }
      activeTrigger = trigger;
      const title = document.createElement('strong');
      title.className = 'detail-tooltip-title';
      title.textContent = info.title;
      const list = document.createElement('dl');
      list.className = 'detail-tooltip-list';
      for (const [label, text] of info.entries) {
        const term = document.createElement('dt');
        const description = document.createElement('dd');
        term.textContent = label;
        description.textContent = text;
        list.append(term, description);
      }
      tooltip.replaceChildren(title, list);
      tooltip.hidden = false;
      trigger.setAttribute('aria-describedby', tooltip.id);
      positionTooltip();
    }

    function scheduleTooltipHide() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (activeTrigger && !tooltipPinned && document.activeElement !== activeTrigger
          && !activeTrigger.matches(':hover') && !tooltip.matches(':hover')) {
          hideTooltip();
        }
      }, 120);
    }

    function createDetailValue(officer, field, isPerson) {
      const text = officer[field] || '';
      if (isPerson && text) {
        const link = document.createElement('a');
        link.className = 'detail-person';
        link.dataset.field = field;
        link.textContent = text;
        link.href = `#${new URLSearchParams({ officer: text })}`;
        link.addEventListener('click', event => {
          if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          const state = history.state;
          try {
            history.pushState(state?.fromList
              ? { ...state, detailDepth: (state.detailDepth || 1) + 1 }
              : null, '', link.href);
          } catch (error) {
            console.error('武将詳細に移動できませんでした。', error);
            detailError.textContent = '武将詳細に移動できませんでした。';
            detailError.hidden = false;
            return;
          }
          showRoute();
        });
        return link;
      }
      const info = details && getReferenceInfo(details, field, text);
      const value = document.createElement(info ? 'button' : 'span');
      value.dataset.field = field;
      value.textContent = text || '—';
      if (info) {
        value.type = 'button';
        value.className = 'detail-term';
        value.addEventListener('pointerenter', event => {
          if (event.pointerType !== 'touch') showTooltip(value, info);
        });
        value.addEventListener('pointerleave', scheduleTooltipHide);
        value.addEventListener('focus', () => showTooltip(value, info));
        value.addEventListener('blur', scheduleTooltipHide);
        value.addEventListener('click', () => {
          if (activeTrigger === value && tooltipPinned) {
            hideTooltip();
          } else {
            showTooltip(value, info);
            tooltipPinned = true;
          }
        });
      }
      return value;
    }

    function addFilter(condition) {
      const row = document.createElement('div');
      row.className = 'filter-row';

      const select = document.createElement('select');
      select.setAttribute('aria-label', '検索する項目');
      for (const field of fields) {
        const option = document.createElement('option');
        option.value = field;
        option.textContent = labelFor(field);
        select.append(option);
      }
      if (condition) select.value = condition.field;

      const input = document.createElement('input');
      input.type = 'search';
      input.placeholder = '検索する文字を入力';
      input.setAttribute('aria-label', '項目の検索文字');
      if (condition) input.value = condition.value;

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button button-quiet';
      remove.textContent = '削除';
      remove.setAttribute('aria-label', 'この検索条件を削除');
      remove.addEventListener('click', () => {
        row.remove();
        render();
      });
      select.addEventListener('change', render);
      input.addEventListener('input', render);
      row.append(select, input, remove);
      filters.append(row);
    }

    function showDetails(officer) {
      detailTitle.textContent = officer.name || '—';
      detailTitle.dataset.field = 'name';
      const fragment = document.createDocumentFragment();
      for (const section of getDetailSections(fields)) {
        const panel = document.createElement('section');
        panel.className = section.wide ? 'detail-panel detail-panel-wide' : 'detail-panel';
        const heading = document.createElement('h2');
        heading.textContent = section.title;
        const list = document.createElement('dl');
        list.className = 'detail-list';
        for (const [label, keys] of section.entries) {
          const term = document.createElement('dt');
          const description = document.createElement('dd');
          term.textContent = label;
          keys.forEach((field, index) => {
            if (index > 0) description.append(document.createTextNode(' / '));
            description.append(createDetailValue(officer, field, section.title === '人物関係'));
          });
          list.append(term, description);
        }
        panel.append(heading, list);
        fragment.append(panel);
      }
      detailContent.replaceChildren(fragment);
      document.title = `${officer.name} | 三國志14`;
    }

    function createRow(officer) {
      const row = document.createElement('tr');
      const nameCell = document.createElement('th');
      nameCell.scope = 'row';
      const name = document.createElement('a');
      name.className = 'officer-link';
      name.dataset.officerName = officer.name;
      name.textContent = officer.name;
      name.setAttribute('aria-label', `${officer.name}の詳細`);
      name.href = `#${new URLSearchParams({ officer: officer.name })}`;
      name.addEventListener('click', event => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const listState = captureListState(officer.name);
        try {
          history.replaceState({ listState }, '', location.href);
          history.pushState({ listState, fromList: true, detailDepth: 1 }, '', name.href);
        } catch (error) {
          console.error('一覧の状態を保存できませんでした。', error);
          errorMessage.textContent = '一覧の状態を保存できませんでした。詳細ページを開けません。';
          errorMessage.hidden = false;
          return;
        }
        showRoute();
      });
      nameCell.append(name);
      row.append(nameCell);

      const values = [
        officer['読み'] || '—',
        ...statFields.map(field => officer[field] || '—'),
        traitFields.map(field => officer[field]).filter(Boolean).join(' / ') || '—',
      ];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }

    function positionTableHeader() {
      if (tableContainer.hidden) {
        tableHeader.style.transform = '';
        return;
      }
      // 横スクロール用の親要素内で、見出しを画面上端に追従させる。
      const bounds = tableContainer.getBoundingClientRect();
      const maxOffset = bounds.height - 2 * tableContainer.clientTop - tableHeader.getBoundingClientRect().height;
      const offset = Math.max(0, Math.min(-bounds.top - tableContainer.clientTop, maxOffset));
      tableHeader.style.transform = `translateY(${offset}px)`;
    }

    function render() {
      const conditions = [{ field: '', value: allFields.value }];
      for (const row of filters.children) {
        conditions.push({
          field: row.querySelector('select').value,
          value: row.querySelector('input').value,
        });
      }
      const matches = sortState.officers.filter(officer => matchesOfficer(officer, conditions));
      resultCount.textContent = `${matches.length.toLocaleString('ja-JP')}人`;
      emptyMessage.hidden = matches.length > 0;
      tableContainer.hidden = matches.length === 0;
      for (const header of tableContainer.querySelectorAll('[data-sort-column]')) {
        const active = header.dataset.sortColumn === sortState.field;
        if (active) {
          header.setAttribute('aria-sort', sortState.direction);
        } else {
          header.removeAttribute('aria-sort');
        }
        header.querySelector('span').textContent = active
          ? (sortState.direction === 'ascending' ? '▲' : '▼')
          : '↕';
      }
      const fragment = document.createDocumentFragment();
      for (const officer of matches) fragment.append(createRow(officer));
      resultsList.replaceChildren(fragment);
      positionTableHeader();
    }

    function captureListState(selectedName) {
      return {
        allFields: allFields.value,
        filters: [...filters.children].map(row => ({
          field: row.querySelector('select').value,
          value: row.querySelector('input').value,
        })),
        field: sortState.field,
        direction: sortState.direction,
        order: sortState.officers.map(officer => officer.name),
        selectedName,
        scrollY: window.scrollY,
        scrollLeft: tableContainer.scrollLeft,
      };
    }

    function restoreListState(state) {
      const sortFields = [...tableContainer.querySelectorAll('[data-sort]')].map(button => button.dataset.sort);
      if (!state || typeof state.allFields !== 'string' || !Array.isArray(state.filters)
          || state.filters.some(condition => !condition || !fields.includes(condition.field) || typeof condition.value !== 'string')
          || !sortFields.includes(state.field) || !['ascending', 'descending'].includes(state.direction)
          || typeof state.selectedName !== 'string'
          || !Number.isFinite(state.scrollY) || state.scrollY < 0
          || !Number.isFinite(state.scrollLeft) || state.scrollLeft < 0) {
        throw new Error('一覧の状態が不正です。');
      }
      const ordered = restoreOfficerOrder(officers, state.order);
      sortState = { field: state.field, direction: state.direction, officers: ordered };
      allFields.value = state.allFields;
      filters.replaceChildren();
      for (const condition of state.filters) addFilter(condition);
      render();
      requestAnimationFrame(() => {
        tableContainer.scrollLeft = state.scrollLeft;
        window.scrollTo(0, state.scrollY);
        const selected = [...resultsList.querySelectorAll('.officer-link')]
          .find(link => link.dataset.officerName === state.selectedName);
        if (selected) selected.focus({ preventScroll: true });
        positionTableHeader();
      });
    }

    function showRoute() {
      hideTooltip();
      const isDetail = Boolean(location.hash);
      setPageVisibility(isDetail);
      if (!isDetail) {
        document.title = '武将検索 | 三國志14';
        if (history.state?.listState) {
          try {
            restoreListState(history.state.listState);
          } catch (error) {
            console.error('一覧の状態を復元できませんでした。', error);
            errorMessage.textContent = '一覧の状態を復元できませんでした。検索条件を確認してください。';
            errorMessage.hidden = false;
          }
        }
        return;
      }

      detailTitle.textContent = '武将詳細';
      detailTitle.removeAttribute('data-field');
      detailContent.replaceChildren();
      detailError.hidden = true;
      try {
        const officer = findDetailOfficer(officers, location.hash);
        showDetails(officer);
        if (!details) {
          detailError.textContent = '個性・戦法・陣形の詳細情報を読み込めませんでした。';
          detailError.hidden = false;
        }
      } catch (error) {
        console.error('武将詳細を表示できませんでした。', error);
        detailError.textContent = `武将詳細を表示できませんでした。${error.message}`;
        detailError.hidden = false;
        document.title = '武将詳細 | 三國志14';
      }
      window.scrollTo(0, 0);
      detailTitle.focus({ preventScroll: true });
    }

    history.scrollRestoration = 'manual';
    window.addEventListener('hashchange', showRoute);
    window.addEventListener('scroll', positionTableHeader, { passive: true });
    window.addEventListener('resize', positionTableHeader);
    for (const button of tableContainer.querySelectorAll('[data-sort]')) {
      button.addEventListener('click', () => {
        sortState = changeSort(sortState, button.dataset.sort);
        render();
      });
    }
    document.getElementById('add-filter').addEventListener('click', () => addFilter());
    document.getElementById('clear-search').addEventListener('click', () => {
      allFields.value = '';
      filters.replaceChildren();
      addFilter();
      render();
    });
    backToList.addEventListener('click', event => {
      if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
          && history.state?.fromList) {
        event.preventDefault();
        history.go(-(history.state.detailDepth || 1));
      }
    });
    detailPage.addEventListener('pointerdown', event => {
      if (activeTrigger && !activeTrigger.contains(event.target) && !tooltip.contains(event.target)) hideTooltip();
    });
    window.addEventListener('scroll', positionTooltip, { passive: true });
    window.addEventListener('resize', positionTooltip);
    tooltip.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    tooltip.addEventListener('pointerleave', scheduleTooltipHide);
    detailPage.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !tooltip.hidden) {
        event.preventDefault();
        hideTooltip();
      }
    });
    allFields.addEventListener('input', render);
    addFilter();
    render();
    showRoute();
  }

  initialize();
}
