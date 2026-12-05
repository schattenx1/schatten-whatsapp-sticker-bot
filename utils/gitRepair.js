'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args[0]}`);
  return r.stdout;
}

const list = (out) => out.split('\0').filter(Boolean);

function hashes(files) {
  if (!files.length) return [];
  return git(['hash-object', '--', ...files]).split('\n').filter(Boolean);
}

function repair() {
  const upstream = git(['rev-parse', '@{u}']).trim();
  if (spawnSync('git', ['merge-base', '--is-ancestor', 'HEAD', upstream], { cwd: ROOT }).status !== 0) return false;

  const remote = new Map();
  for (const entry of list(git(['ls-tree', '-r', '-z', upstream]))) {
    const tab = entry.indexOf('\t');
    remote.set(entry.slice(tab + 1), entry.slice(0, tab).split(' ')[2]);
  }

  const tracked = list(git(['diff', '--name-only', '-z', 'HEAD']));
  const untracked = list(git(['ls-files', '-z', '--others', '--exclude-standard'])).filter((f) => remote.has(f));
  if (!tracked.length && !untracked.length) return false;

  const present = [];
  for (const file of tracked) {
    if (fs.existsSync(path.join(ROOT, file))) present.push(file);
    else if (remote.has(file)) return false;
  }
  const check = [...present, ...untracked];
  const local = hashes(check);
  if (local.length !== check.length || check.some((f, i) => remote.get(f) !== local[i])) return false;

  git(['reset', '-q', '--hard', upstream]);
  return true;
}

let ok = false;
try {
  ok = repair();
} catch {
  ok = false;
}
if (ok) console.log('Los archivos del bot se habían copiado a mano. Se corrigió la instalación.');
process.exit(ok ? 0 : 1);
