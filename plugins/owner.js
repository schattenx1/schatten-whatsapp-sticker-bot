const logger = require('../utils/logger');
const {
  getSetting, setSetting, allowGroup, removeGroup, STICKER_SECONDS, stickerSeconds,
} = require('../config/settings');

const OPTIONS = {
  '#grupos': {
    key: 'groups',
    name: 'المجموعات',
    on: '*✅ تم تفعيل المجموعات*\n\nأصبح البوت يعمل داخل المجموعات.',
    off: '*✅ تم إيقاف المجموعات*\n\nلن يرد البوت داخل المجموعات. يمكنك الاستمرار في استعماله بصفتك المالك.',
    states: ['مفعّل ✅', 'متوقف ❌'],
    already: {
      on: '*ⓘ لا توجد تغييرات*\n\nالبوت مفعّل بالفعل في المجموعات.',
      off: '*ⓘ لا توجد تغييرات*\n\nالبوت متوقف بالفعل في المجموعات.',
    },
  },
  '#privado': {
    key: 'private',
    name: 'المحادثات الخاصة',
    on: '*✅ تم تفعيل المحادثات الخاصة*\n\nأصبح البوت يعمل في المحادثات الخاصة.',
    off: '*✅ تم إيقاف المحادثات الخاصة*\n\nلن يرد البوت في المحادثات الخاصة. يمكنك الاستمرار في استعماله بصفتك المالك.',
    states: ['مفعّل ✅', 'متوقف ❌'],
    already: {
      on: '*ⓘ لا توجد تغييرات*\n\nالبوت مفعّل بالفعل في المحادثات الخاصة.',
      off: '*ⓘ لا توجد تغييرات*\n\nالبوت متوقف بالفعل في المحادثات الخاصة.',
    },
  },
  '#limite': {
    key: 'rateLimit',
    name: 'حدود الاستخدام',
    on: '*✅ تم تفعيل حدود الاستخدام*\n\nأصبحت حدود الأوامر مفعّلة.',
    off: '*✅ تم إيقاف حدود الاستخدام*\n\nتم تعطيل حدود الأوامر.\n\n'
      + '*حماية الرقم:* يبقى حد 10 أوامر كل 10 ثوانٍ لكل شخص.\n\n'
      + '_لإعادة التفعيل:_ `#limite on`',
    states: ['مفعّلة ✅', 'متوقفة ❌'],
    already: {
      on: '*ⓘ لا توجد تغييرات*\n\nحدود الأوامر مفعّلة بالفعل.',
      off: '*ⓘ لا توجد تغييرات*\n\nحدود الأوامر متوقفة بالفعل.\n\n_لتفعيلها:_ `#limite on`',
    },
  },
};

function optionStatus(cmd, opt, on) {
  return [
    `*⚙️ حالة ${opt.name}*`,
    `› الحالة: ${opt.states[on ? 0 : 1]}`,
    '',
    `› \`${cmd} on\` — تفعيل.`,
    `› \`${cmd} off\` — إيقاف.`,
  ].join('\n');
}

async function fetchGroups(sock) {
  const all = Object.values(await sock.groupFetchAllParticipating());
  return all
    .map((g) => ({ id: g.id, name: g.subject || 'بدون اسم' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
}

async function listGroups(sock, reply) {
  const groups = await fetchGroups(sock);
  if (!groups.length) return reply('*ⓘ لا توجد مجموعات*\n\nالبوت ليس عضواً في أي مجموعة.');
  const allowed = getSetting('allowedGroups');
  const lines = groups.map((g, i) => `${i + 1}. ${g.name}${allowed.includes(g.id) ? ' ✅' : ''}`);
  let footer = allowed.length
    ? '_✅ = مجموعة مسموح بها._\n\n› `#permitir <رقم>` — السماح لمجموعة.\n› `#quitar <رقم>` — إزالة مجموعة.'
    : '*الحالة:* جميع المجموعات مفعّلة.\n\nاستعمل `#permitir <رقم>` لحصر الوصول في المجموعات التي تختارها.';
  if (getSetting('groups') === false) footer = '*الحالة:* لا توجد مجموعة مفعّلة.\n\nاستعمل `#grupos on` لتفعيل البوت في المجموعات.';
  return reply(['', '╭─「 *قائمة المجموعات* 」', '╰─ _إدارة الوصول_', '', ...lines, '', footer].join('\n'));
}

async function pickGroup(sock, reply, message, isGroup, arg, cmd) {
  if (!arg) {
    if (!isGroup) {
      await reply(`*ⓘ اختر مجموعة*\n\n› مثال: \`${cmd} 1\`\n\nاعرض أرقام المجموعات المتاحة باستعمال \`#listagrupos\`.`);
      return null;
    }
    const id = message.key.remoteJid;
    const found = (await fetchGroups(sock)).find((g) => g.id === id);
    return found || { id, name: 'هذه المجموعة' };
  }
  const n = Number(arg);
  const groups = await fetchGroups(sock);
  if (!Number.isInteger(n) || n < 1 || n > groups.length) {
    await reply('*⚠️ لم يتم العثور على المجموعة*\n\nلا توجد مجموعة بهذا الرقم. راجع `#listagrupos`.');
    return null;
  }
  return groups[n - 1];
}

async function permit(sock, reply, message, isGroup, arg) {
  const group = await pickGroup(sock, reply, message, isGroup, arg, '#permitir');
  if (!group) return;
  const first = !getSetting('allowedGroups').length;
  if (!allowGroup(group.id)) return reply(`*ⓘ لا توجد تغييرات*\n\nالمجموعة *${group.name}* مسموح بها بالفعل.`);
  return reply(first
    ? `*✅ تم حصر الوصول في مجموعة واحدة*\n\n› المجموعة المسموح بها: ${group.name}\n\nلن يرد البوت في المجموعات الأخرى.`
    : `*✅ تم السماح للمجموعة*\n\n› المجموعة: ${group.name}\n\nسيرد البوت في هذه المجموعة أيضاً.`);
}

async function remove(sock, reply, message, isGroup, arg) {
  const group = await pickGroup(sock, reply, message, isGroup, arg, '#quitar');
  if (!group) return;
  if (!removeGroup(group.id)) return reply(`*ⓘ لا توجد تغييرات*\n\nالمجموعة *${group.name}* غير موجودة في قائمة المجموعات المسموح بها.`);
  return reply(getSetting('allowedGroups').length
    ? `*✅ تم تعطيل المجموعة*\n\n› المجموعة: ${group.name}\n\nلن يرد البوت في هذه المجموعة.`
    : `*✅ تمت إزالة المجموعة من القائمة*\n\n› المجموعة: ${group.name}\n\nلم تعد هناك مجموعات محددة، وسيعود البوت للعمل في جميع المجموعات.`);
}

const ADMIN_MENU = [
  '',
  '╭─「 *الإدارة* 」',
  '╰─ _قائمة المالك_',
  '',
  '› *#grupos on/off*',
  '   تفعيل البوت أو إيقافه في المجموعات.',
  '› *#privado on/off*',
  '   تفعيل البوت أو إيقافه في الخاص.',
  '› *#listagrupos*',
  '   عرض المجموعات.',
  '› *#permitir <رقم>*',
  '   السماح لمجموعة.',
  '› *#quitar <رقم>*',
  '   إزالة مجموعة.',
  '› *#limite on/off*',
  '   تفعيل حدود الاستخدام أو إيقافها.',
  '› *#paquete "اسم الحزمة" "الناشر"*',
  '   تخصيص الملصقات الجديدة.',
  '› *#duracion*',
  '   مدة ملصقات الفيديو.',
].join('\n');

const MAX_PACK_TEXT = 60;

const PACK_USAGE = [
  '',
  '╭─「 *حزمة الملصقات* 」',
  '╰─ _التخصيص الافتراضي_',
  '',
  '*اسم الحزمة والناشر:*',
  '`#paquete "اسم الحزمة" "الناشر"`',
  '_مثال:_ `#paquete "ملصقاتي" "TIK🎶 @schatten2134"`',
  '',
  '*الناشر التلقائي (اسم منشئ الملصق):*',
  '`#paquete "ملصقاتي" +n`',
  '',
  '*بدون ناشر:*',
  '`#paquete "ملصقاتي"`',
  '',
  '*استعادة الإعدادات الافتراضية:*',
  '`#paquete reset`',
].join('\n');

const NAME_EMPTY = '*⚠️ الاسم فارغ*\n\nلا يمكن ترك اسم الحزمة فارغاً.';
const NAME_TOO_LONG = `*⚠️ الاسم طويل جداً*\n\nيمكن أن يحتوي اسم الحزمة على ${MAX_PACK_TEXT} حرفاً كحد أقصى.`;
const packSaved = (name, author) => `*✅ تم تحديث الحزمة*\n\n› الحزمة: ${name}\n› الناشر: ${author}\n\n_سيتم تطبيق ذلك على الملصقات الجديدة._`;

function setPack(reply, body) {
  const rest = body.trim().slice('#paquete'.length).trim();
  if (rest.toLowerCase() === 'reset') {
    setSetting('packName', null);
    setSetting('packAuthor', null);
    return reply('*✅ تمت استعادة الحزمة الافتراضية*\n\nستعود الملصقات الجديدة إلى اسم الحزمة والناشر الافتراضيين.');
  }
  const withCreator = rest.match(/^[“"]([^“”"]+)[”"]\s+\+n\s*$/i);
  if (withCreator) {
    const name = withCreator[1].trim();
    if (!name) return reply(NAME_EMPTY);
    if (name.length > MAX_PACK_TEXT) return reply(NAME_TOO_LONG);
    setSetting('packName', name);
    setSetting('packAuthor', null);
    return reply(packSaved(name, 'اسم منشئ الملصق.'));
  }
  const onlyName = rest.match(/^[“"]([^“”"]+)[”"]\s*$/);
  if (onlyName) {
    const name = onlyName[1].trim();
    if (!name) return reply(NAME_EMPTY);
    if (name.length > MAX_PACK_TEXT) return reply(NAME_TOO_LONG);
    setSetting('packName', name);
    setSetting('packAuthor', '');
    return reply(packSaved(name, 'بدون ناشر.'));
  }
  const match = rest.match(/^[“"]([^“”"]+)[”"]\s+[“"]([^“”"]+)[”"]\s*$/);
  if (!match) return reply(PACK_USAGE);
  const [name, author] = [match[1].trim(), match[2].trim()];
  if (!name || !author) return reply('*⚠️ حقول فارغة*\n\nلا يمكن ترك اسم الحزمة أو الناشر فارغاً.');
  if (name.length > MAX_PACK_TEXT || author.length > MAX_PACK_TEXT) {
    return reply(`*⚠️ الاسم أو الناشر طويل جداً*\n\nالحد الأقصى لكل منهما ${MAX_PACK_TEXT} حرفاً.`);
  }
  setSetting('packName', name);
  setSetting('packAuthor', author);
  return reply(packSaved(name, author));
}

function durationStatus() {
  const own = stickerSeconds(true);
  const forAll = getSetting('longForAll') === true;
  return [
    '',
    '╭─「 *مدة الملصقات* 」',
    '╰─ _إعدادات الفيديو_',
    '',
    '*المدة الحالية*',
    `› المالك: حتى ${own} ثانية.`,
    `› المستخدمون: حتى ${stickerSeconds(false)} ثانية.`,
    '',
    '*الأوامر المتاحة*',
    `› \`#duracion <ثوانٍ>\` — تغيير مدة الملصق للمالك (من ${STICKER_SECONDS.min} إلى ${STICKER_SECONDS.max} ثانية).`,
    forAll
      ? `› \`#duracion todos off\` — إعادة حد المستخدمين إلى ${STICKER_SECONDS.member} ثانية.`
      : `› \`#duracion todos on\` — السماح للمستخدمين بإنشاء ملصقات تصل مدتها إلى ${own} ثانية.`,
    '',
    '_تُنشأ الملصقات الأطول بجودة أقل حتى لا يتجاوز حجمها 1 ميغابايت._',
  ].join('\n');
}

function setDuration(reply, arg, arg2) {
  if (!arg) return reply(durationStatus());
  if (arg === 'todos') {
    if (arg2 !== 'on' && arg2 !== 'off') return reply(durationStatus());
    const on = arg2 === 'on';
    if ((getSetting('longForAll') === true) === on) {
      return reply(on
        ? `*ⓘ لا توجد تغييرات*\n\nيمكن للمستخدمين بالفعل إنشاء ملصقات تصل مدتها إلى ${stickerSeconds(false)} ثانية مثل المالك.`
        : `*ⓘ لا توجد تغييرات*\n\nالحد الحالي للمستخدمين هو ${stickerSeconds(false)} ثانية بالفعل.`);
    }
    setSetting('longForAll', on);
    return reply(on
      ? `*✅ تم تمديد المدة للمستخدمين*\n\nيمكن للمستخدمين الآن إنشاء ملصقات فيديو تصل مدتها إلى *${stickerSeconds(false)} ثانية*.\n\n_لإعادة الحد إلى ${STICKER_SECONDS.member} ثانية:_ \`#duracion todos off\``
      : `*✅ تمت استعادة المدة*\n\nأصبحت المدة القصوى لملصقات الفيديو لدى المستخدمين *${stickerSeconds(false)} ثانية*.\n\n_لمشاركة مدة المالك معهم:_ \`#duracion todos on\``);
  }
  const n = /^\d+s?$/.test(arg) ? parseInt(arg, 10) : NaN;
  if (!(n >= STICKER_SECONDS.min && n <= STICKER_SECONDS.max)) {
    return reply(`*⚠️ مدة غير صالحة*\n\nأدخل رقماً بين ${STICKER_SECONDS.min} و${STICKER_SECONDS.max} ثانية.\n\n_مثال:_ \`#duracion 20\``);
  }
  setSetting('stickerSeconds', n);
  return reply([
    '*✅ تم تحديث المدة*',
    '',
    `› المالك: حتى ${n} ثانية.`,
    `› المستخدمون: حتى ${stickerSeconds(false)} ثانية.`,
  ].join('\n'));
}

const handler = async (message, sock, reply, isGroup, body) => {
  if (body.trim().split(/\s+/, 1)[0].toLowerCase() === '#paquete') return setPack(reply, body);
  const [cmd, arg, arg2] = body.trim().toLowerCase().split(/\s+/);
  if (cmd === '#menu-owner') return reply(ADMIN_MENU);
  if (cmd === '#duracion' || cmd === '#duración') return setDuration(reply, arg, arg2);
  const groupCmd = { '#listagrupos': listGroups, '#permitir': permit, '#quitar': remove }[cmd];
  if (groupCmd) {
    try {
      return await groupCmd(sock, reply, message, isGroup, arg);
    } catch (e) {
      logger.error(`خطأ في الأمر ${cmd}: ${e?.stack || e}`);
      return reply('*❌ خطأ أثناء عرض المجموعات*\n\nتعذّر الحصول على قائمة المجموعات. حاول مجدداً.');
    }
  }
  const opt = OPTIONS[cmd];
  if (arg === 'on' || arg === 'off') {
    if ((getSetting(opt.key) !== false) === (arg === 'on')) return reply(opt.already[arg]);
    setSetting(opt.key, arg === 'on');
    return reply(opt[arg]);
  }
  return reply(optionStatus(cmd, opt, getSetting(opt.key) !== false));
};

module.exports = {
  command: '#grupos',
  aliases: ['#privado', '#limite', '#listagrupos', '#permitir', '#quitar', '#paquete', '#duracion', '#duración', '#menu-owner'],
  ownerOnly: true,
  handler,
};
