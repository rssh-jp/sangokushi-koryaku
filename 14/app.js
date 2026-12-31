'use strict';

function matchesOfficer(officer, conditions) {
  const active = conditions
    .map(({ field, fields, value }) => ({ field, fields, value: value.trim() }))
    .filter(({ value }) => value !== '');

  return active.length === 0 || active.some(({ field, fields, value }) => {
    if (field === '') {
      return Object.entries(officer)
        .some(([key, item]) => key !== '_id' && !isHiddenField(key) && String(item).includes(value));
    }
    if (fields) {
      return fields.some(key => String(officer[key] ?? '').includes(value));
    }
    return String(officer[field] ?? '').includes(value);
  });
}

const numbered = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);
const statFields = ['統率', '武力', '知力', '政治', '魅力'];
const traitFields = numbered('個性', 5);
const tacticFields = numbered('戦法', 5);
const formationFields = numbered('陣形', 5);
const relationshipEntries = [
  ['父親', ['父親']], ['母親', ['母親']], ['配偶者', ['配偶者']],
  ['義兄弟', numbered('義兄弟', 2)], ['親愛武将', numbered('親愛武将', 8)],
  ['嫌悪武将', numbered('嫌悪武将', 7)],
];
const relationshipFieldGroups = [
  ['父親', ['父親']], ['母親', ['母親']], ['子供', ['子供']],
  ['配偶者', ['配偶者']], ['義兄弟', ['義兄弟']],
  ['兄弟姉妹', ['兄弟', '兄妹', '姉弟', '姉妹']], ['血縁', ['血縁']],
  ['親愛武将', ['親愛武将', '親愛']], ['嫌悪武将', ['嫌悪武将', '嫌悪']],
  ['被親愛', ['被親愛']], ['被嫌悪', ['被嫌悪']],
];
const hiddenFields = new Set([
  'зµ±зОЗ', 'ж≠¶еКЫ', 'зЯ•еКЫ', 'жФњж≤ї', 'й≠ЕеКЫ', 'дЄїзЊ©', 'жФњз≠Ц',
  '詳細取得済',
  '兄者……張飛…… 誓いを果たせず……',
  '曹操が覇道…… 未だ敷けておらぬというに……',
  'この世に 未練が無いといったら…… 嘘になるであろうな……',
  '我が子らに、天下の眺めを 見せてやれなんだか……',
  '孫家の天下は 次へ託すとしよう……',
  'くそ……っ……動いてくれ…… 俺の体…… なぜ……言うことを聞かん……',
  '兄者……兄貴…… 誓い、破っちまうな……',
  'どうか……私の代わりに…… 大義を果たしてくだされ……',
  '仁の世を…… この目に映せず逝くとは…… 許してくれ、皆よ……',
  'ふん、俺も終わりか……',
  '朱元璋(シュゲンショウ)', '常遇春(ジョウグウシュン)', '徐達(ジョタツ)',
  '宋江(ソウコウ)', '武松(ブショウ)', '劉基(リュウキ)',
]);
function isHiddenField(field) {
  return hiddenFields.has(field) || /^CE政策\d+$/.test(field);
}
const categoryFields = {
  個性: traitFields,
  戦法: tacticFields,
  陣形: formationFields,
  人名: ['name', ...relationshipEntries.flatMap(([, keys]) => keys)],
};
const formationDetailFields = ['機動', '攻軍', '防御', '攻城', '破城', '弓', '一騎', '戦法発動', '強化戦法', 'ダメージ戦法', '攻城戦'];
const referenceAliases = {
  個性: { 諫止: '諌止', 地利: '地理' },
  戦法: { 虛誘掩殺: '虚誘掩殺' },
};
const textCollator = new Intl.Collator('ja');
const officerIdentity = officer => officer._id || officer.name;

function getNumberedFields(fields, prefix, minimum = 0) {
  const expression = new RegExp(`^${prefix}(\\d+)$`);
  const maximum = fields.reduce((count, field) => Math.max(count, Number(expression.exec(field)?.[1] || 0)), minimum);
  return numbered(prefix, maximum);
}

function getRelationshipFieldKeys(fields) {
  const prefixes = relationshipFieldGroups.flatMap(([, bases]) => bases);
  return fields.filter(field => prefixes.some(prefix => field === prefix || new RegExp(`^${prefix}\\d+$`).test(field)));
}

function getRelationshipEntries(fields) {
  return relationshipFieldGroups
    .map(([label, prefixes]) => {
      const keys = fields
        .filter(field => prefixes.some(prefix => field === prefix || new RegExp(`^${prefix}\\d+$`).test(field)))
        .sort((left, right) => {
          const number = field => Number(field.match(/\d+$/)?.[0] || 0);
          return number(left) - number(right) || textCollator.compare(left, right);
        });
      return [label, keys];
    })
    .filter(([, keys]) => keys.length > 0);
}

function getGenerationEntries(fields) {
  const generations = new Map();
  for (const field of fields) {
    const match = /^(世代\d+)_(番号|人物\d+)$/.exec(field);
    if (!match) continue;
    if (!generations.has(match[1])) generations.set(match[1], []);
    generations.get(match[1]).push(field);
  }
  return [...generations]
    .sort(([left], [right]) => Number(left.match(/\d+/)[0]) - Number(right.match(/\d+/)[0]))
    .map(([label, keys]) => [
      label,
      keys.sort((left, right) => {
        const order = field => field.endsWith('_番号') ? 0 : Number(field.match(/人物(\d+)$/)?.[1] || 0);
        return order(left) - order(right);
      }),
    ]);
}

function getOfficerDisplayNames(officers) {
  const grouped = new Map();
  for (const officer of officers) {
    if (!grouped.has(officer.name)) grouped.set(officer.name, []);
    grouped.get(officer.name).push(officer);
  }

  const names = new Map();
  for (const [name, group] of grouped) {
    if (group.length === 1) {
      names.set(officerIdentity(group[0]), name);
      continue;
    }

    const suffixes = group.map(officer => {
      if (officer.category) return officer.category;
      if (officer['生年'] && officer['生年'] !== '-') return `${officer['生年']}年生`;
      if (officer['登場'] && officer['登場'] !== '-') return `${officer['登場']}年登場`;
      return officer._id;
    });
    const distinctSuffixes = suffixes.every(Boolean) && new Set(suffixes).size === group.length;
    group.forEach((officer, index) => {
      const suffix = distinctSuffixes
        ? suffixes[index]
        : `${suffixes[index] || '人物'}・${officer._id}`;
      names.set(officerIdentity(officer), `${name}（${suffix}）`);
    });
  }
  return names;
}

function getCategoryOptions(officers, fields) {
  const values = new Set();
  for (const officer of officers) {
    for (const field of fields) {
      if (officer[field] && officer[field] !== '-') values.add(officer[field]);
    }
  }
  return [...values].sort(textCollator.compare);
}

function sortOfficers(officers, field, direction) {
  const valuesFor = officer => field === '個性'
    ? getNumberedFields(Object.keys(officer), '個性').map(key => officer[key] || '').filter(Boolean)
    : [field === '読み' ? officer['一覧_読み'] || officer[field] || '' : officer[field] || ''];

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

function restoreOfficerOrder(officers, identities) {
  const byIdentity = new Map(officers.map(officer => [officerIdentity(officer), officer]));
  if (!Array.isArray(identities) || identities.length !== officers.length || byIdentity.size !== officers.length
      || new Set(identities).size !== identities.length || identities.some(id => !byIdentity.has(id))) {
    throw new Error('一覧の並び順が現在の武将データと一致しません。');
  }
  return identities.map(id => byIdentity.get(id));
}

function findDetailOfficer(officers, hash) {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const entries = [...params.entries()];
  const names = params.getAll('officer');
  const ids = params.getAll('id');
  if ((entries.length !== 1 && entries.length !== 2) || names.length !== 1 || !names[0]
      || ids.length > 1 || (entries.length === 2 && (!ids.length || new Set(entries.map(([key]) => key)).size !== 2))
      || entries.some(([key]) => key !== 'officer' && key !== 'id')) {
    throw new Error('武将の指定がありません。');
  }
  const matches = ids.length
    ? officers.filter(officer => officer.name === names[0] && officer._id === ids[0])
    : officers.filter(officer => officer.name === names[0]);
  if (matches.length !== 1) {
    throw new Error(matches.length ? '同名の武将を特定できません。' : '指定された武将が見つかりません。');
  }
  return matches[0];
}

function parseOwnedOfficers(text) {
  const data = JSON.parse(text);
  if (!data || data.version !== 1 || !Array.isArray(data.officers)
      || data.officers.some(id => typeof id !== 'string' || !id)
      || new Set(data.officers).size !== data.officers.length) {
    throw new Error('保持武将データの形式が不正です。');
  }
  return new Set(data.officers);
}

function serializeOwnedOfficers(ids) {
  return JSON.stringify({ version: 1, officers: [...ids].sort() });
}

function bytesToCode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function codeToBytes(code) {
  if (!/^[A-Za-z0-9_-]*$/.test(code) || code.length % 4 === 1) {
    throw new Error('保持状態コードの形式が不正です。');
  }
  const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (bytesToCode(bytes) !== code) throw new Error('保持状態コードの形式が不正です。');
  return bytes;
}

function appendOwnershipNumber(bytes, number) {
  do {
    const byte = number % 128;
    number = Math.floor(number / 128);
    bytes.push(byte + (number ? 128 : 0));
  } while (number);
}

function encodeOwnershipGroup(numbers) {
  numbers.sort((left, right) => left - right);
  const sparse = [];
  let previous = 0;
  for (const number of numbers) {
    appendOwnershipNumber(sparse, number - previous);
    previous = number;
  }
  const ranges = [];
  previous = 0;
  for (let index = 0; index < numbers.length;) {
    const start = numbers[index];
    let end = start;
    while (index + 1 < numbers.length && numbers[index + 1] === end + 1) end = numbers[++index];
    appendOwnershipNumber(ranges, start - previous);
    appendOwnershipNumber(ranges, end - start + 1);
    previous = end;
    index++;
  }
  let mode = 'd';
  let selected = sparse;
  if (numbers.length <= 1000000 && ranges.length < selected.length) {
    mode = 'r';
    selected = ranges;
  }
  const bitmapSize = Math.ceil((numbers.at(-1) || 0) / 8);
  if (bitmapSize < selected.length) {
    const bitmap = new Uint8Array(bitmapSize);
    for (const number of numbers) bitmap[Math.floor((number - 1) / 8)] |= 1 << ((number - 1) % 8);
    return `b${bytesToCode(bitmap)}`;
  }
  return `${mode}${bytesToCode(selected)}`;
}

function decodeOwnershipGroup(code, prefix) {
  const mode = code[0];
  if (mode !== 'b' && mode !== 'd' && mode !== 'r') throw new Error('保持状態コードの形式が不正です。');
  const bytes = codeToBytes(code.slice(1));
  const ids = [];
  if (mode === 'b') {
    for (let index = 0; index < bytes.length; index++) {
      for (let bit = 0; bit < 8; bit++) {
        if (bytes[index] & (1 << bit)) ids.push(`${prefix}-${index * 8 + bit + 1}`);
      }
    }
  } else {
    const numbers = [];
    let delta = 0;
    let factor = 1;
    for (const byte of bytes) {
      delta += (byte & 127) * factor;
      if (delta > 2147483647) throw new Error('保持状態コードの値が不正です。');
      if (byte & 128) {
        factor *= 128;
        if (factor > 2147483648) throw new Error('保持状態コードの値が不正です。');
      } else {
        if (!delta) throw new Error('保持状態コードの値が不正です。');
        numbers.push(delta);
        delta = 0;
        factor = 1;
      }
    }
    if (factor !== 1) throw new Error('保持状態コードが途中で切れています。');
    if (mode === 'r' && numbers.length % 2 !== 0) throw new Error('保持状態コードの形式が不正です。');
    let previous = 0;
    for (let index = 0; index < numbers.length; index += mode === 'r' ? 2 : 1) {
      const start = previous + numbers[index];
      const count = mode === 'r' ? numbers[index + 1] : 1;
      const end = start + count - 1;
      if (end > 2147483647 || (mode === 'r' && ids.length + count > 1000000)) {
        throw new Error('保持状態コードの値が大きすぎます。');
      }
      for (let number = start; number <= end; number++) ids.push(`${prefix}-${number}`);
      previous = end;
    }
  }
  return ids;
}

function ownershipChecksum(text) {
  let crc = 0xffffffff;
  for (const character of text) {
    crc ^= character.charCodeAt(0);
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  return bytesToCode([crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255]);
}

function encodeOwnershipCode(ids) {
  const groups = { pk: [], bonus: [] };
  const other = [];
  for (const id of ids) {
    const match = /^(pk|bonus)-([1-9]\d*)$/.exec(id);
    const number = match ? Number(match[2]) : 0;
    if (match && number <= 2147483647) groups[match[1]].push(number);
    else other.push(id);
  }
  const extra = other.length ? bytesToCode(new TextEncoder().encode(JSON.stringify(other.sort()))) : '';
  const body = `S14.1.${encodeOwnershipGroup(groups.pk)}.${encodeOwnershipGroup(groups.bonus)}.${extra}`;
  return `${body}.${ownershipChecksum(body)}`;
}

function decodeOwnershipCode(code) {
  const text = code.trim();
  if (text.startsWith('{')) return parseOwnedOfficers(text);
  const parts = text.split('.');
  if (parts.length !== 6 || parts[0] !== 'S14' || parts[1] !== '1'
      || ownershipChecksum(parts.slice(0, 5).join('.')) !== parts[5]) {
    throw new Error('保持状態コードの形式が不正です。');
  }
  const extra = parts[4]
    ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(codeToBytes(parts[4])))
    : [];
  if (!Array.isArray(extra)) throw new Error('保持状態コードの形式が不正です。');
  return parseOwnedOfficers(JSON.stringify({
    version: 1,
    officers: [...decodeOwnershipGroup(parts[2], 'pk'), ...decodeOwnershipGroup(parts[3], 'bonus'), ...extra],
  }));
}

function matchesOwnership(officer, conditions, filter, ownedOfficers) {
  const owned = ownedOfficers.has(officer._id);
  return (filter === 'all' || (filter === 'owned' && owned) || (filter === 'unowned' && !owned))
    && matchesOfficer(officer, conditions);
}

function getOfficerType(officer) {
  return typeof officer._id === 'string' ? /^(pk|bonus)-.+$/.exec(officer._id)?.[1] ?? null : null;
}

function matchesOfficerType(officer, filter) {
  return filter === 'all' || getOfficerType(officer) === filter;
}

function getDetailSections(fields) {
  const detailTraitFields = getNumberedFields(fields, '個性', 5);
  const detailTacticFields = getNumberedFields(fields, '戦法', 5);
  const detailFormationFields = getNumberedFields(fields, '陣形', 5);
  const relationEntries = getRelationshipEntries(fields);
  const generationEntries = getGenerationEntries(fields);
  const readingEntries = fields.includes('一覧_読み')
    ? [['読み', ['一覧_読み']],
      ...(fields.includes('字') ? [['字', ['字']]] : []),
      ...(fields.includes('読み') ? [['字の読み', ['読み']]] : [])]
    : [['読み', ['読み']],
      ...(fields.includes('字') ? [['字', ['字']]] : [])];
  const sections = [
    { title: '基本情報', entries: [
      ...readingEntries, ['カテゴリ', ['category']], ['性別', ['性別']],
      ['生年', ['生年']], ['没年', ['没年']], ['寿命', ['寿命']],
    ] },
    { title: '能力', entries: statFields.map(field => [field, [field]]) },
    { title: '個性・方針', entries: [
      ['個性', detailTraitFields], ['主義', ['主義']], ['政策', ['政策']],
    ] },
    { title: '戦法・陣形', entries: [
      ['戦法', detailTacticFields], ['陣形', detailFormationFields],
    ] },
    ...(relationEntries.length ? [{ title: '人物関係', wide: true, entries: relationEntries }] : []),
    ...(generationEntries.length ? [{ title: '世代', wide: true, entries: generationEntries }] : []),
    { title: '説明', wide: true, entries: [
      ['説明', ['説明']],
    ] },
  ];
  const covered = new Set(['name', ...sections.flatMap(section => section.entries.flatMap(([, keys]) => keys))]);
  const extras = fields.filter(field => {
    const detailField = field.startsWith('一覧_') ? field.slice('一覧_'.length) : null;
    return !covered.has(field) && field !== '_id' && !isHiddenField(field)
      && !(detailField && fields.includes(detailField));
  });
  if (extras.length) {
    sections.push({ title: 'その他', wide: true, entries: extras.map(field => [field, [field]]) });
  }
  return sections;
}

function getReferenceInfo(details, field, value) {
  const match = /^(個性|戦法|陣形)\d+$/.exec(field);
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

function getTacticGroups(options, details) {
  const groups = new Map();
  for (const value of options) {
    const name = referenceAliases.戦法[value] || value;
    const info = details?.戦法?.[name];
    const effect = info?.['依存・効果'];
    const dependency = effect ? effect.split(',')[0].trim() : '詳細情報なし';
    const damageMatch = effect?.match(/ダメージ\s*([+-]?\d+(?:\.\d+)?)/);
    const entry = { value, damage: damageMatch ? Number(damageMatch[1]) : null };
    if (!groups.has(dependency)) groups.set(dependency, []);
    groups.get(dependency).push(entry);
  }
  const priority = dependency => {
    if (dependency === '武力') return 0;
    if (dependency === '知力') return 1;
    return 2;
  };
  return [...groups].sort(([a], [b]) => priority(a) - priority(b) || textCollator.compare(a, b))
    .map(([dependency, entries]) => ({
      dependency,
      entries: entries.sort((a, b) => {
        if (a.damage === null || b.damage === null) {
          return Number(a.damage === null) - Number(b.damage === null) || textCollator.compare(a.value, b.value);
        }
        return b.damage - a.damage || textCollator.compare(a.value, b.value);
      }),
    }));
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
    categoryFields, getCategoryOptions, getTacticGroups, getDetailSections, getReferenceInfo, decryptOfficers,
    getOfficerDisplayNames, getNumberedFields, parseOwnedOfficers, serializeOwnedOfficers, matchesOwnership,
    getOfficerType, matchesOfficerType,
    encodeOwnershipCode, decodeOwnershipCode,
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
  const categoryFilters = document.getElementById('category-filters');
  const detailContent = document.getElementById('detail-content');
  const tooltip = document.getElementById('detail-tooltip');
  const officerTypeFilter = document.getElementById('officer-type-filter');
  const officerTypeStatus = document.getElementById('officer-type-status');
  const ownershipFilter = document.getElementById('ownership-filter');
  const ownershipStatus = document.getElementById('ownership-status');
  const ownershipCode = document.getElementById('ownership-code');
  const ownershipImport = document.getElementById('ownership-import');
  const ownershipExport = document.getElementById('ownership-export');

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

    const fields = Object.keys(officers[0])
      .filter(field => field !== '_id' && !hiddenFields.has(field));
    const categoryFieldsForData = {
      ...categoryFields,
      個性: getNumberedFields(fields, '個性', 5),
      戦法: getNumberedFields(fields, '戦法', 5),
      陣形: getNumberedFields(fields, '陣形', 5),
      人名: [...new Set([...categoryFields.人名, ...getRelationshipFieldKeys(fields)])],
    };
    const traitFieldsForData = categoryFieldsForData.個性;
    const displayNames = getOfficerDisplayNames(officers);
    const ownershipStorageKey = 'sangokushi14-owned-officers-v1';
    const knownIds = new Set(officers.map(officer => officer._id));
    const validOfficerIds = knownIds.size === officers.length
      && officers.every(officer => typeof officer._id === 'string' && officer._id);
    const validOfficerTypes = officers.every(officer => getOfficerType(officer) !== null);
    if (!validOfficerTypes) {
      console.error('武将の種類を判別できない固定IDがあります。');
      officerTypeFilter.disabled = true;
      officerTypeStatus.textContent = '武将の種類を判別できないデータがあるため、種類の絞り込みを利用できません。';
      officerTypeStatus.hidden = false;
    }
    let ownedOfficers = new Set();
    let ownershipReady = false;
    let ownershipReadable = false;

    function showOwnershipStatus(message = '') {
      const missing = [...ownedOfficers].filter(id => !knownIds.has(id)).length;
      const warning = missing ? `現在のデータに対応しない保持武将が${missing}件あります。記録は保持されています。` : '';
      ownershipStatus.textContent = [message, warning].filter(Boolean).join(' ');
    }

    function loadOwnership() {
      try {
        if (!validOfficerIds) throw new Error('武将の固定IDが不正または重複しています。');
        const saved = localStorage.getItem(ownershipStorageKey);
        ownedOfficers = saved === null ? new Set() : parseOwnedOfficers(saved);
        ownershipReady = true;
        ownershipReadable = true;
        ownershipFilter.disabled = false;
        ownershipExport.disabled = false;
        showOwnershipStatus();
      } catch (error) {
        console.error('保持武将の読み込みに失敗しました。', error);
        ownershipReady = false;
        ownershipReadable = false;
        ownershipFilter.value = 'all';
        ownershipFilter.disabled = true;
        ownershipExport.disabled = true;
        showOwnershipStatus('保持武将を読み込めませんでした。保存データを確認してください。');
      }
    }

    function saveOwnership(next) {
      try {
        localStorage.setItem(ownershipStorageKey, serializeOwnedOfficers(next));
        ownedOfficers = next;
        ownershipReady = true;
        ownershipReadable = true;
        ownershipFilter.disabled = false;
        ownershipExport.disabled = false;
        showOwnershipStatus();
        return true;
      } catch (error) {
        console.error('保持武将の保存に失敗しました。', error);
        showOwnershipStatus('保持武将を保存できませんでした。ブラウザーの保存設定を確認してください。');
        return false;
      }
    }

    loadOwnership();
    const labels = { name: '名前', category: 'カテゴリ' };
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
      const text = officer[field] === '-' ? '' : officer[field] || '';
      if (isPerson && text) {
        const namedOfficers = officers.filter(candidate => candidate.name === text);
        if (namedOfficers.length > 1) {
          const value = document.createElement('span');
          value.dataset.field = field;
          value.textContent = text;
          return value;
        }
        const link = document.createElement('a');
        link.className = 'detail-person';
        link.dataset.field = field;
        link.textContent = text;
        link.href = `#${new URLSearchParams(namedOfficers.length
          ? { officer: text, id: officerIdentity(namedOfficers[0]) }
          : { officer: text })}`;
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

    function addCategoryFilter(category, keys, index) {
      const wrapper = document.createElement('div');
      wrapper.className = 'category-filter';
      const label = document.createElement('label');
      const input = document.createElement('input');
      const list = document.createElement('ul');
      const options = getCategoryOptions(officers, keys);
      const tacticGroups = category === '戦法' ? getTacticGroups(options, details) : null;
      let matches = [];
      let optionElements = [];
      let activeIndex = -1;

      input.id = `category-filter-${index}`;
      input.type = 'search';
      input.autocomplete = 'off';
      input.placeholder = `${category}を選択・入力`;
      input.dataset.category = category;
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-expanded', 'false');
      input.setAttribute('aria-controls', `category-options-${index}`);
      label.htmlFor = input.id;
      label.textContent = category;
      list.id = `category-options-${index}`;
      list.className = 'category-options';
      if (category === '個性' || category === '戦法') list.classList.add('category-options-detailed');
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', `${category}の候補`);
      list.hidden = true;

      function closeOptions() {
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        activeIndex = -1;
      }

      function showOptions() {
        const wasHidden = list.hidden;
        const query = input.value.trim();
        const groups = tacticGroups
          ? tacticGroups.map(group => ({
            ...group, entries: group.entries.filter(entry => entry.value.includes(query)),
          })).filter(group => group.entries.length)
          : [{ entries: options.filter(option => option.includes(query)).map(value => ({ value })) }];
        matches = groups.flatMap(group => group.entries.map(entry => entry.value));
        optionElements = [];
        const fragment = document.createDocumentFragment();
        for (const group of groups) {
          let container = fragment;
          if (group.dependency) {
            const groupElement = document.createElement('li');
            groupElement.dataset.dependency = group.dependency;
            groupElement.setAttribute('role', 'group');
            groupElement.setAttribute('aria-label', group.dependency);
            const heading = document.createElement('div');
            heading.className = 'category-group-heading';
            heading.setAttribute('aria-hidden', 'true');
            heading.textContent = `依存先：${group.dependency}`;
            container = document.createElement('ul');
            container.setAttribute('role', 'presentation');
            container.className = 'category-option-group';
            groupElement.append(heading, container);
            fragment.append(groupElement);
          }
          for (const entry of group.entries) {
            const option = document.createElement('li');
            option.className = 'category-option';
            option.id = `${list.id}-${optionElements.length}`;
            option.dataset.value = entry.value;
            option.setAttribute('role', 'option');
            option.setAttribute('aria-selected', 'false');
            const name = document.createElement('span');
            name.className = 'category-option-name';
            name.textContent = entry.value;
            option.append(name);
            if (category === '個性' || category === '戦法') {
              const description = document.createElement('span');
              description.className = 'category-option-description';
              description.textContent = details
                ? getReferenceInfo(details, `${category}1`, entry.value).entries[0][1]
                : '詳細情報を読み込めませんでした。';
              option.append(description);
            }
            optionElements.push(option);
            container.append(option);
          }
        }
        list.replaceChildren(fragment);
        list.hidden = matches.length === 0;
        input.setAttribute('aria-expanded', String(matches.length > 0));
        input.removeAttribute('aria-activedescendant');
        activeIndex = -1;
        if (wasHidden && !list.hidden) list.scrollIntoView({ block: 'nearest' });
      }

      function chooseOption(value) {
        input.value = value;
        input.focus({ preventScroll: true });
        closeOptions();
        render();
      }

      input.addEventListener('focus', showOptions);
      input.addEventListener('click', () => {
        if (list.hidden) showOptions();
      });
      input.addEventListener('input', () => {
        showOptions();
        render();
      });
      input.addEventListener('blur', event => {
        if (event.relatedTarget && !wrapper.contains(event.relatedTarget)) closeOptions();
      });
      input.addEventListener('keydown', event => {
        if (event.isComposing) return;
        if (event.key === 'Escape') {
          closeOptions();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (list.hidden) showOptions();
          if (!matches.length) return;
          event.preventDefault();
          if (activeIndex >= 0) optionElements[activeIndex].setAttribute('aria-selected', 'false');
          activeIndex = event.key === 'ArrowDown'
            ? (activeIndex + 1) % matches.length
            : (activeIndex < 0 ? matches.length - 1 : (activeIndex - 1 + matches.length) % matches.length);
          const option = optionElements[activeIndex];
          option.setAttribute('aria-selected', 'true');
          input.setAttribute('aria-activedescendant', option.id);
          option.scrollIntoView({ block: 'nearest' });
        } else if (event.key === 'Enter' && activeIndex >= 0 && !list.hidden) {
          event.preventDefault();
          chooseOption(matches[activeIndex]);
        }
      });
      list.addEventListener('click', event => {
        const option = event.target.closest('[role="option"]');
        if (option && list.contains(option)) chooseOption(option.dataset.value);
      });
      document.addEventListener('pointerdown', event => {
        if (!wrapper.contains(event.target)) closeOptions();
      });
      window.addEventListener('blur', closeOptions);
      wrapper.append(label, input, list);
      categoryFilters.append(wrapper);
    }

    function showDetails(officer) {
      const displayName = displayNames.get(officerIdentity(officer)) || officer.name || '—';
      detailTitle.textContent = displayName;
      detailTitle.dataset.field = 'name';
      const fragment = document.createDocumentFragment();
      for (const section of getDetailSections(fields)) {
        const panel = document.createElement('section');
        panel.className = section.wide ? 'detail-panel detail-panel-wide' : 'detail-panel';
        const heading = document.createElement('h2');
        heading.textContent = section.title;
        const list = document.createElement('dl');
        list.className = 'detail-list';
        if (section.title === '人物関係') list.classList.add('detail-list-relations');
        for (const [label, keys] of section.entries) {
          const term = document.createElement('dt');
          const description = document.createElement('dd');
          term.textContent = label;
          const groupedValues = keys.length > 1 || section.title === '人物関係' || section.title === '世代';
          const shownKeys = groupedValues
            ? keys.filter(field => officer[field] && officer[field] !== '-')
            : keys;
          shownKeys.forEach((field, index) => {
            if (index > 0) description.append(document.createTextNode(' / '));
            description.append(createDetailValue(officer, field, section.title === '人物関係'));
          });
          if (groupedValues && shownKeys.length === 0) description.textContent = '—';
          if (section.title === '人物関係') {
            const row = document.createElement('div');
            row.className = 'detail-list-row';
            row.append(term, description);
            list.append(row);
          } else {
            list.append(term, description);
          }
        }
        panel.append(heading, list);
        fragment.append(panel);
      }
      detailContent.replaceChildren(fragment);
      document.title = `${displayName} | 三國志14`;
    }

    function createRow(officer) {
      const row = document.createElement('tr');
      const ownershipCell = document.createElement('td');
      const ownershipCheckbox = document.createElement('input');
      ownershipCheckbox.type = 'checkbox';
      ownershipCheckbox.className = 'ownership-checkbox';
      ownershipCheckbox.dataset.officerId = officer._id;
      ownershipCheckbox.checked = ownedOfficers.has(officer._id);
      ownershipCheckbox.disabled = !ownershipReady;
      const displayName = displayNames.get(officerIdentity(officer)) || officer.name;
      ownershipCheckbox.setAttribute('aria-label', `${displayName}を保持`);
      ownershipCheckbox.addEventListener('change', () => {
        const next = new Set(ownedOfficers);
        if (ownershipCheckbox.checked) next.add(officer._id);
        else next.delete(officer._id);
        if (!saveOwnership(next)) {
          ownershipCheckbox.checked = ownedOfficers.has(officer._id);
          return;
        }
        render();
        const replacement = [...resultsList.querySelectorAll('.ownership-checkbox')]
          .find(input => input.dataset.officerId === officer._id);
        (replacement || ownershipFilter).focus({ preventScroll: true });
      });
      ownershipCell.append(ownershipCheckbox);
      row.append(ownershipCell);
      const nameCell = document.createElement('th');
      nameCell.scope = 'row';
      const name = document.createElement('a');
      name.className = 'officer-link';
      name.dataset.officerName = officer.name;
      name.dataset.officerId = officerIdentity(officer);
      name.textContent = displayName;
      name.setAttribute('aria-label', `${displayName}の詳細`);
      name.href = `#${new URLSearchParams(officer._id
        ? { officer: officer.name, id: officer._id }
        : { officer: officer.name })}`;
      name.addEventListener('click', event => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const listState = captureListState(officerIdentity(officer));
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
        officer['一覧_読み'] || officer['読み'] || '—',
        ...statFields.map(field => officer[field] || '—'),
        traitFieldsForData.map(field => officer[field]).filter(value => value && value !== '-').join(' / ') || '—',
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
      for (const input of categoryFilters.querySelectorAll('input')) {
        conditions.push({ fields: categoryFieldsForData[input.dataset.category], value: input.value });
      }
      for (const row of filters.children) {
        conditions.push({
          field: row.querySelector('select').value,
          value: row.querySelector('input').value,
        });
      }
      const matches = sortState.officers
        .filter(officer => matchesOfficerType(officer, officerTypeFilter.value)
          && matchesOwnership(officer, conditions, ownershipFilter.value, ownedOfficers));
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

    function captureListState(selectedId) {
      return {
        allFields: allFields.value,
        officerTypeFilter: officerTypeFilter.value,
        ownershipFilter: ownershipFilter.value,
        categories: Object.fromEntries([...categoryFilters.querySelectorAll('input')]
          .map(input => [input.dataset.category, input.value])),
        filters: [...filters.children].map(row => ({
          field: row.querySelector('select').value,
          value: row.querySelector('input').value,
        })),
        field: sortState.field,
        direction: sortState.direction,
        order: sortState.officers.map(officerIdentity),
        selectedId,
        scrollY: window.scrollY,
        scrollLeft: tableContainer.scrollLeft,
      };
    }

    function restoreListState(state) {
      const sortFields = [...tableContainer.querySelectorAll('[data-sort]')].map(button => button.dataset.sort);
      if (!state || typeof state.allFields !== 'string' || !Array.isArray(state.filters)
          || (state.officerTypeFilter !== undefined && !['all', 'bonus', 'pk'].includes(state.officerTypeFilter))
          || (state.ownershipFilter !== undefined && !['all', 'owned', 'unowned'].includes(state.ownershipFilter))
          || (state.categories !== undefined && (!state.categories || typeof state.categories !== 'object'
            || Object.keys(categoryFields).some(category => typeof state.categories[category] !== 'string')))
          || state.filters.some(condition => !condition || !fields.includes(condition.field) || typeof condition.value !== 'string')
          || !sortFields.includes(state.field) || !['ascending', 'descending'].includes(state.direction)
          || typeof state.selectedId !== 'string'
          || !Number.isFinite(state.scrollY) || state.scrollY < 0
          || !Number.isFinite(state.scrollLeft) || state.scrollLeft < 0) {
        throw new Error('一覧の状態が不正です。');
      }
      const ordered = restoreOfficerOrder(officers, state.order);
      sortState = { field: state.field, direction: state.direction, officers: ordered };
      allFields.value = state.allFields;
      officerTypeFilter.value = validOfficerTypes ? state.officerTypeFilter ?? 'all' : 'all';
      ownershipFilter.value = ownershipReadable ? state.ownershipFilter ?? 'all' : 'all';
      for (const input of categoryFilters.querySelectorAll('input')) {
        input.value = state.categories === undefined ? '' : state.categories[input.dataset.category];
      }
      filters.replaceChildren();
      for (const condition of state.filters) addFilter(condition);
      render();
      requestAnimationFrame(() => {
        tableContainer.scrollLeft = state.scrollLeft;
        window.scrollTo(0, state.scrollY);
        const selected = [...resultsList.querySelectorAll('.officer-link')]
          .find(link => link.dataset.officerId === state.selectedId);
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
    window.addEventListener('storage', event => {
      if (event.key !== ownershipStorageKey && event.key !== null) return;
      loadOwnership();
      render();
    });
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
      officerTypeFilter.value = 'all';
      for (const input of categoryFilters.querySelectorAll('input')) input.value = '';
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
    officerTypeFilter.addEventListener('change', render);
    ownershipFilter.addEventListener('change', render);
    ownershipExport.addEventListener('click', async () => {
      if (!ownershipReadable) {
        showOwnershipStatus('保持武将を読み込めないため、コードを生成できません。');
        return;
      }
      const code = encodeOwnershipCode(ownedOfficers);
      ownershipCode.value = code;
      ownershipCode.focus();
      ownershipCode.select();
      if (!navigator.clipboard?.writeText) {
        showOwnershipStatus('コードを生成しました。選択された文字列をコピーしてください。');
        return;
      }
      try {
        await navigator.clipboard.writeText(code);
        showOwnershipStatus('保持状態コードをコピーしました。');
      } catch (error) {
        console.error('保持状態コードのコピーに失敗しました。', error);
        showOwnershipStatus('自動コピーできませんでした。選択された文字列をコピーしてください。');
      }
    });
    ownershipImport.addEventListener('click', () => {
      let next;
      try {
        next = decodeOwnershipCode(ownershipCode.value);
      } catch (error) {
        console.error('保持状態コードの読み込みに失敗しました。', error);
        showOwnershipStatus('保持状態コードを読み込めませんでした。保存済みの状態は変更されていません。');
        return;
      }
      if (!validOfficerIds) {
        showOwnershipStatus('武将の固定IDが不正なため、読み込みできません。');
        return;
      }
      if (!confirm('現在の保持状態をコードの内容で置き換えます。よろしいですか？')) return;
      if (saveOwnership(next)) {
        showOwnershipStatus('保持武将を読み込みました。');
        render();
      }
    });
    Object.entries(categoryFieldsForData)
      .forEach(([category, keys], index) => addCategoryFilter(category, keys, index));
    addFilter();
    render();
    showRoute();
  }

  initialize();
}
