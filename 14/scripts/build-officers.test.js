'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync, rmdirSync, statSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOrCreateKey } = require('./build-officers.js');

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
