'use strict';

const MAX_BAR = 20;
const MIN_BAR = 5;
const DRAW_GAP_MS = 150;
const COUNTED_TAGS = new Set(['message', 'receipt', 'notification', 'call']);
const IDLE_STOP_MS = 15000;
const DONE_STOP_MS = 2000;
const CLEAR_LINE = '\r\x1b[K';

function previewTotal(node) {
  const child = Array.isArray(node?.content) ? node.content.find((c) => c?.tag === 'offline_preview') : null;
  const attrs = child?.attrs || node?.attrs || {};
  if (Number(attrs.count) > 0) return Number(attrs.count);
  return Object.values(attrs).reduce((sum, v) => sum + (Number(v) || 0), 0);
}

function installPendingProgress(sock) {
  const tty = process.stdout.isTTY;
  const rawWrite = process.stdout.write.bind(process.stdout);
  let total = 0;
  let done = 0;
  let active = true;
  let lastDraw = 0;
  let line = '';
  let patched = false;
  let idleTimer = null;

  const stopLater = (ms) => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stop, ms);
  };

  const render = () => {
    const cols = (process.stdout.columns || 80) - 1;
    if (total > 0) {
      const shown = Math.min(done, total);
      const counter = ` ${shown}/${total}`;
      const label = 'جارٍ تحميل الرسائل ';
      const barWidth = Math.max(MIN_BAR, Math.min(MAX_BAR, cols - label.length - counter.length - 2));
      const filled = Math.round((shown / total) * barWidth);
      return `${label}[${'#'.repeat(filled)}${'-'.repeat(barWidth - filled)}]${counter}`.slice(0, cols);
    }
    return `جارٍ تحميل الرسائل... ${done}`.slice(0, cols);
  };

  const patch = () => {
    if (patched) return;
    patched = true;
    process.stdout.write = (chunk, ...rest) => {
      if (!line) return rawWrite(chunk, ...rest);
      rawWrite(CLEAR_LINE);
      const result = rawWrite(chunk, ...rest);
      rawWrite(line);
      return result;
    };
  };

  const unpatch = () => {
    if (!patched) return;
    patched = false;
    process.stdout.write = rawWrite;
  };

  const draw = (force = false) => {
    if (!tty || !active) return;
    const now = Date.now();
    if (!force && now - lastDraw < DRAW_GAP_MS) return;
    lastDraw = now;
    patch();
    line = render();
    rawWrite(`${CLEAR_LINE}${line}`);
  };

  function stop() {
    clearTimeout(idleTimer);
    if (!active) return;
    active = false;
    if (line) rawWrite(CLEAR_LINE);
    line = '';
    unpatch();
  }

  sock.ws.on('CB:ib,,offline_preview', (node) => {
    total = previewTotal(node);
    draw(true);
    stopLater(IDLE_STOP_MS);
  });

  sock.ws.on('frame', (node) => {
    if (!active || !total) return;
    if (node?.attrs?.offline == null && !COUNTED_TAGS.has(node?.tag)) return;
    done++;
    draw(done >= total);
    stopLater(done >= total ? DONE_STOP_MS : IDLE_STOP_MS);
  });

  sock.ev.on('connection.update', ({ connection, receivedPendingNotifications }) => {
    if (receivedPendingNotifications === true) stop();
    if (connection === 'close') stop();
  });
}

module.exports = { installPendingProgress };
