'use strict';

// Descarga el video/imagen de un link (TikTok, Facebook, X, YouTube y Pinterest
// con yt-dlp; Instagram con instaloader) y calcula el recorte para que el sticker quede centrado.

const { execFile } = require('child_process');
const { existsSync } = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { filepathTemp } = require('./common');
const { resolveFfmpegPath } = require('./ffmpegBin');
const { execFfmpeg } = require('./ffmpegQueue');

const URL_RE = /https?:\/\/[^\s<>"“”]+/i;
const MAX_DOWNLOAD = '50M';
const MAX_LINK_SECONDS = 120;
// De YouTube se bajan solo los primeros segundos (el sticker usa como mucho 30), así que
// ahí no hay límite de duración.
const YT_SECTION_SECONDS = 31;
const DOWNLOAD_TIMEOUT_MS = 90 * 1000;
const CROPDETECT_TIMEOUT_MS = 30 * 1000;
const BORDER_MIN_PX = 8; // menos que esto no cuenta como borde
const TOP_BIAS = 0.2; // 0 = pegado arriba, 0.5 = centro exacto
const ALLOWED_HOSTS = [
  'tiktok.com',
  'facebook.com', 'fb.com', 'fb.watch',
  'x.com', 'twitter.com',
];
const INSTAGRAM_HOSTS = ['instagram.com', 'instagr.am'];
// Mismos dominios que acepta yt-dlp para Pinterest, más pin.it (links cortos).
const PINTEREST_HOSTS = [
  'com', 'fr', 'de', 'ch', 'jp', 'cl', 'ca', 'it', 'co.uk', 'nz', 'ru', 'com.au', 'at', 'pt', 'co.kr', 'es',
  'com.mx', 'dk', 'ph', 'th', 'com.uy', 'co', 'nl', 'info', 'kr', 'ie', 'vn', 'com.vn', 'ec', 'mx', 'in',
  'pe', 'co.at', 'hu', 'co.in', 'co.nz', 'id', 'com.ec', 'com.py', 'tw', 'be', 'uk', 'com.bo', 'com.pe',
].map((tld) => `pinterest.${tld}`);
const PIN_PATH_RE = /\/pin\/(?:[\w-]+--)?\d+/;
const YOUTUBE_HOSTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com'];
// Un video suelto: watch?v=, /shorts/, /live/, /embed/ o youtu.be/<id>. Canales y listas no.
const YT_ID_RE = /^[\w-]{11}$/;
const SITES_TEXT = 'TikTok, Facebook, X, YouTube, Instagram o Pinterest';
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const IG_SHORTCODE_RE = /\/(?:p|reels?|tv)\/([A-Za-z0-9_-]{5,})/;
const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp']);
const MISSING_MSG = '*⚙️ التنزيل غير متاح*\n\nيجب تثبيت yt-dlp في البوت. تنزيل الروابط غير مفعّل حالياً.';
const IG_MISSING_MSG = '*⚙️ تنزيل Instagram غير متاح*\n\nيجب تثبيت instaloader في البوت.';
const DOWNLOAD_TIMEOUT_MSG = '*❌ انتهت مهلة التنزيل*\n\nاستغرق تنزيل الرابط وقتاً طويلاً. جرّب رابطاً آخر.';
const VIDEO_TOO_BIG_MSG = '*⚠️ تم تجاوز الحد الأقصى لحجم الفيديو*\n\nحجم الفيديو يتجاوز *50 MB*.';
const NOT_A_PIN_MSG = '*⚠️ الرابط ليس Pin*\n\nرابط Pinterest لا يشير إلى Pin.';
const PIN_ERROR_MSG = '*❌ خطأ في Pinterest*\n\nتعذّر تنزيل الـ Pin.';
let ytDlpMissing = false;
let instaloaderMissing = false;

const RECHECK_MS = 30 * 1000;
const lastCheck = { yt: 0, ig: 0 };

function toolExists(bin) {
  return new Promise((resolve) => {
    execFile(bin, ['--version'], { timeout: 30 * 1000 }, (err) => resolve(err?.code !== 'ENOENT'));
  });
}

/** Mensaje si falta el programa que baja ese link, o null si está instalado. */
async function missingToolMsg(url) {
  const ig = isInstagramLink(url);
  const key = ig ? 'ig' : 'yt';
  if (ig ? instaloaderMissing : ytDlpMissing) {
    if (Date.now() - lastCheck[key] >= RECHECK_MS) {
      lastCheck[key] = Date.now();
      if (await toolExists(ig ? instaloaderPath() : ytDlpPath())) {
        if (ig) instaloaderMissing = false;
        else ytDlpMissing = false;
      }
    }
  }
  if (ig) return instaloaderMissing ? IG_MISSING_MSG : null;
  return ytDlpMissing ? MISSING_MSG : null;
}

/** Ruta de yt-dlp: YTDLP_PATH, bin/yt-dlp del proyecto o el del sistema. */
function ytDlpPath() {
  if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
  const local = path.join(__dirname, '..', 'bin', 'yt-dlp');
  return existsSync(local) ? local : 'yt-dlp';
}

/** Ruta de instaloader: INSTALOADER_PATH, bin/instaloader del proyecto o el del sistema. */
function instaloaderPath() {
  if (process.env.INSTALOADER_PATH) return process.env.INSTALOADER_PATH;
  const local = path.join(__dirname, '..', 'bin', 'instaloader');
  return existsSync(local) ? local : 'instaloader';
}

execFile(ytDlpPath(), ['--version'], { timeout: 30 * 1000 }, (err) => {
  if (err?.code === 'ENOENT') ytDlpMissing = true;
});
execFile(instaloaderPath(), ['--version'], { timeout: 30 * 1000 }, (err) => {
  if (err?.code === 'ENOENT') instaloaderMissing = true;
});

function hostMatches(url, hosts) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return hosts.some((d) => host === d || host.endsWith(`.${d}`));
}

function isInstagramLink(url) {
  return hostMatches(url, INSTAGRAM_HOSTS);
}

function isPinterestLink(url) {
  return hostMatches(url, PINTEREST_HOSTS);
}

function isAllowedLink(url) {
  return hostMatches(url, ALLOWED_HOSTS) || hostMatches(url, YOUTUBE_HOSTS)
    || isInstagramLink(url) || isPinterestLink(url) || hostMatches(url, ['pin.it']);
}

function isYouTubeVideoLink(url) {
  const u = new URL(url);
  if (hostMatches(url, ['youtu.be'])) return YT_ID_RE.test(u.pathname.split('/')[1] || '');
  if (u.pathname === '/watch') return YT_ID_RE.test(u.searchParams.get('v') || '');
  const m = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);
  return !!m && YT_ID_RE.test(m[1]);
}

/** Primer link http(s) del texto, o null. */
function findLink(text) {
  const m = String(text || '').match(URL_RE);
  return m ? m[0] : null;
}

/**
 * Quita el link y la palabra "completo" del mensaje.
 * @returns {{ body: string, full: boolean }} body limpio (sigue empezando por el comando) y si pidió el video completo
 */
function parseLinkBody(text) {
  const noLink = String(text || '').replace(URL_RE, ' ');
  const full = /(^|\s)completo(\s|$)/i.test(noLink);
  const body = noLink.replace(/(^|\s)completo(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
  return { body, full };
}

function run(runner, bin, args, timeout) {
  return new Promise((resolve, reject) => {
    runner(bin, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = String(stderr || '');
        err.stdout = String(stdout || '');
        return reject(err);
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/** yt-dlp toma --ffmpeg-location como ruta; si es solo "ffmpeg" (del PATH) lo busca él mismo. */
function ffmpegLocationArgs() {
  const bin = resolveFfmpegPath();
  return path.isAbsolute(bin) || bin.includes('/') || bin.includes('\\') ? ['--ffmpeg-location', bin] : [];
}

function downloadError(err, youtube = false) {
  const msg = String(err.stderr || '').toLowerCase();
  const e = new Error(`yt-dlp: ${(err.stderr || err.message || '').trim().slice(-300)}`);
  if (err.code === 'ENOENT') {
    ytDlpMissing = true;
    e.userMsg = MISSING_MSG;
  }
  else if (err.code === 101) {
    e.userMsg = youtube
      ? '*⚠️ بث مباشر*\n\nلا يمكن إنشاء ملصقات من البثوث المباشرة.'
      : '*⚠️ الفيديو طويل جداً*\n\n› المدة القصوى للفيديو: دقيقتان.\n\nاستعمل فيديو أقصر.';
  }
  else if (err.killed) e.userMsg = DOWNLOAD_TIMEOUT_MSG;
  else if (msg.includes('max-filesize') || msg.includes('larger than max')) e.userMsg = VIDEO_TOO_BIG_MSG;
  else if (youtube && (msg.includes('http error 403') || msg.includes('ffmpeg exited'))) {
    e.userMsg = '*❌ تم حظر التنزيل من YouTube*\n\nقد تكون نسخة yt-dlp قديمة.\n\n_يمكن لمالك البوت تحديثها باستعمال:_\n`pip install -U yt-dlp`';
  }
  else if (msg.includes('http error 429') || msg.includes('http error 403')) e.userMsg = '*🕐 التنزيلات محدودة مؤقتاً*\n\nتفرض المنصة قيوداً مؤقتة على التنزيل. حاول مجدداً بعد بضع دقائق.';
  else if (msg.includes('private') || msg.includes('login') || msg.includes('cookies')) e.userMsg = '*🔒 فيديو مقيّد*\n\nالفيديو خاص أو يتطلب تسجيل الدخول. استعمل رابطاً عاماً.';
  else if (msg.includes('unsupported url')) e.userMsg = `*⚠️ منصة غير مدعومة*\n\nلم يتم التعرف على الرابط. استعمل رابطاً من إحدى المنصات التالية: ${SITES_TEXT}.`;
  else e.userMsg = '*❌ تعذّر تنزيل الرابط*\n\nتأكد أن المحتوى متاح للعامة ثم حاول مجدداً.';
  return e;
}

/**
 * Descarga el link a un archivo temporal.
 * @returns {Promise<{ file: string, isVideo: boolean }>}
 */
async function downloadLink(url) {
  if (!/^https?:\/\//i.test(url)) throw Object.assign(new Error('رابط غير صالح'), { userMsg: '*⚠️ رابط غير صالح*\n\nتأكد من كتابة الرابط بشكل صحيح.' });
  if (!isAllowedLink(url)) {
    throw Object.assign(new Error(`موقع غير مسموح: ${url}`), { userMsg: `*⚠️ موقع غير مسموح*\n\nاستعمل رابطاً من إحدى المنصات التالية: ${SITES_TEXT}.` });
  }
  if (isInstagramLink(url)) return downloadInstagram(url);
  if (hostMatches(url, ['pin.it'])) url = await resolvePinShortLink(url);
  if (hostMatches(url, YOUTUBE_HOSTS) && !isYouTubeVideoLink(url)) {
    throw Object.assign(new Error(`رابط YouTube لا يحتوي على فيديو: ${url}`), { userMsg: '*⚠️ الرابط ليس فيديو*\n\nرابط YouTube لا يشير إلى فيديو. استعمل رابط فيديو أو Shorts.' });
  }
  if (isPinterestLink(url) && !PIN_PATH_RE.test(new URL(url).pathname)) {
    throw Object.assign(new Error(`رابط Pinterest لا يشير إلى Pin: ${url}`), { userMsg: NOT_A_PIN_MSG });
  }
  const youtube = hostMatches(url, YOUTUBE_HOSTS);
  const base = filepathTemp('stk_link', '');
  const args = [
    '--no-playlist', '--no-warnings', '--no-progress',
    '-f', 'b/bv*+ba/bv*', '-S', 'res:540', '--merge-output-format', 'mp4',
    '-N', '4',
    ...(youtube
      ? ['--download-sections', `*0-${YT_SECTION_SECONDS}`, '--break-match-filters', '!is_live']
      : ['--max-filesize', MAX_DOWNLOAD, '--break-match-filters', `duration <=? ${MAX_LINK_SECONDS}`]),
    ...ffmpegLocationArgs(),
    '-o', `${base}.%(ext)s`,
    ...(isPinterestLink(url) ? ['--ignore-no-formats-error', '--print', '%(thumbnails.-1.url)s'] : []),
    '--print', 'after_move:filepath', '--no-simulate',
    '--', url,
  ];
  let result = null;
  try {
    let out;
    try {
      out = await run(execFile, ytDlpPath(), args, DOWNLOAD_TIMEOUT_MS);
    } catch (err) {
      if (isPinterestLink(url) && /no video formats/i.test(err.stderr || '')) {
        const printed = (err.stdout || '').trim().split('\n').pop()?.trim();
        result = await downloadPinterestImage(url, base, printed);
        return result;
      }
      throw downloadError(err, youtube);
    }
    const file = out.stdout.trim().split('\n').pop()?.trim();
    if (!file) {
      throw Object.assign(new Error('لم ينزّل yt-dlp الملف؛ ربما تجاوز الحد الأقصى للحجم (--max-filesize)'), { userMsg: VIDEO_TOO_BIG_MSG });
    }
    if (!existsSync(file)) {
      throw Object.assign(new Error('لم يُنشئ yt-dlp ملفاً بعد التنزيل'), { userMsg: '*❌ خطأ في التنزيل*\n\nتعذّر تنزيل محتوى الرابط.' });
    }
    const ext = path.extname(file).slice(1).toLowerCase();
    result = { file, isVideo: !IMAGE_EXTS.has(ext) };
    return result;
  } finally {
    await removeLeftovers(base, result?.file);
  }
}

/** Borra lo que yt-dlp dejó con ese nombre base (partes sin unir, .part), menos el archivo final. */
async function removeLeftovers(base, keep) {
  const dir = path.dirname(base);
  const prefix = `${path.basename(base)}.`;
  const names = await fsp.readdir(dir).catch(() => []);
  await Promise.all(names
    .filter((n) => n.startsWith(prefix) && path.join(dir, n) !== keep)
    .map((n) => fsp.unlink(path.join(dir, n)).catch(() => {})));
}

/** Sigue un link pin.it hasta el pin de Pinterest. */
async function resolvePinShortLink(url) {
  let finalUrl = null;
  try {
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(15 * 1000) });
    finalUrl = res.url;
  } catch {}
  if (!finalUrl || !isPinterestLink(finalUrl) || !PIN_PATH_RE.test(new URL(finalUrl).pathname)) {
    throw Object.assign(new Error(`رابط pin.it لم يؤدِ إلى Pin: ${url} -> ${finalUrl}`), { userMsg: NOT_A_PIN_MSG });
  }
  return finalUrl;
}

/** Los pines de imagen no tienen video: se baja la imagen original. */
async function downloadPinterestImage(url, base, imageUrl) {
  if (!imageUrl) {
    try {
      const out = await run(execFile, ytDlpPath(), [
        '--no-playlist', '--no-warnings', '--ignore-no-formats-error',
        '--print', '%(thumbnails.-1.url)s', '--', url,
      ], DOWNLOAD_TIMEOUT_MS);
      imageUrl = out.stdout.trim().split('\n').pop()?.trim();
    } catch (err) {
      throw downloadError(err);
    }
  }
  if (!imageUrl || !hostMatches(imageUrl, ['pinimg.com'])) {
    throw Object.assign(new Error(`لم يتم العثور على صورة Pinterest: ${imageUrl}`), { userMsg: PIN_ERROR_MSG });
  }
  let ext = path.extname(new URL(imageUrl).pathname).slice(1).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) ext = 'jpg';
  const file = `${base}.${ext}`;
  try {
    const res = await fetch(imageUrl, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get('content-length')) > MAX_DOWNLOAD_BYTES) throw Object.assign(new Error('الحجم كبير جداً'), { tooBig: true });
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_DOWNLOAD_BYTES) throw Object.assign(new Error('الحجم كبير جداً'), { tooBig: true });
    await fsp.writeFile(file, buf);
  } catch (err) {
    await fsp.unlink(file).catch(() => {});
    throw Object.assign(new Error(`خطأ في صورة Pinterest: ${err.message}`), {
      userMsg: err.tooBig ? '*⚠️ تم تجاوز الحد الأقصى لحجم الصورة*\n\nحجم الصورة يتجاوز *50 MB*.' : PIN_ERROR_MSG,
    });
  }
  return { file, isVideo: ext === 'gif' };
}

/** Código del post (/p/, /reel/, /tv/). Los links /share/ se siguen hasta el post. */
async function instagramShortcode(url) {
  const { pathname } = new URL(url);
  let m = pathname.match(IG_SHORTCODE_RE);
  if (!m && pathname.startsWith('/share/')) {
    try {
      const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(15 * 1000) });
      m = new URL(res.url).pathname.match(IG_SHORTCODE_RE);
    } catch {}
  }
  return m ? m[1] : null;
}

function instaloaderError(err) {
  const msg = String(err.stderr || '').toLowerCase();
  const e = new Error(`instaloader: ${(err.stderr || err.message || '').trim().slice(-300)}`);
  if (err.code === 'ENOENT') {
    instaloaderMissing = true;
    e.userMsg = IG_MISSING_MSG;
  }
  else if (err.killed) e.userMsg = DOWNLOAD_TIMEOUT_MSG;
  else if (msg.includes('429') || msg.includes('please wait')) e.userMsg = '*🕐 تنزيلات Instagram محدودة مؤقتاً*\n\nيفرض Instagram قيوداً مؤقتة على التنزيل. حاول مجدداً بعد بضع دقائق.';
  else if (msg.includes('login') || msg.includes('private') || msg.includes('401') || msg.includes('403')) e.userMsg = '*🔒 منشور مقيّد*\n\nالمنشور خاص أو يتطلب تسجيل الدخول. استعمل منشوراً متاحاً للعامة.';
  else e.userMsg = '*❌ خطأ في تنزيل Instagram*\n\nتأكد أن المنشور متاح للعامة ثم حاول مجدداً.';
  return e;
}

/** Baja un post o reel público de Instagram con instaloader (de un carrusel, solo el primero). */
async function downloadInstagram(url) {
  if (/\/stories\//i.test(new URL(url).pathname)) {
    throw Object.assign(new Error('رابط قصة Instagram'), { userMsg: '*🔒 قصص Instagram مقيّدة*\n\nتتطلب القصص تسجيل الدخول. استعمل منشوراً أو Reel متاحاً للعامة.' });
  }
  const shortcode = await instagramShortcode(url);
  if (!shortcode) {
    throw Object.assign(new Error(`رابط Instagram لا يشير إلى منشور: ${url}`), { userMsg: '*⚠️ الرابط ليس منشوراً*\n\nرابط Instagram لا يشير إلى منشور أو Reel.' });
  }
  const dir = filepathTemp('stk_ig', '');
  try {
    try {
      await run(execFile, instaloaderPath(), [
        '--quiet', '--no-metadata-json', '--no-captions', '--no-video-thumbnails', '--no-compress-json',
        '--slide', '1', '--max-connection-attempts', '2', '--request-timeout', '30',
        '--dirname-pattern', dir, '--filename-pattern', 'post',
        '--', `-${shortcode}`,
      ], DOWNLOAD_TIMEOUT_MS);
    } catch (err) {
      throw instaloaderError(err);
    }
    const names = await fsp.readdir(dir).catch(() => []);
    const name = names.find((n) => n.toLowerCase().endsWith('.mp4'))
      || names.find((n) => IMAGE_EXTS.has(path.extname(n).slice(1).toLowerCase()));
    if (!name) throw Object.assign(new Error('لم يُنشئ instaloader ملفاً بعد التنزيل'), { userMsg: '*❌ خطأ في Instagram*\n\nتعذّر تنزيل محتوى الرابط.' });
    const ext = path.extname(name).slice(1).toLowerCase();
    const file = `${dir}.${ext}`;
    await fsp.rename(path.join(dir, name), file);
    if ((await fsp.stat(file)).size > MAX_DOWNLOAD_BYTES) {
      await fsp.unlink(file).catch(() => {});
      throw Object.assign(new Error('حجم ملف Instagram يتجاوز الحد المسموح'), { userMsg: VIDEO_TOO_BIG_MSG });
    }
    return { file, isVideo: !IMAGE_EXTS.has(ext) };
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Detecta bordes negros/barras con cropdetect sobre los primeros segundos.
 * @returns {Promise<string|null>} filtro "crop=w:h:x:y" o null si no hay bordes
 */
async function detectBorders(file) {
  try {
    const { stderr } = await run(execFfmpeg, resolveFfmpegPath(), [
      '-hide_banner', '-t', '4', '-i', file, '-vf', 'cropdetect=limit=24:round=2:reset=0', '-an', '-f', 'null', '-',
    ], CROPDETECT_TIMEOUT_MS);
    const all = [...stderr.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)];
    if (!all.length) return null;
    const [, w, h, x, y] = all[all.length - 1].map(Number);
    if (w < 32 || h < 32) return null; // video casi todo negro: mejor no recortar
    const src = stderr.match(/Video:.*?(\d{2,5})x(\d{2,5})/);
    if (src && Number(src[1]) - w <= BORDER_MIN_PX && Number(src[2]) - h <= BORDER_MIN_PX) return null; // sin bordes reales
    return `crop=${w}:${h}:${x}:${y}`;
  } catch {
    return null;
  }
}

/**
 * Filtro previo al escalado del sticker: quita bordes y, salvo que pidan "completo",
 * recorta un cuadrado. En videos horizontales queda centrado; en verticales se carga
 * hacia arriba (TOP_BIAS) porque ahí suelen ir las caras.
 */
async function buildLinkFilter(file, full) {
  const parts = [];
  const borders = await detectBorders(file);
  if (borders) parts.push(borders);
  if (!full) parts.push(`crop='min(iw,ih)':'min(iw,ih)':'(iw-ow)/2':'(ih-oh)*${TOP_BIAS}'`);
  return parts.join(',') || null;
}

module.exports = {
  findLink, isAllowedLink, parseLinkBody, downloadLink, buildLinkFilter, missingToolMsg, MISSING_MSG, IG_MISSING_MSG, SITES_TEXT,
};
