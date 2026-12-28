'use strict';

const { execFileSync } = require('node:child_process');
const { createCipheriv, randomBytes } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

function loadOrCreateKey(keyPath) {
  let key;
  try {
    key = readFileSync(keyPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    key = randomBytes(32);
    writeFileSync(keyPath, key, { flag: 'wx', mode: 0o600 });
  }
  if (key.length !== 32) {
    throw new Error('鍵ファイルは32バイトである必要があります。');
  }
  return key;
}

function removeDetailUrls(officers) {
  return officers.map(({ detail_url, ...officer }) => officer);
}

if (require.main === module) {
  const root = path.resolve(__dirname, '../..');
  const source = path.join(root, 'tmp', '武将一覧 - 全武将.csv');
  const keyPath = path.join(root, 'tmp', 'officers-key.bin');
  const dataDir = path.join(root, '14', 'data');
  const parser = `
import csv, json, os, re, sys

def read_csv(path, required=()):
    with open(path, encoding='utf-8-sig', newline='') as source:
        reader = csv.DictReader(source, strict=True)
        if not reader.fieldnames or len(set(reader.fieldnames)) != len(reader.fieldnames):
            raise ValueError(f'CSV headers are missing or duplicated: {path}')
        if set(required) - set(reader.fieldnames):
            raise ValueError(f'Required CSV headers are missing: {path}')
        rows = list(reader)
    if not rows or any(None in row or any(value is None for value in row.values()) for row in rows):
        raise ValueError(f'CSV contains empty data or malformed rows: {path}')
    return rows

def index_by(rows, field):
    result = {}
    for row in rows:
        key = row[field]
        if not key or key in result:
            raise ValueError(f'Empty or duplicated {field}: {key}')
        result[key] = row
    return result

officers = read_csv(sys.argv[1])
directory = os.path.dirname(sys.argv[1])
traits = index_by(read_csv(os.path.join(directory, '個性一覧.csv'), ['個性', '説明']), '個性')
formations = index_by(read_csv(os.path.join(directory, '陣形一覧.csv'),
    ['陣形', '機動', '攻軍', '防御', '攻城', '破城', '弓', '一騎',
     '戦法発動', '強化戦法', 'ダメージ戦法', '攻城戦']), '陣形')
tactics = {}
with open(os.path.join(directory, '戦法一覧'), encoding='utf-8-sig', newline='') as source:
    reader = csv.reader(source, delimiter='\\t', strict=True)
    if next(reader) != ['戦法(条件)', '依存, 効果(日数)']:
        raise ValueError('Unexpected tactics header')
    for row in reader:
        if len(row) != 2 or not all(row):
            raise ValueError(f'Invalid tactics row: {reader.line_num}')
        name = re.sub(r'\\([^()]*\\)$', '', row[0])
        if not name or name in tactics:
            raise ValueError(f'Empty or duplicated tactics name: {name}')
        tactics[name] = {'戦法(条件)': row[0], '依存・効果': row[1]}
if not tactics:
    raise ValueError('Tactics data is empty')
print(json.dumps({'officers': officers, 'details': {'個性': traits, '戦法': tactics, '陣形': formations}},
                 ensure_ascii=False, separators=(',', ':')))
`;
  const data = JSON.parse(execFileSync('python3', ['-c', parser, source], { maxBuffer: 64 * 1024 * 1024 }));
  const key = loadOrCreateKey(keyPath);
  for (const [filename, variable, value] of [
    ['officers.encrypted.js', 'OFFICERS_ENCRYPTED', removeDetailUrls(data.officers)],
    ['details.encrypted.js', 'DETAILS_ENCRYPTED', data.details],
  ]) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]);
    const payload = {
      key: key.toString('base64'),
      iv: iv.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
    const destination = path.join(dataDir, filename);
    writeFileSync(destination, `globalThis.${variable} = ${JSON.stringify(payload)};\n`);
    console.log(`暗号化データを生成しました: ${destination}`);
  }
}

module.exports = { loadOrCreateKey, removeDetailUrls };
