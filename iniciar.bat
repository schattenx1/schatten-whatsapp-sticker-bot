@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 أو أحدث غير مثبت. نزّله من https://nodejs.org
  pause
  exit /b 1
)
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo FFmpeg غير مثبت. ثبّته بالأمر: winget install Gyan.FFmpeg
  echo بعد ذلك أغلق هذه النافذة وشغّل iniciar.bat مجدداً.
  pause
  exit /b 1
)

where yt-dlp >nul 2>nul
if errorlevel 1 echo اختياري: لإنشاء ملصقات من الروابط ثبّت yt-dlp بالأمر: winget install yt-dlp.yt-dlp
where instaloader >nul 2>nul
if errorlevel 1 if not defined INSTALOADER_PATH echo اختياري: لإنشاء ملصقات من روابط Instagram ثبّت instaloader بالأمر: pip install instaloader

node -e "process.exit(+process.versions.node.split('.')[0]<20?1:0)"
if errorlevel 1 (
  echo يتطلب المشروع Node.js 20 أو أحدث. نزّله من https://nodejs.org
  pause
  exit /b 1
)

if defined BOT_NO_UPDATE_CHECK goto skipupdate
node utils\updater.js
if errorlevel 2 (
  set "BOT_NO_UPDATE_CHECK=1"
  call "%~f0"
  exit /b
)
:skipupdate

node -e "const d=Object.keys(require('./package.json').dependencies||{});process.exit(d.some(x=>!require('fs').existsSync('node_modules/'+x+'/package.json'))?1:0)"
if errorlevel 1 (
  echo جارٍ تثبيت الاعتماديات...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo تعذّر تثبيت الاعتماديات. تحقق من اتصال الإنترنت.
    pause
    exit /b 1
  )
)

:loop
node index.js
echo توقف البوت. ستتم إعادة المحاولة بعد 5 ثوانٍ. أغلق النافذة للخروج.
timeout /t 5 /nobreak >nul
goto loop
