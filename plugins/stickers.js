'use strict';

const fs = require('fs').promises;
const { existsSync } = require('fs');
const crypto = require('crypto');
const ffmpeg = require('fluent-ffmpeg');
const webp = require('node-webpmux');
const logger = require('../utils/logger');
const { getSetting, STICKER_SECONDS, stickerSeconds } = require('../config/settings');
const { downloadContentFromMessage } = require('../utils/baileys');
const { sendReaction, getMessageContent, unwrapMessage, filepathTemp } = require('../utils/common');
const { sendSoundSticker } = require('../utils/soundSticker');
const {
  FfmpegBusyError, hasPriority, withQueueNotice, execFfmpeg, logSystemKill, systemKillError,
} = require('../utils/ffmpegQueue');
const {
  findLink, parseLinkBody, downloadLink, buildLinkFilter, missingToolMsg, MISSING_MSG, IG_MISSING_MSG,
} = require('../utils/linkMedia');

const { execFile } = require('child_process');
const { resolveFfmpegPath, resolveFfprobePath } = require('../utils/ffmpegBin');

ffmpeg.setFfmpegPath(resolveFfmpegPath());

const MAX_STICKER_JOBS = 30;
const FFMPEG_TIMEOUT = 2 * 60 * 1000;
const DOWNLOAD_TIMEOUT = 2 * 60 * 1000;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const STICKER_SIZE = 512;
const TARGET_ANIMATED = (Number(process.env.STICKER_MAX_KB) || 1000) * 1024;
const TARGET_STATIC = 280 * 1024;
const WAVEFORM_BARS = 32;
const FONT_SIZE = 48;
const MAX_CHARS_PER_LINE = 13;
const PACK_NAME = 'TIK🎶 @schatten2134';
const DEFAULT_PUBLISHER = 'TIK🎶 @schatten2134 • WhatsApp: @Arouhal';

const IMAGE_EXT = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
  'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp',
};
const VIDEO_EXT = {
  'video/mp4': 'mp4', 'video/mpeg': 'mpeg', 'video/quicktime': 'mov',
  'video/x-msvideo': 'avi', 'video/webm': 'webm', 'video/3gpp': '3gp',
};

const EXIF_HEADER = Buffer.from([
  0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
  0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
]);

const BASE_FILTER =
  `scale=w=${STICKER_SIZE}:h=${STICKER_SIZE}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,` +
  `pad=width=${STICKER_SIZE}:height=${STICKER_SIZE}:x=(${STICKER_SIZE}-iw)/2:y=(${STICKER_SIZE}-ih)/2:color=0x00000000`;

const IMAGE_QUALITY = [80, 60, 40, 25];

const VIDEO_LEVELS = [
  { fps: 12, q: 85, ratio: 1 },
  { fps: 12, q: 75, ratio: 0.77 },
  { fps: 12, q: 50, ratio: 0.64 },
  { fps: 12, q: 40, ratio: 0.57 },
  { fps: 12, q: 25, ratio: 0.47 },
  { fps: 12, q: 15, ratio: 0.41 },
  { fps: 12, q: 8, ratio: 0.36 },
  { fps: 12, q: 4, ratio: 0.32 },
  { fps: 12, q: 1, ratio: 0.26 },
  { fps: 10, q: 1, ratio: 0.215 },
  { fps: 8, q: 1, ratio: 0.17 },
  { fps: 6, q: 1, ratio: 0.13 },
];
const VIDEO_COMPRESSION = 2;
const ESTIMATE_MARGIN = 0.95;
const SHORTER_SECONDS = [12, 8, 5];
const LITE_LEVEL = 5;
const LITE_OPTS = ['-threads', '1'];

const FONT_FILE = [
  'C:/Windows/Fonts/arialbd.ttf',
  '/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
  '/usr/share/fonts/gnu-free/FreeSansBold.ttf',
].find((f) => existsSync(f)) || null;

let activeJobs = 0;
const toldMissing = new Set();

function runFfmpeg(input, outputOptions, output, format, filter) {
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg(input).outputOptions(outputOptions);
    if (filter) cmd.videoFilters(filter);
    if (format) cmd.toFormat(format);
    let timer = null;
    let timedOut = false;
    const done = (fn) => (arg) => {
      clearTimeout(timer);
      fn(arg);
    };
    const fail = (err) => {
      const signal = !timedOut && /killed with signal (\w+)/i.exec(err?.message || '')?.[1];
      if (!signal) return reject(err);
      logSystemKill(signal);
      reject(systemKillError(signal));
    };
    cmd.on('start', () => {
      timer = setTimeout(() => {
        timedOut = true;
        logger.warn(`تجاوز FFmpeg المهلة المحددة (${FFMPEG_TIMEOUT / 1000} ثانية) وتم إيقافه.`);
        reject(new Error('ffmpeg timeout'));
        cmd.kill('SIGKILL');
      }, FFMPEG_TIMEOUT);
    });
    cmd.on('end', done(resolve)).on('error', done(fail)).save(output);
  });
}

function imageOpts(level) {
  return [
    '-vcodec', 'libwebp', '-q:v', String(IMAGE_QUALITY[level]), '-compression_level', '6',
    '-preset', 'default', '-pix_fmt', 'yuva420p', '-an',
  ];
}

function startLevel(seconds) {
  return Math.min(4, Math.max(0, Math.ceil((seconds - STICKER_SECONDS.member) / 4)));
}

function videoOpts(level, seconds) {
  return [
    '-vcodec', 'libwebp', '-lossless', '0', '-compression_level', String(VIDEO_COMPRESSION),
    '-qscale', String(VIDEO_LEVELS[level].q), '-loop', '0', '-an', '-fps_mode', 'passthrough',
    '-auto-alt-ref', '0', '-pix_fmt', 'yuva420p', '-t', String(seconds),
  ];
}

function wrapText(text) {
  const lines = [];
  let current = '';
  for (const word of text.split(/\s+/)) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= MAX_CHARS_PER_LINE) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.slice(0, MAX_CHARS_PER_LINE);
    }
  }
  if (current) lines.push(current);
  return lines;
}

const escapeFilter = (s) => s.replace(/[\\':[\]]/g, (c) => `\\${c}`);

function buildDrawtextFilter(text) {
  const escaped = wrapText(text.replace(/'/g, '’')).map(escapeFilter).join('\n');
  const fontPart = FONT_FILE ? `fontfile='${escapeFilter(FONT_FILE)}':` : '';
  return `drawtext=${fontPart}expansion=none:text='${escaped}':fontcolor=white:fontsize=${FONT_SIZE}:` +
    'bordercolor=black:borderw=3:x=(w-text_w)/2:y=h-th-25';
}

function parseOverlayText(body) {
  const match = body.match(/^#s(?:ticker|tiker|\+a)?\s+["“”]([^"“”]+)["“”]/iu)
    || body.match(/^#s(?:ticker|tiker|\+a)?\s+(.+)/iu);
  return match?.[1]?.trim() || null;
}

function getQuotedMessage(m) {
  for (const v of Object.values(m || {})) {
    const quoted = v?.contextInfo?.quotedMessage;
    if (quoted) return unwrapMessage(quoted);
  }
  return null;
}

function getMedia(message) {
  const own = unwrapMessage(message.message);
  const m = own?.imageMessage || own?.videoMessage || own?.documentMessage ? own : getQuotedMessage(own);
  if (!m) return null;
  if (m.imageMessage) return { content: m.imageMessage, type: 'image', isVideo: false, ext: 'jpg' };
  if (m.videoMessage) return { content: m.videoMessage, type: 'video', isVideo: true, ext: 'mp4' };
  if (m.documentMessage) {
    const mime = (m.documentMessage.mimetype || '').split(';')[0].trim().toLowerCase();
    const ext = IMAGE_EXT[mime] || VIDEO_EXT[mime];
    if (!ext) return { unsupported: true };
    return { content: m.documentMessage, type: 'document', isVideo: !!VIDEO_EXT[mime], ext };
  }
  return { invalid: true };
}

async function downloadMedia(content, type) {
  let stream = null;
  let timedOut = false;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      logger.warn(`تجاوز تنزيل الملف المهلة المحددة (${DOWNLOAD_TIMEOUT / 1000} ثانية) وتم إيقافه.`);
      stream?.destroy();
      reject(new Error('download timeout'));
    }, DOWNLOAD_TIMEOUT);
  });
  const read = (async () => {
    stream = await downloadContentFromMessage(content, type);
    if (timedOut) return stream.destroy();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
  })();
  read.catch(() => {});
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const MIDDLE_FPS = Math.max(...VIDEO_LEVELS.slice(1).map((l) => l.fps));

function firstVideoPass(input, filter, output, middle, level, seconds, extra = []) {
  const args = [
    '-hide_banner', '-v', 'error', '-y', ...(extra.length ? ['-filter_complex_threads', '1'] : []), '-i', input,
    '-filter_complex', `[0:v]${filter},split=2[a][b];[a]fps=${VIDEO_LEVELS[level].fps}[w];[b]fps=${MIDDLE_FPS}[m]`,
    '-map', '[w]', ...videoOpts(level, seconds), ...extra, '-f', 'webp', output,
    '-map', '[m]', '-c:v', 'ffv1', '-pix_fmt', 'yuva420p', '-an', ...extra,
    '-t', String(seconds), '-f', 'matroska', middle,
  ];
  return new Promise((resolve, reject) => {
    execFfmpeg(resolveFfmpegPath(), args, { timeout: FFMPEG_TIMEOUT, maxBuffer: 1024 * 1024 }, (err, _out, stderr) => {
      if (!err) return resolve();
      if (err.killed) {
        logger.warn(`تجاوز FFmpeg المهلة المحددة (${FFMPEG_TIMEOUT / 1000} ثانية) وتم إيقافه.`);
        return reject(new Error('ffmpeg timeout'));
      }
      if (err.systemKill) return reject(systemKillError(err.systemKill));
      reject(new Error(`ffmpeg: ${String(stderr || err.message).trim().slice(-300)}`));
    });
  });
}

function nextVideoLevel(level, size, target) {
  const full = size / VIDEO_LEVELS[level].ratio;
  let next = level + 1;
  while (next < VIDEO_LEVELS.length - 1 && full * VIDEO_LEVELS[next].ratio > target * ESTIMATE_MARGIN) next++;
  return next;
}

async function convertToWebP(input, {
  isVideo, overlayText, canShorten, preFilter = null, maxSeconds, first = 0, lite = false,
}) {
  const extra = lite ? LITE_OPTS : [];
  if (lite && isVideo) first = Math.max(first, LITE_LEVEL);
  const output = filepathTemp('stk_out', '.webp');
  const target = isVideo ? TARGET_ANIMATED : TARGET_STATIC;
  const levels = isVideo ? VIDEO_LEVELS.length : IMAGE_QUALITY.length;
  const textPart = overlayText ? `,${buildDrawtextFilter(overlayText)}` : '';
  const base = preFilter ? `${preFilter},${BASE_FILTER}` : BASE_FILTER;
  const middle = isVideo ? filepathTemp('stk_mid', '.mkv') : null;
  let best = null;

  try {
    const tried = new Set();
    let fit = null;
    let fitLevel = -1;
    const bestUntried = (from, to, size, level) => {
      const full = size / VIDEO_LEVELS[level].ratio;
      for (let i = from; i < to; i++) {
        if (!tried.has(i) && full * VIDEO_LEVELS[i].ratio <= target) return i;
      }
      return -1;
    };
    for (let level = first; level < levels && !tried.has(level);) {
      tried.add(level);
      if (!isVideo) {
        await runFfmpeg(input, [...imageOpts(level), ...extra], output, 'webp', `${base}${textPart}`);
      } else if (level === first) {
        await firstVideoPass(input, `${base}${textPart}`, output, middle, level, maxSeconds, extra);
      } else {
        await runFfmpeg(middle, [...videoOpts(level, maxSeconds), ...extra], output, 'webp', `fps=${VIDEO_LEVELS[level].fps}`);
      }
      const result = await fs.readFile(output);
      if (result.length <= target) {
        if (!isVideo) return result;
        fit = result;
        fitLevel = level;
        const up = bestUntried(first, level, result.length, level);
        if (up < 0) return fit;
        level = up;
        continue;
      }
      if (fit) {
        const between = bestUntried(level + 1, fitLevel, result.length, level);
        if (between < 0) return fit;
        level = between;
        continue;
      }
      if (!best || result.length < best.length) best = result;
      level = isVideo ? nextVideoLevel(level, result.length, target) : level + 1;
    }
    if (isVideo && canShorten) {
      const last = VIDEO_LEVELS.length - 1;
      for (const seconds of SHORTER_SECONDS.filter((s) => s < maxSeconds)) {
        await runFfmpeg(middle, [...videoOpts(last, seconds), ...extra], output, 'webp', `fps=${VIDEO_LEVELS[last].fps}`);
        const result = await fs.readFile(output);
        if (result.length <= target) return result;
        if (result.length < best.length) best = result;
      }
    }
    logger.warn(`بقي حجم الملصق ${(best.length / 1024).toFixed(0)} كيلوبايت بعد أقصى ضغط`);
    return best;
  } finally {
    await fs.unlink(output).catch(() => {});
    if (middle) await fs.unlink(middle).catch(() => {});
  }
}

function oggOpusDuration(buf) {
  try {
    const last = buf.lastIndexOf('OggS');
    const head = buf.indexOf('OpusHead');
    if (last < 0 || head < 0) return null;
    const granule = Number(buf.readBigUInt64LE(last + 6));
    return Math.max(0, granule - buf.readUInt16LE(head + 10)) / 48000;
  } catch {
    return null;
  }
}

async function audioWaveform(oggPath) {
  const pcmPath = filepathTemp('stk_pcm', '.pcm');
  try {
    await runFfmpeg(oggPath, ['-f', 's16le', '-ac', '1', '-ar', '8000'], pcmPath);
    const pcm = await fs.readFile(pcmPath);
    const samples = pcm.length >> 1;
    if (!samples) return null;
    const per = Math.max(1, Math.floor(samples / WAVEFORM_BARS));
    const peaks = new Array(WAVEFORM_BARS).fill(0);
    for (let b = 0; b < WAVEFORM_BARS; b++) {
      const end = Math.min(samples, (b + 1) * per);
      for (let i = b * per; i < end; i++) {
        const v = Math.abs(pcm.readInt16LE(i * 2));
        if (v > peaks[b]) peaks[b] = v;
      }
    }
    const max = Math.max(...peaks) || 1;
    return Buffer.from(peaks.map((p) => Math.round((p / max) * 99)));
  } catch {
    return null;
  } finally {
    await fs.unlink(pcmPath).catch(() => {});
  }
}

function audioLeadSeconds(input) {
  return new Promise((resolve) => {
    execFile(resolveFfprobePath(), [
      '-v', 'error', '-show_entries', 'format=start_time:stream=codec_type,start_time', '-of', 'json', input,
    ], { timeout: 15 * 1000 }, (err, stdout) => {
      if (err) return resolve(0);
      try {
        const { streams = [], format = {} } = JSON.parse(stdout);
        const start = (type) => Number(streams.find((s) => s.codec_type === type)?.start_time);
        const video = start('video');
        const audio = start('audio');
        const base = Number(format.start_time) || 0;
        if (!Number.isFinite(video) || !Number.isFinite(audio) || video <= audio) return resolve(0);
        const lead = video - base;
        resolve(lead > 0.01 && lead < STICKER_SECONDS.max ? lead : 0);
      } catch {
        resolve(0);
      }
    });
  });
}

function videoLength(input) {
  return new Promise((resolve) => {
    execFile(resolveFfprobePath(), [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', input,
    ], { timeout: 15 * 1000 }, (err, stdout) => {
      const n = Number(String(stdout).trim());
      resolve(!err && Number.isFinite(n) && n > 0 ? n : 0);
    });
  });
}

async function extractAudio(input, duration) {
  const output = filepathTemp('stk_aud', '.ogg');
  try {
    const lead = await audioLeadSeconds(input);
    const trim = lead ? `atrim=start=${lead.toFixed(3)},asetpts=PTS-STARTPTS,` : '';
    await runFfmpeg(input, [
      '-vn', '-map', '0:a:0', '-af', `${trim}aresample=48000:async=1:first_pts=0`,
      '-t', String(duration), '-c:a', 'libopus', '-b:a', '48k',
      '-ac', '1', '-ar', '48000', '-application', 'audio', '-map_metadata', '-1',
    ], output, 'ogg');
    const audio = await fs.readFile(output);
    const real = oggOpusDuration(audio);
    if (audio.length <= 1024 || (real !== null && real < 0.3)) return null;
    const waveform = await audioWaveform(output);
    return { audio, seconds: Math.max(1, Math.round(real ?? duration)), waveform };
  } catch (e) {
    if (!/stream/i.test(e.message)) logger.warn(`[#s] تعذّر استخراج الصوت: ${e.message}`);
    return null;
  } finally {
    await fs.unlink(output).catch(() => {});
  }
}

async function addExifMetadata(webpBuffer, creatorName) {
  try {
    const json = Buffer.from(JSON.stringify({
      'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
      'sticker-pack-name': getSetting('packName') || PACK_NAME,
      'sticker-pack-publisher': getSetting('packAuthor') ?? DEFAULT_PUBLISHER,
      emojis: ['🎭'],
    }), 'utf8');
    const exif = Buffer.concat([EXIF_HEADER, json]);
    exif.writeUInt32LE(json.length, 14);
    const img = new webp.Image();
    await img.load(webpBuffer);
    img.exif = exif;
    return await img.save(null);
  } catch (e) {
    logger.error(`خطأ أثناء إضافة بيانات EXIF: ${e.message}`);
    return webpBuffer;
  }
}

function getErrorMessage(error) {
  if (error.userMsg) return error.userMsg;
  if (error.code === 'ENOSPC') return '*❌ لا توجد مساحة تخزين كافية*\n\nلا تتوفر مساحة كافية على جهاز البوت لإنشاء الملصق.';
  if (error.code === 'EACCES' || error.code === 'EPERM') return '*❌ لا توجد صلاحية للتخزين*\n\nلا يملك البوت صلاحية استعمال ملفاته المؤقتة.';
  const msg = error.message?.toLowerCase() || '';
  if (msg.includes('decode')) return '*❌ تعذّرت قراءة الملف*\n\nجرّب صورة أو فيديو أو GIF آخر.';
  if (error.systemKill) return '*❌ توقفت عملية التحويل*\n\nأوقف جهاز البوت عملية التحويل. حاول مجدداً بعد قليل.';
  if (msg.includes('timeout')) return '*❌ انتهت مهلة الانتظار*\n\nاستغرقت عملية التحويل وقتاً طويلاً. حاول مجدداً.';
  if (msg.includes('ffmpeg')) return '*❌ فشل التحويل*\n\nتعذّر تحويل الملف. جرّب صورة أو فيديو آخر.';
  return '*❌ خطأ أثناء إنشاء الملصق*\n\nحدث خطأ أثناء المعالجة.';
}

async function makeAndSendSticker({
  sock, message, reply, input, isVideo, overlayText, withSound, creatorName, seconds, preFilter, maxSeconds,
}) {
  const jid = message.key.remoteJid;
  const length = isVideo ? Math.min((await videoLength(input)) || seconds || maxSeconds, maxSeconds) : 0;
  const audioJob = withSound ? extractAudio(input, length) : null;
  const convert = (lite) => convertToWebP(input, {
    isVideo, overlayText, canShorten: !withSound, preFilter, maxSeconds, first: startLevel(length), lite,
  });
  const webpBuffer = await convert(false).catch((error) => {
    if (!error.systemKill) throw error;
    logger.warn('إعادة محاولة إنشاء الملصق بإعدادات أخف.');
    return convert(true);
  }).finally(() => audioJob);
  const sound = await audioJob;
  const sticker = await addExifMetadata(webpBuffer, creatorName);

  if (sound) {
    await sendSoundSticker(sock, jid, { sticker, ...sound }, { quoted: message });
    return sendReaction(sock, message, '✅');
  }
  if (withSound) await reply('*ⓘ الفيديو بدون صوت*\n\nهذا الفيديو لا يحتوي على صوت، لذلك سيتم تحويله إلى ملصق عادي.');

  await Promise.all([
    sock.sendMessage(jid, { sticker, secureMetaServiceLabel: true }, { quoted: message }),
    sendReaction(sock, message, '✅'),
  ]);
}

/** #s <link> [completo] ["texto"]: baja el video del link y lo vuelve sticker centrado. */
async function stickerFromLink({ message, sock, reply, fail, link, body, withSound, creatorName, maxSeconds }) {
  const sender = message.key.participant || message.key.remoteJid;
  const missing = await missingToolMsg(link);
  if (missing) {
    if (toldMissing.has(`${sender}|${missing}`)) return sendReaction(sock, message, '❌');
    toldMissing.add(`${sender}|${missing}`);
    return fail(missing);
  }
  if (activeJobs >= MAX_STICKER_JOBS && !hasPriority()) return sendReaction(sock, message, '🕐');
  activeJobs++;
  let input = null;
  try {
    await sendReaction(sock, message, '⏳');
    const { body: cleanBody, full } = parseLinkBody(body);
    const host = (() => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return 'link'; } })();
    logCreating(message, `${withSound ? 'مع الصوت ' : ''}من ${host}`, parseOverlayText(cleanBody));
    const downloaded = await downloadLink(link);
    input = downloaded.file;
    if (withSound && !downloaded.isVideo) return await fail('*ⓘ الرابط يحتوي على صورة*\n\nاستعمل `#s` لإنشاء ملصق من الصورة. الأمر `#s+a` يتطلب فيديو يحتوي على صوت.');

    await withQueueNotice(queueReply(reply), async () => {
      const preFilter = await buildLinkFilter(input, full);
      await makeAndSendSticker({
        sock, message, reply, input, isVideo: downloaded.isVideo,
        overlayText: parseOverlayText(cleanBody), withSound, creatorName, preFilter, maxSeconds,
      });
    });
  } catch (error) {
    if (error instanceof FfmpegBusyError) return sendReaction(sock, message, '🕐');
    logger.error(`خطأ في #s مع الرابط: ${error?.stack || error}`);
    if (error?.userMsg === MISSING_MSG || error?.userMsg === IG_MISSING_MSG) toldMissing.add(`${sender}|${error.userMsg}`);
    await fail(getErrorMessage(error));
  } finally {
    activeJobs--;
    if (input) await fs.unlink(input).catch(() => {});
  }
}

function stickerKind(media, withSound) {
  if (withSound) return 'من فيديو مع الصوت';
  if (!media.isVideo) return 'من صورة';
  return media.content.gifPlayback ? 'من GIF' : 'من فيديو';
}

function logCommandOnce(message, detail) {
  if (message.commandLogged) return;
  message.commandLogged = true;
  const parts = [message.commandLog, detail?.replace(/[*_`]/g, '').replace(/\s*\n+\s*/g, ' ')].filter(Boolean);
  if (parts.length) logger.info(parts.join(' → '));
}

function logCreating(message, kind, overlayText) {
  const text = overlayText ? ` مع النص "${overlayText}"` : '';
  logCommandOnce(message, `إنشاء ملصق ${kind}${text}`);
}

const queueReply = (reply) => (ahead) => reply(
  `*⏳ في قائمة الانتظار*\n\n› عدد الملفات قبلك: ${ahead}\n\nسيتم تنفيذ طلبك عندما يصل دوره.`,
);

const sizeText = (bytes) => `*⚠️ تم تجاوز حد الحجم*\n\n› حجم الملف: ${(bytes / 1048576).toFixed(1)} MB\n› الحد الأقصى: ${MAX_FILE_SIZE / 1048576} MB\n\nقلّل حجم الملف ثم حاول مجدداً.`;

const handler = async (message, sock, reply, _isGroup, _body, owner = false) => {
  const jid = message.key.remoteJid;
  const body = getMessageContent(message);
  const withSound = body.split(/\s+/, 1)[0].toLowerCase() === '#s+a';
  const senderId = (message.key.participant || jid).replace(/:\d+@/, '@');
  const creatorName = message.pushName || senderId.split('@')[0];
  const maxSeconds = stickerSeconds(owner);

  const fail = async (text) => {
    logCommandOnce(message, text);
    await sendReaction(sock, message, '❌');
    return reply(text);
  };

  const media = getMedia(message);
  const link = !media || media.invalid ? findLink(body) : null;
  if (link) return stickerFromLink({ message, sock, reply, fail, link, body, withSound, creatorName, maxSeconds });
  if (!media) {
    return fail(withSound
      ? '*ملصق مع الصوت*\n\nقم بالرد على فيديو بالأمر `#s+a` أو أرسل `#s+a <link>`.'
      : '*إنشاء ملصق*\n\nقم بالرد على صورة أو فيديو بالأمر `#s`، أو أرسل `#s <link>`.\n\n_TikTok وFacebook وX وYouTube وInstagram وPinterest._');
  }
  if (media.invalid) return fail('*⚠️ صيغة غير مدعومة*\n\nأرسل صورة أو فيديو أو GIF ثم حاول مجدداً.');
  if (media.unsupported) return fail('*⚠️ صيغة غير مدعومة*\n\nالصيغ المدعومة:\n› الصور: JPG وPNG وGIF وWEBP وBMP.\n› الفيديوهات: MP4 وWEBM وMOV وAVI و3GP.');
  if (withSound && !media.isVideo) return fail('*ⓘ يلزم إرسال فيديو*\n\nالأمر `#s+a` يحتاج إلى فيديو يحتوي على صوت. لتحويل الصور استخدم `#s`.');

  const declaredSize = Number(media.content.fileLength) || 0;
  if (declaredSize > MAX_FILE_SIZE) return fail(sizeText(declaredSize));

  if (activeJobs >= MAX_STICKER_JOBS && !hasPriority()) return sendReaction(sock, message, '🕐');
  activeJobs++;

  let input;
  try {
    input = filepathTemp('stk_in', `.${media.ext}`);
    logCreating(message, stickerKind(media, withSound), parseOverlayText(body));
    await sendReaction(sock, message, '⏳');
    const buffer = await downloadMedia(media.content, media.type);
    if (buffer.length > MAX_FILE_SIZE) return await fail(sizeText(buffer.length));
    await fs.writeFile(input, buffer);

    await withQueueNotice(queueReply(reply), () => makeAndSendSticker({
      sock, message, reply, input, isVideo: media.isVideo, overlayText: parseOverlayText(body),
      withSound, creatorName, seconds: media.content.seconds, maxSeconds,
    }));
  } catch (error) {
    if (error instanceof FfmpegBusyError) return sendReaction(sock, message, '🕐');
    logger.error(`خطأ في #sticker: ${error?.stack || error}`);
    await fail(getErrorMessage(error));
  } finally {
    activeJobs--;
    if (input) await fs.unlink(input).catch(() => {});
  }
};

const loggedHandler = async (message, ...rest) => {
  try {
    return await handler(message, ...rest);
  } finally {
    logCommandOnce(message);
  }
};

module.exports = { command: '#s', aliases: ['#sticker', '#stiker', '#s+a'], handler: loggedHandler, logsCommand: true };
