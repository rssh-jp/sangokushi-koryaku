'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCipheriv, randomBytes } = require('node:crypto');
const {
  matchesOfficer, sortOfficers, changeSort, restoreOfficerOrder, findDetailOfficer,
  categoryFields, getCategoryOptions, getTacticGroups, getDetailSections, getReferenceInfo, decryptOfficers,
} = require('./app.js');

const officer = { name: '劉備', '読み': 'リュウビ', '統率': '78', '個性1': '仁政', '説明': '' };

test('条件が空なら全武将に一致する', () => {
  assert.equal(matchesOfficer(officer, [{ field: '', value: '  ' }]), true);
});

test('全項目から部分一致で検索する', () => {
  assert.equal(matchesOfficer(officer, [{ field: '', value: 'ュウ' }]), true);
  assert.equal(matchesOfficer(officer, [{ field: '', value: '仁政' }]), true);
  assert.equal(matchesOfficer(officer, [{ field: '', value: '不存在' }]), false);
});

test('指定項目のみを部分一致で検索する', () => {
  assert.equal(matchesOfficer(officer, [{ field: '個性1', value: '仁' }]), true);
  assert.equal(matchesOfficer(officer, [{ field: 'name', value: '仁' }]), false);
  assert.equal(matchesOfficer(officer, [{ field: '統率', value: '7' }]), true);
});

test('複数条件は空欄を除き、いずれかに一致すればよい', () => {
  assert.equal(matchesOfficer(officer, [
    { field: 'name', value: '曹' },
    { field: '個性1', value: '仁' },
    { field: '', value: '' },
  ]), true);
  assert.equal(matchesOfficer(officer, [
    { field: 'name', value: '曹' },
    { field: '個性1', value: '勇' },
  ]), false);
});

test('カテゴリ検索は番号にかかわらず部分一致し、人名は本人と人物関係を対象にする', () => {
  const row = {
    name: '劉備', 個性5: '仁政', 戦法3: '火矢', 陣形4: '魚鱗',
    父親: '劉弘', 親愛武将8: '諸葛亮', 嫌悪武将7: '曹操',
  };
  for (const [category, value] of [
    ['個性', '仁'], ['戦法', '火'], ['陣形', '魚'], ['人名', '劉備'],
    ['人名', '劉弘'], ['人名', '諸葛'], ['人名', '曹操'],
  ]) {
    assert.equal(matchesOfficer(row, [{ fields: categoryFields[category], value }]), true);
  }
  assert.equal(matchesOfficer(row, [{ fields: categoryFields.個性, value: '火矢' }]), false);
  assert.equal(matchesOfficer(row, [
    { fields: categoryFields.戦法, value: '不存在' },
    { field: 'name', value: '劉' },
  ]), true);
});

test('カテゴリ候補は対象項目から空欄を除いて重複なく集める', () => {
  const rows = [
    { name: '劉備', 個性1: '仁政', 個性5: '強運', 父親: '劉弘' },
    { name: '関羽', 個性2: '仁政', 個性3: '', 父親: '劉弘' },
  ];
  assert.deepEqual(new Set(getCategoryOptions(rows, categoryFields.個性)), new Set(['仁政', '強運']));
  assert.deepEqual(new Set(getCategoryOptions(rows, categoryFields.人名)), new Set(['劉備', '関羽', '劉弘']));
});

test('戦法候補を依存先ごとに分け、ダメージの降順とダメージなしの順にする', () => {
  const details = {
    戦法: {
      天下無双: { '依存・効果': '武力, 敵1ダメージ20, 敵2士気-10' },
      軍神: { '依存・効果': '武力, 敵1ダメージ15, 味0士気+25' },
      火矢: { '依存・効果': '武力, 拠点, 敵0発火(6日)' },
      酖毒: { '依存・効果': '知力, 拠点, 敵1ダメージ6, 敵0全状態異常(3日)' },
      精錬策数: { '依存・効果': '知力, 敵0全能力-10(7日), 敵0ダメージ5' },
      虚誘掩殺: { '依存・効果': '知力, 敵0混乱(7日), 敵0足止(6日)' },
    },
  };
  const groups = getTacticGroups(['火矢', '軍神', '天下無双', '虛誘掩殺', '精錬策数', '酖毒', '未登録'], details);
  assert.deepEqual(groups, [
    { dependency: '武力', entries: [
      { value: '天下無双', damage: 20 }, { value: '軍神', damage: 15 }, { value: '火矢', damage: null },
    ] },
    { dependency: '知力', entries: [
      { value: '酖毒', damage: 6 }, { value: '精錬策数', damage: 5 }, { value: '虛誘掩殺', damage: null },
    ] },
    { dependency: '詳細情報なし', entries: [{ value: '未登録', damage: null }] },
  ]);
});

test('読みは日本語の順に並び、元の配列は変更しない', () => {
  const rows = [{ '読み': 'リュウビ' }, { '読み': 'カンウ' }, { '読み': 'チョウヒ' }];
  assert.deepEqual(sortOfficers(rows, '読み', 'ascending').map(row => row['読み']), [
    'カンウ', 'チョウヒ', 'リュウビ',
  ]);
  assert.equal(rows[0]['読み'], 'リュウビ');
});

test('能力値は数値として並べ、空欄は両方向で末尾にする', () => {
  const rows = [{ '統率': '9' }, { '統率': '' }, { '統率': '100' }, { '統率': '20' }];
  assert.deepEqual(sortOfficers(rows, '統率', 'descending').map(row => row['統率']), [
    '100', '20', '9', '',
  ]);
  assert.deepEqual(sortOfficers(rows, '統率', 'ascending').map(row => row['統率']), [
    '9', '20', '100', '',
  ]);
});

test('個性を先頭から順に比較し、個性なしは両方向で末尾にする', () => {
  const rows = [
    { name: 'なし' },
    { name: '後', '個性1': '個性A', '個性2': '個性C' },
    { name: '前', '個性1': '個性A', '個性2': '個性B' },
  ];
  assert.deepEqual(sortOfficers(rows, '個性', 'ascending').map(row => row.name), ['前', '後', 'なし']);
  assert.deepEqual(sortOfficers(rows, '個性', 'descending').map(row => row.name), ['後', '前', 'なし']);
});

test('別の列で並べ替えても同値の武将は直前の順序を維持する', () => {
  const rows = [
    { name: 'ア', '統率': '30', '武力': '80', '知力': '70' },
    { name: 'イ', '統率': '90', '武力': '80', '知力': '70' },
    { name: 'ウ', '統率': '50', '武力': '85', '知力': '70' },
    { name: 'エ', '統率': '70', '武力': '80', '知力': '60' },
  ];
  let state = { field: '読み', direction: 'ascending', officers: rows };
  state = changeSort(state, '統率');
  assert.deepEqual(state.officers.map(row => row.name), ['イ', 'エ', 'ウ', 'ア']);
  state = changeSort(state, '武力');
  assert.deepEqual(state.officers.map(row => row.name), ['ウ', 'イ', 'エ', 'ア']);
  state = changeSort(state, '知力');
  assert.deepEqual(state.officers.map(row => row.name), ['ウ', 'イ', 'ア', 'エ']);
  state = changeSort(state, '知力');
  assert.equal(state.direction, 'ascending');
  assert.deepEqual(state.officers.map(row => row.name), ['エ', 'ウ', 'イ', 'ア']);
});

test('一覧に戻る際、同値の武将を含む並び順を復元する', () => {
  const rows = [{ name: 'ア' }, { name: 'イ' }, { name: 'ウ' }];
  assert.deepEqual(restoreOfficerOrder(rows, ['ウ', 'ア', 'イ']), [rows[2], rows[0], rows[1]]);
  assert.throws(() => restoreOfficerOrder(rows, ['ウ', 'ア', 'ア']));
  assert.throws(() => restoreOfficerOrder(rows, ['ウ', 'ア', '不存在']));
});

test('武将ごとのURLから武将を特定し、不正なURLや同名は拒否する', () => {
  const rows = [{ name: '関羽' }, { name: '曹操' }];
  assert.equal(findDetailOfficer(rows, '#officer=%E9%96%A2%E7%BE%BD'), rows[0]);
  assert.throws(() => findDetailOfficer(rows, '#officer='));
  assert.throws(() => findDetailOfficer(rows, '#officer=不存在'));
  assert.throws(() => findDetailOfficer(rows, '#officer=関羽&officer=曹操'));
  assert.throws(() => findDetailOfficer([rows[0], rows[0]], '#officer=関羽'));
});

test('詳細は関連する項目をまとめ、追加項目も省略しない', () => {
  const sections = getDetailSections(['name', '読み', '個性1', '個性5', '戦法1', 'detail_url', '追加項目']);
  const fields = sections.flatMap(section => section.entries.flatMap(([, keys]) => keys));
  assert.equal(fields.length, new Set(fields).size);
  assert.equal(fields.includes('name'), false);
  assert.equal(fields.includes('detail_url'), false);
  assert.ok(['読み', '個性1', '個性5', '戦法1', '追加項目'].every(field => fields.includes(field)));
  assert.deepEqual(
    sections.find(section => section.title === '個性・方針').entries[0][1],
    ['個性1', '個性2', '個性3', '個性4', '個性5'],
  );
  assert.deepEqual(sections.at(-1).entries, [['追加項目', ['追加項目']]]);
});

test('詳細URLは詳細に表示しなくても検索対象に残る', () => {
  const row = { ...officer, detail_url: 'https://example.test/officer/1' };
  assert.equal(matchesOfficer(row, [{ field: 'detail_url', value: 'officer/1' }]), true);
  assert.equal(matchesOfficer(row, [{ field: '', value: 'officer/1' }]), true);
});

test('個性・戦法の表記違いを対応付け、未登録は明示する', () => {
  const details = {
    個性: { 諌止: { 説明: '個性の説明' }, 地理: { 説明: '地理の説明' } },
    戦法: {
      虚誘掩殺: { '戦法(条件)': '虚誘掩殺(賈詡)', '依存・効果': '知力, 敵0混乱(7日), 敵0足止(6日)' },
      軍神: { '戦法(条件)': '軍神(関羽)', '依存・効果': '武力, 敵1ダメージ15, 味0士気+25' },
    },
    陣形: {},
  };
  assert.deepEqual(getReferenceInfo(details, '個性1', '諫止'), {
    title: '諫止', entries: [['説明', '個性の説明']],
  });
  assert.equal(getReferenceInfo(details, '個性2', '地利').entries[0][1], '地理の説明');
  assert.deepEqual(getReferenceInfo(details, '戦法1', '虛誘掩殺'), {
    title: '虚誘掩殺(賈詡)', entries: [['依存・効果', '知力, 敵0混乱(7日), 敵0足止(6日)']],
  });
  assert.equal(getReferenceInfo(details, '戦法1', '軍神').entries[0][1], '武力, 敵1ダメージ15, 味0士気+25');
  assert.equal(getReferenceInfo(details, '戦法2', '未登録').entries[0][1], '詳細情報は登録されていません。');
  assert.equal(getReferenceInfo(details, '個性3', ''), null);
  assert.equal(getReferenceInfo(details, '名前', '人物'), null);
});

test('陣形の詳細は全項目を表示し、空欄と不明値を区別する', () => {
  const details = { 個性: {}, 戦法: {}, 陣形: { 魚鱗: { 機動: '?', 攻軍: '30', 戦法発動: '0' } } };
  const info = getReferenceInfo(details, '陣形1', '魚鱗');
  assert.equal(info.entries.length, 11);
  assert.equal(Object.fromEntries(info.entries)['機動'], '?');
  assert.equal(Object.fromEntries(info.entries)['攻軍'], '30');
  assert.equal(Object.fromEntries(info.entries)['戦法発動'], '0');
  assert.equal(Object.fromEntries(info.entries)['防御'], '—');
});

test('暗号化したデータを復号でき、破損したデータは拒否する', async () => {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify([officer])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const payload = {
    key: key.toString('base64'),
    iv: iv.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
  assert.deepEqual(await decryptOfficers(payload), [officer]);
  encrypted[0] ^= 1;
  payload.ciphertext = encrypted.toString('base64');
  await assert.rejects(decryptOfficers(payload));
});
