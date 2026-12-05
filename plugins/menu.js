const { stickerSeconds } = require('../config/settings');

const USER_MENU = [
  '╭─「 *TIK🎶 @schatten2134* 」',
  '╰─ _قائمة الأوامر_',
  '',
  '*إنشاء الملصقات*',
  '',
  '› *#s*',
  '   تحويل صورة أو فيديو إلى ملصق.',
  '› *#s "مرحبا"*',
  '   ملصق مع كتابة أسفله.',
  '› *#s+a*',
  '   ملصق فيديو مع الصوت.',
  '› *#s <link>*',
  '   إنشاء ملصق من رابط.',
  '› *#s <link> كامل*',
  '   فيديو دون قص.',
  '',
  '_المنصات المدعومة:_ TikTok وFacebook وX وYouTube وInstagram وPinterest.',
  '',
  '*التعديل والتحويل*',
  '',
  '› *#toimg*',
  '   تحويل الملصق إلى صورة.',
  '› *#tomp4*',
  '   تحويل الملصق المتحرك إلى فيديو.',
  '› *#recortar*',
  '   تحويل الفيديو إلى صيغة مربعة 1:1.',
  '   الأوضاع: `barras` و`blur`.',
  '› *#s-name "اسم الحزمة" "الناشر"*',
  '   تغيير اسم الحزمة والناشر.',
  '',
  '*ⓘ طريقة الاستخدام*',
  'أرسل الأمر مع صورة أو فيديو، أو قم بالرد على الملف بالأمر المناسب.',
];

const handler = async (message, sock, reply, isGroup, body, owner = false) => {
  const lines = [...USER_MENU, '', `_المدة القصوى لملصق الفيديو: ${stickerSeconds(owner)} ثانية._`];
  if (owner) lines.push('', '_قائمة المالك:_ `#menu-owner`');
  lines.push('', '_TikTok: @schatten2134 | WhatsApp: @Arouhal');
  await reply(`\n${lines.join('\n')}`);
};

module.exports = { command: '#menu', aliases: ['#ayuda', '#help', '#comandos'], handler };
