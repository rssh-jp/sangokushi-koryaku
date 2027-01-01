'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCipheriv, randomBytes } = require('node:crypto');
const {
  matchesOfficer, sortOfficers, changeSort, restoreOfficerOrder, findDetailOfficer,
  categoryFields, getCategoryOptions, getTacticGroups, getDetailSections, getReferenceInfo, decryptOfficers,
  getOfficerDisplayNames, parseOwnedOfficers, serializeOwnedOfficers, matchesOwnership,
  getOfficerType, matchesOfficerType,
  encodeOwnershipCode, decodeOwnershipCode,
} = require('./app.js');

const officer = { name: '劉備', '読み': 'リュウビ', '統率': '78', '個性1': '仁政', '説明': '' };

test('保持武将は固定IDで保存・復元し、未知のIDも保持する', () => {
  const ids = new Set(['pk-1', 'bonus-1', 'unknown']);
  assert.deepEqual(parseOwnedOfficers(serializeOwnedOfficers(ids)), ids);
});

test('不正な保持武将ファイルを拒否する', () => {
  for (const data of ['invalid', '{}', '{"version":2,"officers":[]}',
    '{"version":1,"officers":["pk-1","pk-1"]}', '{"version":1,"officers":[1]}']) {
    assert.throws(() => parseOwnedOfficers(data));
  }
});

test('保持状態コードは同名・未知の武将IDを欠落させず復元できる', () => {
  for (const ids of [
    new Set(), new Set(['pk-1']), new Set(['pk-931', 'bonus-73']),
    new Set(['pk-1', 'pk-2', 'pk-3', 'pk-10', 'bonus-7', '未知のID', 'pk-01', 'pk-2147483648']),
    new Set(['pk-1', 'pk-2147483647']),
  ]) {
    assert.deepEqual(decodeOwnershipCode(` ${encodeOwnershipCode(ids)} `), ids);
  }
  const legacy = new Set(['pk-1', 'unknown']);
  assert.deepEqual(decodeOwnershipCode(serializeOwnedOfficers(legacy)), legacy);
});

test('保持状態コードは人数に応じて短い表現を選ぶ', () => {
  const ids = require('./data/officer-ids.json').map(entry => entry.id);
  const half = new Set(ids.filter((_, index) => index % 2 === 0));
  const all = new Set(ids);
  const bitmapBound = ['pk-', 'bonus-'].reduce((length, prefix) => {
    const max = Math.max(0, ...[...half].filter(id => id.startsWith(prefix)).map(id => Number(id.slice(prefix.length))));
    return length + Math.ceil(Math.ceil(max / 8) * 4 / 3);
  }, 17);
  assert.ok(encodeOwnershipCode(new Set([ids[0]])).length <= 25);
  assert.ok(encodeOwnershipCode(half).length <= bitmapBound);
  assert.ok(encodeOwnershipCode(all).length <= 40);
  assert.deepEqual(decodeOwnershipCode(encodeOwnershipCode(half)), half);
  assert.deepEqual(decodeOwnershipCode(encodeOwnershipCode(all)), all);
});

test('様々な保持パターンをコードにして復元できる', () => {
  const ids = require('./data/officer-ids.json').map(entry => entry.id);
  for (let seed = 0; seed < 20; seed++) {
    const selected = new Set(ids.filter((_, index) => ((index * 97 + seed * 31) % 101) < seed * 5));
    assert.deepEqual(decodeOwnershipCode(encodeOwnershipCode(selected)), selected);
  }
});

test('不正または途中で切れた保持状態コードを拒否する', () => {
  const valid = encodeOwnershipCode(new Set(['pk-1']));
  for (const code of ['', 'S14.2.d.d.', valid.slice(0, -1), `${valid.slice(0, -1)}!`,
    'S14.1.d_.d..sTHOKg', 'S14.1.dgA.d..UFGh0Q', 'S14.1.rAQ.d..m0bNbA', 'S14.1.rAcGEPQ.d..x8xFsQ',
    'S14.1.d.d.e30.2oeROQ', '{"version":1,"officers":[1]}']) {
    assert.throws(() => decodeOwnershipCode(code));
  }
});

test('保持状態の絞り込みは既存検索と組み合わせ、同名も別IDで区別する', () => {
  const owned = new Set(['pk-1']);
  const first = { _id: 'pk-1', name: '劉基', 生年: '184' };
  const second = { _id: 'bonus-1', name: '劉基', 生年: '1311' };
  const matching = [{ field: 'name', value: '劉基' }, { field: '生年', value: 'なし' }];
  const nonmatching = [{ field: 'name', value: '関羽' }];
  assert.equal(matchesOwnership(first, matching, 'owned', owned), true);
  assert.equal(matchesOwnership(second, matching, 'owned', owned), false);
  assert.equal(matchesOwnership(second, matching, 'unowned', owned), true);
  assert.equal(matchesOwnership(first, nonmatching, 'owned', owned), false);
  assert.equal(matchesOwnership(second, matching, 'all', owned), true);
});

test('武将の種類は同名でも固定IDで区別し、保持状態と文字列検索を組み合わせる', () => {
  const pk = { _id: 'pk-1', name: '劉基' };
  const bonus = { _id: 'bonus-1', name: '劉基' };
  const owned = new Set(['bonus-1']);
  const matches = (row, type, ownership, name) =>
    matchesOfficerType(row, type) && matchesOwnership(row, [{ field: 'name', value: name }], ownership, owned);
  assert.equal(matches(pk, 'all', 'all', '劉'), true);
  assert.equal(matches(bonus, 'bonus', 'owned', '劉'), true);
  assert.equal(matches(pk, 'bonus', 'all', '劉'), false);
  assert.equal(matches(bonus, 'pk', 'all', '劉'), false);
  assert.equal(matches(pk, 'pk', 'unowned', '劉'), true);
  assert.equal(matches(bonus, 'bonus', 'unowned', '劉'), false);
  assert.equal(matches(bonus, 'bonus', 'owned', '曹'), false);
});

test('武将の種類を判別できないIDはどちらにも分類しない', () => {
  for (const id of [undefined, '', 'bonus-', 'pk-', 'other-1']) {
    const row = { _id: id };
    assert.equal(getOfficerType(row), null);
    assert.equal(matchesOfficerType(row, 'all'), true);
    assert.equal(matchesOfficerType(row, 'bonus'), false);
    assert.equal(matchesOfficerType(row, 'pk'), false);
  }
});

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

test('全項目検索では内部レコードIDを検索対象にしない', () => {
  assert.equal(matchesOfficer({ name: '劉備', _id: 'pk-123' }, [{ field: '', value: 'pk-123' }]), false);
});

test('全項目検索では文字化け列や不要な台詞列も検索対象にしない', () => {
  assert.equal(matchesOfficer({
    name: '尹大目',
    'зµ±зОЗ': '4',
    '兄者……張飛…… 誓いを果たせず……': '不要な台詞',
  }, [{ field: '', value: '不要な台詞' }]), false);
});

test('更新データの文字化け列は全項目検索に含めない', () => {
  const fields = [
    'šÁ▒šÄç', 'ŠşŽňŐŤ', 'ščąňŐŤ', 'Šö┐Š▓╗', 'ÚşůňŐŤ', 'ńŞ╗šżę', 'Šö┐šşľ',
    'зөұзҺҮ', 'жӯҰеҠӣ', 'зҹҘеҠӣ', 'ж”ҝжІ»', 'йӯ…еҠӣ', 'дё»зҫ©', 'ж”ҝзӯ–',
  ];
  for (const field of fields) {
    assert.equal(matchesOfficer({ name: '武将', [field]: '検索対象外' }, [
      { field: '', value: '検索対象外' },
    ]), false, field);
  }
});

test('全項目検索では詳細取得済みフラグとCE政策を検索対象にしない', () => {
  assert.equal(matchesOfficer({
    name: '劉備',
    '詳細取得済': '1',
    CE政策1: 'CE政策の値',
  }, [{ field: '', value: 'CE政策の値' }]), false);
  assert.equal(matchesOfficer({
    name: '劉備',
    '詳細取得済': '1',
  }, [{ field: '', value: '詳細取得済' }]), false);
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

test('一覧の読み順には武将名の読みを使う', () => {
  const rows = [
    { name: '劉備', '一覧_読み': 'リュウビ', 読み: 'トク' },
    { name: '関羽', '一覧_読み': 'カンウ', 読み: 'ウンチョウ' },
  ];
  assert.deepEqual(sortOfficers(rows, '読み', 'ascending').map(row => row.name), ['関羽', '劉備']);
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

test('同名の別人も内部IDで一覧の順序を復元できる', () => {
  const rows = [
    { name: '劉基', _id: 'pk-1' },
    { name: '劉基', _id: 'bonus-1' },
  ];
  assert.deepEqual(restoreOfficerOrder(rows, ['bonus-1', 'pk-1']), [rows[1], rows[0]]);
  assert.throws(() => restoreOfficerOrder(rows, ['劉基', '劉基']));
});

test('武将ごとのURLから武将を特定し、不正なURLや同名は拒否する', () => {
  const rows = [{ name: '関羽' }, { name: '曹操' }];
  assert.equal(findDetailOfficer(rows, '#officer=%E9%96%A2%E7%BE%BD'), rows[0]);
  assert.throws(() => findDetailOfficer(rows, '#officer='));
  assert.throws(() => findDetailOfficer(rows, '#officer=不存在'));
  assert.throws(() => findDetailOfficer(rows, '#officer=関羽&officer=曹操'));
  assert.throws(() => findDetailOfficer([rows[0], rows[0]], '#officer=関羽'));
});

test('同名の別人はURLの内部IDで特定し、旧形式の名前だけのURLは拒否する', () => {
  const rows = [
    { name: '劉基', _id: 'pk-1' },
    { name: '劉基', _id: 'bonus-1' },
  ];
  assert.equal(findDetailOfficer(rows, '#officer=%E5%8A%89%E5%9F%BA&id=bonus-1'), rows[1]);
  assert.throws(() => findDetailOfficer(rows, '#officer=%E5%8A%89%E5%9F%BA'));
  assert.throws(() => findDetailOfficer(rows, '#officer=%E5%8A%89%E5%9F%BA&id=missing'));
});

test('同名武将の表示名に生年やカテゴリを添えて区別する', () => {
  const rows = [
    { name: '劉基', _id: 'pk-1', 生年: '184' },
    { name: '劉基', _id: 'bonus-1', 生年: '-', category: 'おまけ武将（CE）' },
    { name: '関羽', _id: 'pk-2', 生年: '160' },
  ];
  const names = getOfficerDisplayNames(rows);
  assert.equal(names.get('pk-1'), '劉基（184年生）');
  assert.equal(names.get('bonus-1'), '劉基（おまけ武将（CE））');
  assert.equal(names.get('pk-2'), '関羽');
});

test('詳細は関連する項目をまとめる', () => {
  const sections = getDetailSections(['name', '読み', '個性1', '個性5', '戦法1', '追加項目']);
  const fields = sections.flatMap(section => section.entries.flatMap(([, keys]) => keys));
  assert.equal(fields.length, new Set(fields).size);
  assert.equal(fields.includes('name'), false);
  assert.ok(['読み', '個性1', '個性5', '戦法1'].every(field => fields.includes(field)));
  assert.deepEqual(
    sections.find(section => section.title === '個性・方針').entries[0][1],
    ['個性1', '個性2', '個性3', '個性4', '個性5'],
  );
  assert.equal(fields.includes('追加項目'), false);
});

test('CSVの一覧読みと字の読みを別項目として詳細に表示し、内部IDを除外する', () => {
  const sections = getDetailSections(['name', '_id', '一覧_読み', '読み', '字']);
  const entries = sections.flatMap(section => section.entries);
  assert.deepEqual(entries.slice(0, 3), [
    ['読み', ['一覧_読み']],
    ['字', ['字']],
    ['字の読み', ['読み']],
  ]);
  assert.equal(sections.some(section => section.entries.flat().includes('_id')), false);
});

test('番号付きデータを項目別にまとめ、文字化け列は詳細から除外する', () => {
  const sections = getDetailSections([
    'name', '個性6', '戦法8', 'CE政策1', 'CE政策2',
    '親愛1', '親愛2', '親愛10', '嫌悪1', '被親愛1', '被嫌悪1',
    '世代2_人物1', '世代2_番号', '世代1_人物2', '世代1_番号', 'зµ±зОЗ',
    '兄者……張飛…… 誓いを果たせず……', '朱元璋(シュゲンショウ)',
  ]);
  const findEntry = (sectionName, label) => sections
    .find(section => section.title === sectionName).entries.find(entry => entry[0] === label);
  assert.deepEqual(findEntry('個性・方針', '個性')[1], ['個性1', '個性2', '個性3', '個性4', '個性5', '個性6']);
  assert.equal(findEntry('個性・方針', 'CE政策'), undefined);
  assert.deepEqual(findEntry('戦法・陣形', '戦法')[1], [
    '戦法1', '戦法2', '戦法3', '戦法4', '戦法5', '戦法6', '戦法7', '戦法8',
  ]);
  const relationships = sections.find(section => section.title === '人物関係').entries;
  assert.deepEqual(relationships.find(([label]) => label === '親愛武将')[1], ['親愛1', '親愛2', '親愛10']);
  assert.deepEqual(relationships.find(([label]) => label === '嫌悪武将')[1], ['嫌悪1']);
  assert.deepEqual(relationships.find(([label]) => label === '被親愛')[1], ['被親愛1']);
  assert.deepEqual(relationships.find(([label]) => label === '被嫌悪')[1], ['被嫌悪1']);
  assert.equal(sections.flatMap(section => section.entries.flatMap(([, keys]) => keys)).includes('зµ±зОЗ'), false);
  const visibleFields = sections.flatMap(section => section.entries.flatMap(([, keys]) => keys));
  assert.equal(visibleFields.includes('兄者……張飛…… 誓いを果たせず……'), false);
  assert.equal(visibleFields.includes('朱元璋(シュゲンショウ)'), false);
});

test('詳細画面では世代、説明、その他を表示せず検索対象に残す', () => {
  const sections = getDetailSections([
    'name', '性別', '一覧_性別', '統率', '一覧_統率', '世代1_人物1',
    '説明', '列伝', '一覧_相性', '相性', '義理',
  ]);
  const abilityFields = sections.find(section => section.title === '能力').entries.flatMap(([, keys]) => keys);
  const visibleFields = sections.flatMap(section => section.entries.flatMap(([, keys]) => keys));
  assert.ok(abilityFields.includes('統率'));
  for (const title of ['世代', '説明', 'その他']) {
    assert.equal(sections.some(section => section.title === title), false);
  }
  for (const field of ['世代1_人物1', '説明', '列伝', '一覧_相性', '相性', '義理', '一覧_統率']) {
    assert.equal(visibleFields.includes(field), false);
    assert.equal(matchesOfficer({ [field]: '検索値' }, [{ field: '', value: '検索値' }]), true);
  }
});

test('複数の子供列は人物関係の子供にまとめる', () => {
  const sections = getDetailSections(['子供2', '子供1']);
  assert.deepEqual(sections.find(section => section.title === '人物関係').entries, [
    ['子供', ['子供1', '子供2']],
  ]);
});

test('公開データは両CSVの武将を統合し、重複見出しを除外して詳細URLを含めない', async () => {
  require('./data/officers.encrypted.js');
  const rows = await decryptOfficers(globalThis.OFFICERS_ENCRYPTED);
  assert.ok(rows.some(row => matchesOfficerType(row, 'pk')));
  assert.ok(rows.some(row => matchesOfficerType(row, 'bonus')));
  assert.ok(rows.every(row => matchesOfficerType(row, 'pk') || matchesOfficerType(row, 'bonus')));
  assert.equal(new Set(rows.map(row => row._id)).size, rows.length);
  assert.equal(rows.filter(row => row.name === '名前').length, 0);
  assert.ok(rows.every(row => !Object.hasOwn(row, 'detail_url')));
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
  assert.equal(getReferenceInfo(details, '個性6', '諌止').title, '諌止');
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
