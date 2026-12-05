'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawnSync } = require('child_process');

const REPO = 'opgbl/BotStickers';
const BRANCH = 'main';
const ROOT = path.join(__dirname, '..');
const STATE_FILE = path.join(ROOT, 'config', 'update.json');
const PROTECTED = [
  'baileys_auth_info/', 'node_modules/', '.git/', '.github/',
  // Localized files: keep Arabic UI while upstream code is maintained separately.
  'plugins/menu.js', 'plugins/stickers.js', 'plugins/owner.js', 'plugins/namesticker.js',
  'plugins/recortar.js', 'plugins/toimg.js', 'plugins/tomp4.js',
  'utils/ffmpegQueue.js', 'utils/linkMedia.js', 'utils/rateLimit.js', 'utils/updater.js',
  'index.js', 'start.sh', 'iniciar.bat', 'LEEME.txt', 'SEGURIDAD.txt', 'README.md', 'دليل-العربية.md',
];
const UPDATED = 2;

const headers = { 'User-Agent': 'botstickers-updater', Accept: 'application/vnd.github+json' };

async function get(url, type = 'json') {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return type === 'json' ? res.json() : Buffer.from(await res.arrayBuffer());
}

const api = (p) => get(`https://api.github.com/repos/${REPO}/${p}`);

function blobSha(buf) {
  return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

function sameFile(file, sha) {
  let buf;
  try {
    buf = fs.readFileSync(path.join(ROOT, file));
  } catch {
    return false;
  }
  if (blobSha(buf) === sha) return true;
  return blobSha(Buffer.from(buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')) === sha;
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveState(sha, files) {
  fs.writeFileSync(STATE_FILE, JSON.stringify({ sha, files }, null, 2));
}

const isProtected = (file) => PROTECTED.some((p) => file.startsWith(p));
const isQuiet = (file) => file.startsWith('.github/') || file.endsWith('.md');

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let tries = 0;
    const finish = (value) => {
      resolve(value);
      rl.close();
    };
    const prompt = () => {
      if (++tries > 5) return finish(false);
      rl.question(question, (answer) => {
        const a = answer.trim().toLowerCase();
        if (['s', 'si', 'sí', 'y', 'yes', 'نعم', 'اه', 'آه'].some((v) => a === v || a.startsWith(`${v} `))) return finish(true);
        if (['n', 'no', 'لا', 'لأ'].some((v) => a === v || a.startsWith(`${v} `))) return finish(false);
        console.log('اكتب نعم أو لا.');
        prompt();
      });
    };
    rl.on('close', () => resolve(false));
    prompt();
  });
}

async function changeLog(fromSha, toSha) {
  try {
    const { commits } = await api(`compare/${fromSha}...${toSha}`);
    return commits.slice(-10).reverse().map((c) => c.commit.message.split('\n')[0]);
  } catch {
    return [];
  }
}

async function main() {
  console.log('جارٍ البحث عن تحديثات...');
  const state = readState();
  const commit = await api(`commits/${BRANCH}`);
  const sha = commit.sha;
  if (state.sha === sha) {
    console.log('البوت محدّث.');
    return 0;
  }

  const { tree } = await api(`git/trees/${commit.commit.tree.sha}?recursive=1`);
  const files = tree.filter((f) => f.type === 'blob' && !isProtected(f.path));
  const changed = files.filter((f) => !sameFile(f.path, f.sha));
  const names = new Set(files.map((f) => f.path));
  const removed = (state.files || []).filter((f) => !names.has(f) && !isProtected(f) && fs.existsSync(path.join(ROOT, f)));

  if (![...changed.map((f) => f.path), ...removed].some((f) => !isQuiet(f))) {
    saveState(sha, [...names]);
    console.log('البوت محدّث.');
    return 0;
  }

  const log = state.sha ? await changeLog(state.sha, sha) : [];
  console.log('');
  if (log.length) {
    console.log('يتوفر تحديث للبوت:');
    for (const line of log) console.log(`  - ${line}`);
  } else {
    console.log(`يتوفر تحديث للبوت (${changed.length + removed.length} ملفات تغيّرت).`);
  }

  if (!process.stdin.isTTY) return 0;
  if (!(await ask('هل تريد التحديث الآن؟ اكتب نعم أو لا ثم اضغط Enter: '))) {
    console.log('لم يتم التحديث. سنسألك مرة أخرى عند تشغيل البوت القادم.');
    return 0;
  }

  console.log('جارٍ التنزيل...');
  const downloads = await Promise.all(changed.map(async (f) => {
    const url = `https://raw.githubusercontent.com/${REPO}/${sha}/${f.path.split('/').map(encodeURIComponent).join('/')}`;
    let data = await get(url, 'buffer');
    if (blobSha(data) !== f.sha) throw new Error(`ملف تالف: ${f.path}`);
    if (f.path.endsWith('.bat')) data = Buffer.from(data.toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1');
    return { file: f.path, data };
  }));

  for (const { file, data } of downloads) {
    const dest = path.join(ROOT, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
  }
  for (const file of removed) fs.rmSync(path.join(ROOT, file), { force: true });
  saveState(sha, [...names]);

  if (changed.some((f) => f.path === 'package.json')) {
    console.log('جارٍ تثبيت الاعتماديات الجديدة...');
    const r = spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit', shell: true });
    if (r.status !== 0) console.log('تعذّر تثبيت الاعتماديات. تحقق من اتصال الإنترنت.');
  }
  console.log('تم تحديث البوت.');
  return UPDATED;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.log(`تعذّر تحديث البوت (${e.message}). تحقق من اتصال الإنترنت.`);
    process.exit(0);
  });
