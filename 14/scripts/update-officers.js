'use strict';

const fs = require('node:fs');
const { readFileSync } = fs;
const path = require('node:path');
const readline = require('node:readline/promises');
const { decryptOfficers } = require('../app.js');
const {
  loadInputData, encryptData, officerFingerprint, assignStableOfficerIds,
} = require('./build-officers.js');

function officerType(id) {
  return typeof id === 'string' ? /^(pk|bonus)-.+$/.exec(id)?.[1] : undefined;
}

function fieldChanges(previous, current) {
  const keys = new Set([...Object.keys(previous), ...Object.keys(current)]);
  return [...keys].filter(key => key !== '_id' && key !== 'detail_url')
    .sort()
    .flatMap(key => {
      const before = previous[key] ?? '';
      const after = current[key] ?? '';
      return before === after ? [] : [{
        field: key, before, after, emptied: before !== '' && after === '',
      }];
    });
}

function nextOfficerId(type, ids) {
  let maximum = 0;
  for (const id of ids) {
    const match = /^(pk|bonus)-([1-9]\d*)$/.exec(id);
    if (!match || match[1] !== type) continue;
    const number = Number(match[2]);
    if (!Number.isSafeInteger(number)) throw new Error('武将IDの番号が大きすぎます。');
    maximum = Math.max(maximum, number);
  }
  if (!Number.isSafeInteger(maximum + 1)) throw new Error('武将IDの番号が大きすぎます。');
  return `${type}-${maximum + 1}`;
}

function showChanges(output, previous, current) {
  for (const { field, before, after, emptied } of fieldChanges(previous, current)) {
    output(`  ${JSON.stringify(field)}: ${JSON.stringify(before)} → ${JSON.stringify(after)}${emptied ? ' [空欄・項目削除]' : ''}`);
  }
}

async function prepareUpdate(previous, incoming, registry, ask, output) {
  const checkedPrevious = assignStableOfficerIds(previous, registry);
  if (checkedPrevious.some((row, index) => row._id !== previous[index]._id)) {
    throw new Error('公開済み武将データと固定ID台帳が一致しません。');
  }
  const fingerprints = incoming.map(officerFingerprint);
  if (new Set(fingerprints).size !== incoming.length) {
    throw new Error('更新データに重複した武将があります。');
  }

  const byFingerprint = new Map(registry.map(entry => [entry.fingerprint, entry.id]));
  const previousById = new Map(previous.map(row => [row._id, row]));
  const reservedIds = new Set(registry.map(entry => entry.id));
  const usedIds = new Set();
  const updates = new Map();
  const pending = [];

  for (let index = 0; index < incoming.length; index++) {
    const row = incoming[index];
    const type = officerType(row._id);
    if (!type) throw new Error(`武将の種類が不正です: ${row.name}`);
    const id = byFingerprint.get(fingerprints[index]);
    if (!id) {
      pending.push({ row, fingerprint: fingerprints[index], type });
      continue;
    }
    if (officerType(id) !== type || usedIds.has(id)) {
      throw new Error(`武将の種類または固定IDが不正です: ${row.name}`);
    }
    usedIds.add(id);
    if (!previousById.has(id)) pending.push({ row, fingerprint: fingerprints[index], type, registeredId: id });
  }

  async function confirm(message) {
    if ((await ask(message)).trim().toLowerCase() !== 'y') {
      throw new Error('確認が得られなかったため、更新を中止しました。');
    }
  }

  for (const { row, fingerprint, type, registeredId } of pending) {
    let id = registeredId;
    if (!id) {
      const candidates = previous.filter(old =>
        !usedIds.has(old._id) && officerType(old._id) === type && old.name === row.name);
      output(`\n更新対象: ${JSON.stringify(row.name)} (${type})`);
      if (candidates.length) {
        output('同名の未使用候補:');
        for (const candidate of candidates) {
          output(`  ${JSON.stringify(candidate._id)}: ${JSON.stringify(candidate.name)} / 読み ${JSON.stringify(candidate['一覧_読み'] || '—')} / 生年 ${JSON.stringify(candidate['生年'] || '—')} / カテゴリ ${JSON.stringify(candidate.category || '—')}`);
        }
      } else {
        output('同名の未使用候補はありません。');
      }
      const selection = (await ask('確認した既存ID、または新規の場合は new を入力してください: ')).trim();
      if (selection === 'new') {
        id = nextOfficerId(type, reservedIds);
        reservedIds.add(id);
      } else {
        id = selection;
        if (!previousById.has(id) || usedIds.has(id) || officerType(id) !== type) {
          throw new Error(`使用できない固定IDです: ${id}`);
        }
      }
      updates.set(id, fingerprint);
      usedIds.add(id);
    }

    const old = previousById.get(id);
    output(`\n確認: ${JSON.stringify(row.name)} → ${JSON.stringify(id)}${old ? '' : '（新規・再登場）'}`);
    showChanges(output, old || {}, row);
    await confirm('表示した変更と固定IDを承認しますか？ [y/N]: ');
  }

  for (const row of previous) {
    if (usedIds.has(row._id)) continue;
    output(`\n削除: ${JSON.stringify(row.name)} (${JSON.stringify(row._id)})`);
    showChanges(output, row, {});
    await confirm('この武将を公開データから除外しますか？ [y/N]: ');
  }

  const updatedRegistry = registry.map(entry =>
    updates.has(entry.id) ? { ...entry, fingerprint: updates.get(entry.id) } : { ...entry });
  for (const [id, fingerprint] of updates) {
    if (!registry.some(entry => entry.id === id)) updatedRegistry.push({ id, fingerprint });
  }
  const officers = assignStableOfficerIds(incoming, updatedRegistry);
  return { officers, registry: updatedRegistry };
}

function writeUpdate(files, io = fs) {
  for (const file of files) {
    if (!io.readFileSync(file.destination).equals(file.original)) {
      throw new Error(`確認中にファイルが変更されたため、更新を中止しました: ${file.destination}`);
    }
  }
  const directory = io.mkdtempSync(path.join(path.dirname(files[0].destination), '.officer-update-'));
  const written = [];
  let failure;
  let retainBackups = false;
  try {
    const staged = files.map((file, index) => {
      const backup = path.join(directory, `${index}.original`);
      const replacement = path.join(directory, `${index}.new`);
      const mode = io.statSync(file.destination).mode & 0o777;
      io.writeFileSync(backup, file.original, { mode });
      io.writeFileSync(replacement, file.content, { mode });
      return { ...file, backup, replacement };
    });
    for (const file of staged) {
      if (!io.readFileSync(file.destination).equals(file.original)) {
        throw new Error(`確認中にファイルが変更されたため、更新を中止しました: ${file.destination}`);
      }
      io.renameSync(file.replacement, file.destination);
      written.push(file);
    }
  } catch (error) {
    const failures = [];
    for (const file of written.reverse()) {
      try {
        const current = io.readFileSync(file.destination);
        if (current.equals(file.original)) continue;
        if (!current.equals(Buffer.from(file.content))) {
          throw new Error(`更新中にファイルが変更されたため、自動復元できません: ${file.destination}`);
        }
        io.renameSync(file.backup, file.destination);
      } catch (restoreError) {
        failures.push(restoreError);
      }
    }
    if (failures.length) {
      retainBackups = true;
      failure = new AggregateError([error, ...failures], `更新に失敗し、一部のファイルを復元できませんでした。復元用データ: ${directory}`);
    } else {
      failure = error;
    }
  }
  if (!retainBackups) {
    try {
      io.rmSync(directory, { recursive: true, force: true });
    } catch (error) {
      failure = new AggregateError(failure ? [failure, error] : [error], `一時ファイルを削除できませんでした: ${directory}`);
    }
  }
  if (failure) throw failure;
}

async function main() {
  const registryPath = path.resolve(__dirname, '../data/officer-ids.json');
  const originals = [
    registryPath,
    path.resolve(__dirname, '../data/officers.encrypted.js'),
    path.resolve(__dirname, '../data/details.encrypted.js'),
  ].map(destination => ({ destination, original: readFileSync(destination) }));
  const registry = JSON.parse(originals[0].original.toString('utf8'));
  require('../data/officers.encrypted.js');
  const previous = await decryptOfficers(globalThis.OFFICERS_ENCRYPTED);
  const data = loadInputData();
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ask = question => {
      if (!process.stdin.isTTY) throw new Error('更新の確認には対話可能な端末が必要です。');
      return terminal.question(question);
    };
    const result = await prepareUpdate(previous, data.officers, registry, ask, console.log);
    if (JSON.stringify(loadInputData()) !== JSON.stringify(data)) {
      throw new Error('確認中に入力データが変更されたため、更新を中止しました。');
    }
    const encrypted = encryptData({ ...data, officers: result.officers });
    const contents = [`${JSON.stringify(result.registry, null, 2)}\n`, ...encrypted.map(file => file.content)];
    writeUpdate(originals.map((file, index) => ({ ...file, content: contents[index] })));
    for (const { destination } of encrypted) console.log(`暗号化データを生成しました: ${destination}`);
  } finally {
    terminal.close();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('武将データの更新に失敗しました。', error);
    process.exitCode = 1;
  });
}

module.exports = { fieldChanges, nextOfficerId, prepareUpdate, writeUpdate };
