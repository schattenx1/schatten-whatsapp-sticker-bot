'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const indexSource = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const idle = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};
const firstChat = '100@s.whatsapp.net';
const otherChat = '200@s.whatsapp.net';

function message(id, chat = firstChat, time = Date.now()) {
  return {
    key: { id, remoteJid: chat, fromMe: false },
    message: { conversation: '#s' },
    messageTimestamp: Math.floor(time / 1000),
  };
}

async function startBot(onCommand = noop, { linked = true, pairingNumber, requestPairingCode } = {}) {
  const { makeEventBuffer, proto } = await import('@whiskeysockets/baileys');
  const startTime = Date.now();
  let now = startTime;
  let reconnect;
  let socket;
  const handled = [];
  const sent = [];
  const errors = [];
  const output = [];
  const infos = [];
  const timers = [];
  const pairingRequests = [];
  const plugin = {
    command: '#s',
    aliases: ['#s+a'],
    handler(msg, sock) {
      handled.push(msg.key);
      return onCommand(msg, sock);
    },
  };
  const baileys = {
    proto,
    default() {
      socket = {
        ev: makeEventBuffer({ debug: noop, trace: noop, warn: noop }), ws: new EventEmitter(),
        sendMessage(jid, content) { sent.push({ socket: this, jid, content }); },
        relayMessage(jid, content) { sent.push({ socket: this, jid, content }); },
        groupMetadata: () => new Promise(() => {}),
        requestPairingCode(number) {
          pairingRequests.push(number);
          return requestPairingCode ? requestPairingCode(pairingRequests.length) : Promise.resolve('ABCDEFGH');
        },
      };
      return socket;
    },
    Browsers: { ubuntu: noop },
    DisconnectReason: { connectionLost: 408, loggedOut: 401, restartRequired: 515 },
    makeCacheableSignalKeyStore: noop,
    useMultiFileAuthState: async () => ({ state: { creds: { registered: linked } }, saveCreds: noop }),
    fetchLatestBaileysVersion: async () => ({ version: [2, 0, 0] }),
  };
  const modules = {
    fs: { unlinkSync: noop, rmSync: noop },
    path,
    pino: () => ({}),
    'qrcode-terminal': {},
    './config/settings': { isChatAllowed: () => true, getSetting: () => false },
    './config/owner': { OWNERS: [], isOwnerMessage: () => false },
    './utils/baileys': { loadBaileys: async () => baileys },
    './utils/common': require('../utils/common'),
    './utils/ffmpegQueue': { installFluentFfmpegQueue: noop },
    './utils/groupCache': require('../utils/groupCache'),
    './utils/linkMedia': { findLink: () => false },
    './utils/logger': { info: msg => infos.push(msg), warn: noop, error: msg => errors.push(msg) },
    './utils/pendingProgress': { installPendingProgress: noop },
    './utils/quietSignal': { installQuietSignal: noop },
    './utils/rateLimit': {
      checkRateLimit: () => ({ limited: false }), HEAVY_COMMANDS: new Set(), STICKER_COMMANDS: new Set(),
    },
    './utils/sendLimiter': require('../utils/sendLimiter'),
    './utils/soundSticker': { installSoundStickerSupport: noop, rememberSoundSticker: noop },
    './utils/tempCleaner': { startTempCleaner: noop },
  };
  vm.runInNewContext(indexSource, {
    __dirname: root,
    require(id) {
      if (id.startsWith('./plugins/')) return id === './plugins/stickers' ? plugin : {};
      if (!Object.hasOwn(modules, id)) throw new Error(`Dependencia sin simular: ${id}`);
      return modules[id];
    },
    Date: class extends Date { static now() { return now; } },
    process: { env: pairingNumber ? { PAIRING_NUMBER: pairingNumber } : {}, on: noop, platform: 'linux' },
    console: { log: msg => output.push(msg) },
    setTimeout(fn, ms) { timers.push({ fn, ms }); reconnect = fn; return 1; },
    clearTimeout: noop,
  }, { filename: 'index.js' });
  await idle();
  function checkConnection() {
    assert.deepEqual(errors, []);
    socket.ev.emit('connection.update', { connection: 'open' });
  }
  function disconnect(statusCode) {
    socket.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { statusCode } } });
    socket.ev.destroy();
    if (statusCode === 401) assert.match(errors.shift(), /أغلق WhatsApp جلسة البوت/);
  }
  async function reopenAfter(ms) {
    const previous = socket;
    now += ms;
    reconnect();
    await idle();
    checkConnection();
    assert.notEqual(previous, socket);
  }
  if (linked) checkConnection();
  return {
    handled,
    output,
    infos,
    timers,
    pairingRequests,
    sent,
    disconnect,
    reopenAfter,
    startTime,
    get socket() { return socket; },
    async deliver(type, ...messages) {
      socket.ev.emit('messages.upsert', { messages, type });
      await idle();
      assert.deepEqual(errors, []);
    },
    async reconnectAfter(ms, statusCode = 408) {
      disconnect(statusCode);
      await reopenAfter(ms);
    },
  };
}

test('يحافظ رمز 428 على الأمر المخزّن مؤقتاً حتى إعادة الاتصال', async () => {
  const sockets = [];
  const bot = await startBot((msg, sock) => sockets.push(sock));
  const command = message('buffered');
  bot.socket.ev.buffer();
  await bot.deliver('notify', command);
  bot.disconnect(428);
  await idle();
  assert.deepEqual(bot.handled, []);
  await bot.reopenAfter(5_000);
  await idle();
  assert.deepEqual(bot.handled, [command.key]);
  assert.equal(sockets[0], bot.socket);
  await bot.deliver('append', command);
  assert.deepEqual(bot.handled, [command.key]);
});

for (const statusCode of [428, 401]) {
  test(`تحترم الرسالة المعلّقة الجلسة بعد انقطاع الاتصال بالرمز ${statusCode}`, async () => {
    const bot = await startBot();
    const previous = bot.socket;
    const content = { sticker: Buffer.from('resultado') };
    bot.disconnect(statusCode);
    const sending = previous.sendMessage(firstChat, content);
    await idle();
    assert.deepEqual(bot.sent, []);
    await bot.reopenAfter(5_000);
    await sending;
    const expected = statusCode === 428 ? [{ socket: bot.socket, jid: firstChat, content }] : [];
    assert.deepEqual(bot.sent, expected);
  });
}

for (const type of ['notify', 'append']) {
  test(`يُنفّذ الأمر المستعاد عبر ${type} مرة واحدة بعد إشعار مشفّر`, async () => {
    const bot = await startBot();
    const command = message('retry');
    await bot.deliver('notify', { ...command, message: null, messageStubType: 2 });
    assert.equal(bot.handled.length, 0);
    await bot.deliver(type, command);
    await bot.deliver('notify', command);
    assert.deepEqual(bot.handled, [command.key]);
  });
}

test('يمكن لمحادثتين إرسال أوامر بالمعرّف نفسه', async () => {
  const bot = await startBot();
  const first = message('shared');
  const second = message('shared', otherChat);
  await bot.deliver('notify', first, second);
  assert.deepEqual(bot.handled, [first.key, second.key]);
});

test('يستعيد الفيديو مرة واحدة عندما لا يظهر إلا في السجل الحديث', async () => {
  const bot = await startBot();
  const { proto } = await import('@whiskeysockets/baileys');
  const { RECENT, ON_DEMAND, FULL } = proto.HistorySync.HistorySyncType;
  const video = message('video');
  video.message = { videoMessage: { caption: '#s+a' } };
  const history = (syncType, messages) => bot.socket.ev.emit('messaging-history.set', {
    syncType, messages, chats: [], contacts: [],
  });
  history(ON_DEMAND, [message('pedido')]);
  history(FULL, [message('completo')]);
  bot.socket.ev.buffer();
  history(RECENT, [message('anterior', firstChat, bot.startTime - 5000), video]);
  await bot.deliver('notify', video);
  assert.deepEqual(bot.handled, []);
  bot.socket.ev.flush();
  await idle();
  assert.deepEqual(bot.handled, [video.key]);
  await bot.deliver('append', video);
  assert.deepEqual(bot.handled, [video.key]);
});

function videoMessage(id, caption, parent, associationType = 5) {
  const msg = message(id);
  msg.message = { videoMessage: { caption } };
  if (parent) {
    msg.message.messageContextInfo = { messageAssociation: { parentMessageKey: { id: parent }, associationType } };
    msg.message = { associatedChildMessage: { message: msg.message } };
  }
  return msg;
}

for (const childFirst of [true, false]) {
  test(`ينتج فيديو SD ونسخته HD ملصقاً حتى إذا وصلت نسخة ${childFirst ? 'HD' : 'SD'} أولاً`, async () => {
    const bot = await startBot();
    const parent = videoMessage('sd', '#s+a');
    const child = videoMessage('hd', '#s+a', 'sd');
    const [first, second] = childFirst ? [child, parent] : [parent, child];
    await bot.deliver('notify', first);
    await bot.deliver('append', second, first);
    assert.deepEqual(bot.handled, [first.key]);
  });
}

test('يقبل وصف HD فقط ومقاطع الفيديو المستقلة التي تشترك في ألبوم', async () => {
  const bot = await startBot();
  const child = videoMessage('hd', '#s+a', 'sd');
  const orphan = videoMessage('sin-enlace', '#s+a');
  orphan.message.videoMessage.contextInfo = { pairedMediaType: 2 };
  orphan.message = { limitSharingMessage: { message: orphan.message } };
  const album = ['a', 'b'].map(id => videoMessage(id, '#s+a', 'album', 1));
  const other = videoMessage('otra-asociacion', '#s+a', 'sd', 14);
  await bot.deliver('notify', videoMessage('sd', ''), child, orphan, ...album, other);
  assert.deepEqual(bot.handled, [child, orphan, ...album, other].map(m => m.key));
});

test('تُستقبل الأوامر المعلّقة للعملية الحالية بعد انقطاع طويل', async () => {
  const bot = await startBot();
  await bot.reconnectAfter(20 * 60_000);
  const duringOutage = message('offline', firstChat, bot.startTime + 60_000);
  const beforeStartup = message('stale', firstChat, bot.startTime - 180_000);
  await bot.deliver('append', beforeStartup, duringOutage);
  assert.deepEqual(bot.handled, [duringOutage.key]);
});

test('يمكن للمجموعة تنفيذ أمر حتى عند عدم توفر بياناتها الوصفية', async () => {
  const bot = await startBot();
  const command = message('group', '123@g.us');
  command.key.participant = firstChat;
  await bot.deliver('notify', command);
  assert.deepEqual(bot.handled, [command.key]);
});

for (const [statusCode, scenario] of [
  [408, 'تتابع إعادة الاتصال معالجة الدفعة عبر مقبس الحساب نفسه'],
  [401, 'يؤدي إلغاء الربط إلى إسقاط الدفعة السابقة قبل استخدام الحساب الجديد'],
]) {
  test(scenario, async () => {
    let resume;
    const pause = new Promise(resolve => { resume = resolve; });
    const sockets = [];
    const bot = await startBot((msg, socket) => {
      sockets.push(socket);
      if (msg.key.id === 'first') return pause;
    });
    const previous = bot.socket;
    const first = message('first');
    const second = message('second');
    await bot.deliver('notify', first, second);
    assert.deepEqual(bot.handled, [first.key]);
    assert.equal(sockets[0], previous);

    await bot.reconnectAfter(5_000, statusCode);
    resume();
    await idle();
    if (statusCode === 401) {
      assert.deepEqual(bot.handled, [first.key]);
      await bot.deliver('notify', second);
    }
    assert.deepEqual(bot.handled, [first.key, second.key]);
    assert.equal(sockets[1], bot.socket);
  });
}

const qrReady = async (bot) => {
  bot.socket.ev.emit('connection.update', { qr: 'qr' });
  await idle();
};

test('يطلب رمز الربط عندما يصبح WhatsApp جاهزاً ومرة واحدة لكل اتصال', async () => {
  const bot = await startBot(noop, { linked: false, pairingNumber: '50212345678' });
  assert.deepEqual(bot.pairingRequests, []);
  await qrReady(bot);
  await qrReady(bot);
  assert.deepEqual(bot.pairingRequests, ['50212345678']);
  assert.ok(bot.output.includes('\nCódigo de vinculación: ABCD-EFGH'));
});

test('يعيد طلب رمز الربط عند فشل الطلب دون انتظار اتصال جديد', async () => {
  const bot = await startBot(noop, {
    linked: false,
    pairingNumber: '50212345678',
    requestPairingCode: n => (n === 1 ? Promise.reject(new Error('Connection Closed')) : Promise.resolve('WXYZ1234')),
  });
  await qrReady(bot);
  const retry = bot.timers.at(-1);
  assert.equal(retry.ms, 5000);
  retry.fn();
  await idle();
  assert.equal(bot.pairingRequests.length, 2);
  assert.ok(bot.output.includes('\nCódigo de vinculación: WXYZ-1234'));
});

test('ينبّه عند انتهاء الرمز ويصدر الرمز التالي دون زيادة الانتظار', async () => {
  const bot = await startBot(noop, { linked: false, pairingNumber: '50212345678' });
  for (let i = 0; i < 4; i++) {
    const previous = bot.socket;
    await qrReady(bot);
    bot.socket.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { statusCode: 408 } } });
    await idle();
    assert.ok(bot.output.at(-1).includes('El código ABCD-EFGH ya no sirve'));
    assert.equal(bot.timers.at(-1).ms, 5000);
    bot.timers.at(-1).fn();
    await idle();
    assert.notEqual(previous, bot.socket);
  }
  assert.equal(bot.pairingRequests.length, 4);
});

test('عند غياب الرمز وQR عن الشاشة، تزداد مهلة الانتظار بعد كل فشل اتصال', async () => {
  const bot = await startBot(noop, { linked: false, pairingNumber: '50212345678' });
  for (const ms of [5000, 10000, 20000]) {
    bot.socket.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { statusCode: 408 } } });
    await idle();
    assert.equal(bot.timers.at(-1).ms, ms);
    bot.timers.at(-1).fn();
    await idle();
  }
});
