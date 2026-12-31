'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync, rmdirSync, statSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOrCreateKey, removeDetailUrls, officerFingerprint, assignStableOfficerIds } = require('./build-officers.js');

test('固定IDは入力行の順序変更後も人物に対応する', () => {
  const rows = [
    { _id: 'pk-1', name: '劉基', 生年: '1311' },
    { _id: 'pk-2', name: '劉基', 生年: '184' },
  ];
  const registry = rows.map(row => ({ id: row._id, fingerprint: officerFingerprint(row) }));
  const reordered = [
    { ...rows[1], _id: 'pk-1' },
    { ...rows[0], _id: 'pk-2' },
  ];
  assert.deepEqual(assignStableOfficerIds(reordered, registry).map(row => row._id), ['pk-2', 'pk-1']);
});

test('未確認の変更やID台帳の重複は拒否する', () => {
  const row = { _id: 'pk-1', name: '劉備', 生年: '161' };
  const entry = { id: row._id, fingerprint: officerFingerprint(row) };
  assert.throws(() => assignStableOfficerIds([{ ...row, 生年: '162' }], [entry]), /対応を確認/);
  assert.throws(() => assignStableOfficerIds([row], [entry, entry]), /重複/);
  assert.throws(() => assignStableOfficerIds([row, row], [entry]), /重複/);
});

test('武将の種類と固定IDの接頭辞が異なる場合は生成を拒否する', () => {
  const row = { _id: 'bonus-1', name: '劉基', 生年: '1311' };
  const fingerprint = officerFingerprint(row);
  assert.equal(assignStableOfficerIds([row], [{ id: 'bonus-9', fingerprint }])[0]._id, 'bonus-9');
  assert.throws(() => assignStableOfficerIds([row], [{ id: 'pk-9', fingerprint }]), /武将の種類/);
  assert.throws(() => assignStableOfficerIds([row], [{ id: 'other-9', fingerprint }]), /武将の種類/);
});

test('公開済み武将データと固定ID台帳の対応が一致する', async () => {
  const { decryptOfficers } = require('../app.js');
  require('../data/officers.encrypted.js');
  const rows = await decryptOfficers(globalThis.OFFICERS_ENCRYPTED);
  const registry = require('../data/officer-ids.json');
  assert.deepEqual(assignStableOfficerIds(rows, registry).map(row => row._id), rows.map(row => row._id));
});

function keyPathForTest(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'officers-key-test-'));
  const keyPath = path.join(directory, 'key.bin');
  t.after(() => {
    rmSync(keyPath, { force: true });
    rmdirSync(directory);
  });
  return keyPath;
}

test('鍵を作成し、再生成時は同じ鍵を再利用する', t => {
  const keyPath = keyPathForTest(t);
  const key = loadOrCreateKey(keyPath);
  assert.equal(key.length, 32);
  assert.deepEqual(readFileSync(keyPath), key);
  assert.deepEqual(loadOrCreateKey(keyPath), key);
  if (process.platform !== 'win32') {
    assert.equal(statSync(keyPath).mode & 0o777, 0o600);
  }
});

test('不正な長さの既存鍵は上書きせずエラーにする', t => {
  const keyPath = keyPathForTest(t);
  writeFileSync(keyPath, Buffer.from([1]));
  assert.throws(() => loadOrCreateKey(keyPath), /32バイト/);
  assert.deepEqual(readFileSync(keyPath), Buffer.from([1]));
});

test('武将データから詳細URLを除き、他の項目と元データを維持する', () => {
  const rows = [
    { name: '劉備', detail_url: 'https://example.test/1', 説明: '説明' },
    { name: '関羽', detail_url: '' },
    { name: '張飛' },
  ];
  assert.deepEqual(removeDetailUrls(rows), [
    { name: '劉備', 説明: '説明' },
    { name: '関羽' },
    { name: '張飛' },
  ]);
  assert.equal(rows[0].detail_url, 'https://example.test/1');
});
