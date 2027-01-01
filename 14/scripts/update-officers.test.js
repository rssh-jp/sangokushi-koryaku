'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { officerFingerprint } = require('./build-officers.js');
const { fieldChanges, nextOfficerId, prepareUpdate, writeUpdate } = require('./update-officers.js');

const entryFor = row => ({ id: row._id, fingerprint: officerFingerprint(row) });

function answers(values) {
  const remaining = [...values];
  return async () => {
    assert.ok(remaining.length, '想定外の確認がありました。');
    return remaining.shift();
  };
}

test('内容が変わらない武将は行順が変わっても確認せず固定IDを維持する', async () => {
  const previous = [
    { _id: 'pk-1', name: '甲', 生年: '100' },
    { _id: 'pk-2', name: '乙', 生年: '200' },
  ];
  const incoming = [
    { ...previous[1], _id: 'pk-1' },
    { ...previous[0], _id: 'pk-2' },
  ];
  const registry = previous.map(entryFor);
  const result = await prepareUpdate(previous, incoming, registry, answers([]), () => {});
  assert.deepEqual(result.officers.map(row => row._id), ['pk-2', 'pk-1']);
  assert.deepEqual(result.registry, registry);
});

test('変更と空欄を表示して承認された人物だけ固定ID台帳を更新する', async () => {
  const previous = [{ _id: 'pk-2', name: '甲', 生年: '100', 父親1: '父' }];
  const incoming = [{ _id: 'pk-1', name: '甲', 生年: '100', 父親1: '' }];
  const registry = previous.map(entryFor);
  const output = [];
  const result = await prepareUpdate(previous, incoming, registry, answers(['pk-2', 'y']), line => output.push(line));
  assert.equal(result.officers[0]._id, 'pk-2');
  assert.equal(result.registry[0].fingerprint, officerFingerprint(incoming[0]));
  assert.equal(registry[0].fingerprint, officerFingerprint(previous[0]));
  assert.ok(output.some(line => line.includes('父親1') && line.includes('父') && line.includes('[空欄・項目削除]')));
});

test('同名の別人は承認されたIDにそれぞれ対応付ける', async () => {
  const previous = [
    { _id: 'pk-1', name: '同名', 生年: '100', 政治: '10' },
    { _id: 'pk-2', name: '同名', 生年: '200', 政治: '20' },
  ];
  const incoming = [
    { _id: 'pk-1', name: '同名', 生年: '200', 政治: '21' },
    { _id: 'pk-2', name: '同名', 生年: '100', 政治: '11' },
  ];
  const result = await prepareUpdate(previous, incoming, previous.map(entryFor),
    answers(['pk-2', 'y', 'pk-1', 'y']), () => {});
  assert.deepEqual(result.officers.map(row => row._id), ['pk-2', 'pk-1']);
});

test('誤ったIDや確認拒否では変更を反映しない', async () => {
  const previous = [{ _id: 'pk-1', name: '甲', 生年: '100', 父親1: '父' }];
  const incoming = [{ _id: 'pk-1', name: '甲', 生年: '100' }];
  const registry = previous.map(entryFor);
  const original = structuredClone(registry);
  await assert.rejects(prepareUpdate(previous, incoming, registry, answers(['bonus-1']), () => {}), /使用できない固定ID/);
  await assert.rejects(prepareUpdate(previous, incoming, registry, answers(['pk-1', 'n']), () => {}), /更新を中止/);
  assert.deepEqual(registry, original);
  assert.deepEqual(fieldChanges(previous[0], incoming[0]), [
    { field: '父親1', before: '父', after: '', emptied: true },
  ]);
});

test('新規武将のIDは削除済みIDを再利用せず、承認後に追加する', async () => {
  const old = { _id: 'pk-1', name: '甲' };
  const incoming = [old, { _id: 'pk-2', name: '新規' }];
  const registry = [entryFor(old), { id: 'pk-9', fingerprint: officerFingerprint({ name: '削除済み' }) }];
  const result = await prepareUpdate([old], incoming, registry, answers(['new', 'y']), () => {});
  assert.equal(result.officers[1]._id, 'pk-10');
  assert.equal(result.registry.find(entry => entry.id === 'pk-9').fingerprint, registry[1].fingerprint);
  assert.equal(nextOfficerId('bonus', new Set(['pk-10', 'bonus-3'])), 'bonus-4');
});

test('武将の削除も内容を表示して承認を求める', async () => {
  const previous = [{ _id: 'pk-1', name: '甲', 生年: '100' }];
  const output = [];
  await assert.rejects(prepareUpdate(previous, [], previous.map(entryFor), answers(['n']), line => output.push(line)), /更新を中止/);
  assert.ok(output.some(line => line.includes('削除') && line.includes('甲')));
  assert.ok(output.some(line => line.includes('生年') && line.includes('100') && line.includes('[空欄・項目削除]')));
});

test('確認中のファイル変更を検出し、出力を上書きしない', () => {
  const state = new Map([['a', Buffer.from('元')], ['b', Buffer.from('外部変更')]]);
  const io = { readFileSync: name => state.get(name), writeFileSync: (name, value) => state.set(name, Buffer.from(value)) };
  const files = [
    { destination: 'a', original: Buffer.from('元'), content: '新' },
    { destination: 'b', original: Buffer.from('元'), content: '新' },
  ];
  assert.throws(() => writeUpdate(files, io), /確認中にファイルが変更/);
  assert.equal(state.get('a').toString(), '元');
  assert.equal(state.get('b').toString(), '外部変更');
});

test('出力途中のエラーでは書き込み済みファイルを復元する', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'officer-update-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const a = path.join(directory, 'a');
  const b = path.join(directory, 'b');
  fs.writeFileSync(a, '元a');
  fs.writeFileSync(b, '元b');
  const io = {
    ...fs,
    renameSync: (from, to) => {
      if (to === b) throw new Error('書き込み失敗');
      fs.renameSync(from, to);
    },
  };
  const files = [
    { destination: a, original: Buffer.from('元a'), content: '新a' },
    { destination: b, original: Buffer.from('元b'), content: '新b' },
  ];
  assert.throws(() => writeUpdate(files, io), /書き込み失敗/);
  assert.equal(fs.readFileSync(a, 'utf8'), '元a');
  assert.equal(fs.readFileSync(b, 'utf8'), '元b');
});

test('一時ファイルへの部分書き込みが失敗しても元ファイルは壊れない', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'officer-update-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const destination = path.join(directory, 'a');
  fs.writeFileSync(destination, '元のデータ');
  const io = {
    ...fs,
    writeFileSync: (name, value, options) => {
      if (path.basename(name) === '0.new') {
        fs.writeFileSync(name, '部分', options);
        throw new Error('書き込み失敗');
      }
      fs.writeFileSync(name, value, options);
    },
  };
  assert.throws(() => writeUpdate([
    { destination, original: Buffer.from('元のデータ'), content: '新しいデータ' },
  ], io), /書き込み失敗/);
  assert.equal(fs.readFileSync(destination, 'utf8'), '元のデータ');
  assert.deepEqual(fs.readdirSync(directory), ['a']);
});

test('復元前に別の変更があった場合は上書きせず元データを残す', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'officer-update-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const a = path.join(directory, 'a');
  const b = path.join(directory, 'b');
  fs.writeFileSync(a, '元a');
  fs.writeFileSync(b, '元b');
  const io = {
    ...fs,
    renameSync: (from, to) => {
      if (to === b) {
        fs.writeFileSync(a, '外部変更');
        throw new Error('書き込み失敗');
      }
      fs.renameSync(from, to);
    },
  };
  assert.throws(() => writeUpdate([
    { destination: a, original: Buffer.from('元a'), content: '新a' },
    { destination: b, original: Buffer.from('元b'), content: '新b' },
  ], io), /復元用データ/);
  assert.equal(fs.readFileSync(a, 'utf8'), '外部変更');
  const backupDirectory = fs.readdirSync(directory).find(name => name.startsWith('.officer-update-'));
  assert.ok(backupDirectory);
  assert.equal(fs.readFileSync(path.join(directory, backupDirectory, '0.original'), 'utf8'), '元a');
});
