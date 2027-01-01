'use strict';

const { execFileSync } = require('node:child_process');
const { createCipheriv, createHash, randomBytes } = require('node:crypto');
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

function officerFingerprint(officer) {
  const entries = Object.entries(officer)
    .filter(([key, value]) => key !== '_id' && key !== 'detail_url' && value !== '')
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

function assignStableOfficerIds(officers, registry) {
  if (!Array.isArray(registry)) throw new Error('武将ID台帳の形式が不正です。');
  const byFingerprint = new Map();
  const ids = new Set();
  for (const entry of registry) {
    if (!entry || typeof entry.id !== 'string' || !entry.id
        || typeof entry.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(entry.fingerprint)
        || ids.has(entry.id) || byFingerprint.has(entry.fingerprint)) {
      throw new Error('武将ID台帳に不正な値または重複があります。');
    }
    ids.add(entry.id);
    byFingerprint.set(entry.fingerprint, entry.id);
  }
  const assigned = new Set();
  return officers.map(officer => {
    const fingerprint = officerFingerprint(officer);
    const id = byFingerprint.get(fingerprint);
    if (!id) {
      throw new Error(`武将IDの対応を確認してください: ${officer.name} (${officer._id}), fingerprint: ${fingerprint}`);
    }
    const sourceType = /^(pk|bonus)-.+$/.exec(officer._id)?.[1];
    const idType = /^(pk|bonus)-.+$/.exec(id)?.[1];
    if (!sourceType || sourceType !== idType) {
      throw new Error(`武将の種類と固定IDの対応を確認してください: ${officer.name} (${officer._id}, ${id})`);
    }
    if (assigned.has(id)) throw new Error(`同一の武将データが重複しています: ${officer.name}`);
    assigned.add(id);
    return { ...officer, _id: id };
  });
}

function loadInputData() {
  const root = path.resolve(__dirname, '../..');
  const pkSource = path.join(root, '14', 'tools', 'datadownloader', 'sangokushi14_pk_officers_full.csv');
  const bonusSource = path.join(root, '14', 'tools', 'datadownloader', 'sangokushi14_bonus_officers_full.csv');
  const referenceSource = path.join(root, 'tmp', '武将一覧 - 全武将.csv');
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

def read_officers(path, source):
    rows = read_csv(path, ['名前'])
    result = []
    for row_number, row in enumerate(rows, 1):
        repeated_header = row.get('名前') == '名前' and all(
            row.get(field) == value for field, value in [
                ('一覧_読み', '読み'), ('一覧_統率', '統率'),
                ('一覧_武力', '武力'), ('一覧_知力', '知力'),
            ]
        )
        if repeated_header:
            continue
        name = row.pop('名前')
        if not name:
            raise ValueError(f'Officer name is empty: {path}:{row_number}')
        if 'カテゴリ' in row:
            row['category'] = row.pop('カテゴリ')
        row['name'] = name
        row['_id'] = f'{source}-{row_number}'
        result.append(row)
    if not result:
        raise ValueError(f'Officer data is empty: {path}')
    return result

def index_by(rows, field):
    result = {}
    for row in rows:
        key = row[field]
        if not key or key in result:
            raise ValueError(f'Empty or duplicated {field}: {key}')
        result[key] = row
    return result

officers = read_officers(sys.argv[1], 'pk') + read_officers(sys.argv[2], 'bonus')
all_fields = dict.fromkeys(key for row in officers for key in row)
for row in officers:
    for field in all_fields:
        row.setdefault(field, '')
directory = os.path.dirname(sys.argv[3])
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
  return JSON.parse(execFileSync(
    'python3', ['-c', parser, pkSource, bonusSource, referenceSource],
    { maxBuffer: 64 * 1024 * 1024 },
  ));
}

function encryptData(data) {
  const root = path.resolve(__dirname, '../..');
  const dataDir = path.join(root, '14', 'data');
  const key = loadOrCreateKey(path.join(root, 'tmp', 'officers-key.bin'));
  return [
    ['officers.encrypted.js', 'OFFICERS_ENCRYPTED', removeDetailUrls(data.officers)],
    ['details.encrypted.js', 'DETAILS_ENCRYPTED', data.details],
  ].map(([filename, variable, value]) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]);
    const payload = {
      key: key.toString('base64'),
      iv: iv.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
    return {
      destination: path.join(dataDir, filename),
      content: `globalThis.${variable} = ${JSON.stringify(payload)};\n`,
    };
  });
}

function writeEncryptedData(data) {
  for (const { destination, content } of encryptData(data)) {
    writeFileSync(destination, content);
    console.log(`暗号化データを生成しました: ${destination}`);
  }
}

if (require.main === module) {
  const data = loadInputData();
  const registryPath = path.resolve(__dirname, '../data/officer-ids.json');
  data.officers = assignStableOfficerIds(data.officers, JSON.parse(readFileSync(registryPath, 'utf8')));
  writeEncryptedData(data);
}

module.exports = {
  loadOrCreateKey, removeDetailUrls, officerFingerprint, assignStableOfficerIds,
  loadInputData, encryptData, writeEncryptedData,
};
