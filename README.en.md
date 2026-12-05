# botstickers with sound

[Español](README.md) | **English**

WhatsApp bot for making stickers. It runs on Termux and Windows.

The bot replies in Spanish, and the commands are the same in every language.

<details>
<summary><b>Is this bot safe? (tap to see)</b></summary>

Yes, it's not a virus. Everything it includes is plain text files with code,
so you can open them and read what they do.

#### What it does

- Connects to your WhatsApp as a linked device, just like WhatsApp Web.
- Only replies when someone sends a command (#menu, #s, #s+a, #toimg, #tomp4,
  #recortar, #s-name and the owner commands). It never sends messages on
  its own or posts statuses.
- The owner commands (#menu-owner, #grupos, #privado, #limite, #listagrupos, #permitir,
  #quitar, #paquete and #duracion) only work from your personal number. If someone else sends
  them, the bot doesn't answer.
- Turns the photos and videos people send into stickers, and deletes the
  temporary files by itself.

#### What it doesn't do

- It doesn't send your data, photos or messages to other servers.
- It doesn't read your contacts or the files on your phone.
- It doesn't ask for passwords or payment details.

#### What it connects to

- During installation, it downloads what it needs from Termux (pkg) and
  npm, which are the official sources.
- yt-dlp and instaloader don't come with the bot. If you want stickers
  from links, you install them yourself with pkg, winget or pip, from
  their official sources.
- When it starts, it checks GitHub for the current WhatsApp Web version.
  After that it only talks to WhatsApp.
- When you start it, it checks GitHub for a new version of the bot. It
  only downloads it if you accept.
- If someone uses `#s <link>`, the bot downloads that video from the
  link's site (TikTok, Facebook, X, YouTube or Pinterest with yt-dlp; Instagram with
  instaloader). It only downloads public videos and doesn't ask for
  your account on any of those sites. Pinterest photos are downloaded
  by the bot directly from Pinterest's image servers.

#### Where your data stays

Your WhatsApp session is saved in the `baileys_auth_info` folder, inside
the bot's folder, and it isn't uploaded anywhere.

To delete it on Android, stop the bot and type this in Termux:

```bash
rm -rf ~/botstickers/baileys_auth_info
```

The folder is inside Termux's private storage, so it doesn't show up in
the file manager and can't be deleted from there. If you uninstall
Termux, it's deleted too.

On Windows, close the bot and delete the `baileys_auth_info` folder inside
the bot's folder.

You can also log out the session from WhatsApp, in Linked devices.

Your owner number is saved in `config/owners.json`, and what you choose
with #grupos, #privado, #limite, #permitir, #paquete and #duracion is saved in
`config/settings.json`. Both files stay on your phone or PC.

#### Things to keep in mind

- WhatsApp doesn't officially allow bots on regular accounts, so there's a
  small risk the number gets banned. If that worries you, use a number
  that isn't your main one.
- It's best if only you or a small group use the bot. The fewer people
  send commands, the lower the risk. With `#privado off` the bot stops
  replying in private chats, and with `#permitir` you can keep it only in
  the groups you choose.
- Type your owner number correctly. Whoever has that number can use the
  bot without limits and control its commands.
- Making the bot's number public is risky. If many people message it, the
  bot sends lots of messages in a row, and WhatsApp may treat it as spam
  and ban the number. If some people also report it, a ban is more likely.
  So if you're going to share it, use a separate number you don't mind
  losing.
- Only download the bot from its creator. If someone gives you a modified
  copy, there's no way to be sure it's the same.
- Never share the `baileys_auth_info` folder: with it, someone could get
  into your WhatsApp.

</details>

## Video tutorial that TikTok removed

https://github.com/user-attachments/assets/dbd03b35-76f3-4806-a1fa-f1958b2dbc60

## Commands

| Command | What it does |
| --- | --- |
| `#menu` | Shows the list of commands |
| `#s` | Turns a photo or video into a sticker |
| `#s "hola"` | Sticker with the text "hola" at the bottom |
| `#s <link>` | Sticker from a link (TikTok, Facebook, X, YouTube, Instagram or Pinterest), cropped square and centered |
| `#s <link> completo` | Same, but with the whole video centered (not cropped) |
| `#s+a` | Video sticker with sound |
| `#s+a <link>` | Sticker with sound from a link |
| `#toimg` | Sticker to image |
| `#tomp4` | Animated sticker to video |
| `#recortar` | Crops a video to 1:1 |
| `#s-name "pack" "author"` | Changes a sticker's pack name and author |
| `#s-name "pack"` | Changes a sticker's pack name and leaves it with no author |

Send the command together with the photo or video, or as a reply to a
message.

### Owner commands

The owner is your personal number. The bot asks for it the first time you
start it, after you choose how to link it, and saves it in
`config/owners.json`. Only that number can use these commands. If someone
else sends them, the bot doesn't answer.

The bot always works for the owner, even when it's turned off in groups
or private chats.

| Command | What it does |
| --- | --- |
| `#menu-owner` | Shows the list of owner commands |
| `#grupos on` / `#grupos off` | Lets the bot work in groups or not |
| `#privado on` / `#privado off` | Lets the bot work in private chats or not |
| `#limite on` / `#limite off` | Turns the command limit on or off for everyone (off by default) |
| `#listagrupos` | Shows the groups the bot is in |
| `#permitir <number>` | Makes the bot work only in the groups you allow |
| `#quitar <number>` | Removes a group from the allowed list |
| `#paquete "name" "author"` | Changes the pack and author of the stickers the bot makes |
| `#paquete "name" +n` | Changes the pack and keeps the name of whoever makes the sticker as the author |
| `#paquete "name"` | Changes the pack and leaves the stickers with no author |
| `#paquete reset` | Goes back to the usual pack and author |
| `#duracion` | Shows how long the owner's and users' video stickers last |
| `#duracion <seconds>` | Changes how long the owner's video stickers last, from 5 to 30 s (20 by default) |
| `#duracion todos on` / `#duracion todos off` | Lets users make stickers as long as the owner's, or sets them back to 12 s |

The number for `#permitir` and `#quitar` is the one shown in
`#listagrupos`. You can also send `#permitir` or `#quitar` inside the
group, without a number. If no groups are allowed, the bot works in all
of them.

#### Change the owner number

The bot asks for the owner number only when you link it for the first
time. To change it later, edit `config/owners.json` and restart the bot.

In Termux, stop the bot with Ctrl+C and type this line. Replace
50212345678 with your new number, all together and with the country code:

```
cd ~/botstickers && echo '["50212345678"]' > config/owners.json && bash start.sh
```

On Windows, close the bot, open `config\owners.json`, change the number
between the quotes, save the file and open `iniciar.bat`.

To have more than one owner, separate the numbers with commas:
`["50212345678", "50287654321"]`.

If you delete `config/owners.json`, the bot won't ask for the number again
until you link it again. Until then, the owner commands only work from the
bot's own number.

Without `#paquete`, stickers come out with the OPglobalBOT pack and the
name of whoever made them as the author. With `#paquete` they all come out
with the pack and author you choose. Stickers that were already made don't
change.

<details>
<summary><b>Usage limits (tap to see)</b></summary>

The bot limits how many commands each person can send and how often.
That gives WhatsApp fewer reasons to treat it as spam and keeps the phone
from getting overloaded. It also stops a single person from keeping the
bot busy all the time.

The limit of 10 commands every 10 s per person is always on to protect
the number. The rest are off by default. They matter most if you decide
to let more people use the bot, for example in a group or if you share its
number. To turn them on, send `#limite on`.

| Limit | What happens if someone goes over it |
| --- | --- |
| 1 s between commands | The bot waits that second, then runs it |
| 5 s between heavy conversions (`#s+a`, `#tomp4`, `#recortar`, `#s <link>`) | The bot waits those seconds, then runs it |
| 10 commands every 10 s per person (always on) | It says how long to wait |
| 6 heavy conversions per minute | It says how long to wait |
| 15 stickers per hour per person | It says in how many minutes they can make more |
| 25 commands every 10 s in the same group | It says in the group how long to wait |

The limits count the last 10 s, 1 min or 1 hour from now, so they free
up little by little. The warning is sent at most once every 30 s per
person. Between warnings, the bot ignores that person's commands without
replying. The same person counts the same whether WhatsApp sends their
number or a hidden ID (LID).

None of these limits apply to the owner, and the owner's commands don't
count toward the group limit.

With `#limite on` you turn them on for everyone, and with `#limite off`
you turn them off again. Even when they're off, the limit of 10 commands
every 10 s stays on, and the bot still waits a little between each message
and sticker it sends, and never sends more than 20 stickers per minute. That can't be turned off, because it's
what protects the number from a ban the most.

</details>

### Stickers from links

Send `#s` or `#s+a` followed by a video link, for example
`#s https://vm.tiktok.com/...`. The bot downloads the video, removes the
black borders and crops it square. If you add `completo`, it doesn't crop
it and the whole video is shown. With `#s+a` the sticker has the video's
sound.

It only accepts links from TikTok, Facebook, X (Twitter), YouTube,
Instagram and Pinterest.
With any other site it replies that it isn't allowed.

From Instagram it accepts public posts and reels. From a carousel it
uses the first photo or video. Stories and private accounts don't work
because they require logging in.

From YouTube it accepts videos and shorts, including `youtu.be` links.
Channels and playlists are not supported.

From Pinterest it accepts video and image pins, including `pin.it`
short links. Whole boards are not supported.

The video can be up to 50MB and up to 2 minutes long (Instagram videos
aren't checked for length). The sticker uses the first 12 seconds when a user
makes it and 20 when the owner does (change it with `#duracion`). The longer the
sticker, the more it gets compressed so it stays under 1 MB.

**Links:** `#s <link>` needs [yt-dlp](https://github.com/yt-dlp/yt-dlp) for TikTok,
Facebook, X, YouTube and Pinterest, and [instaloader](https://instaloader.github.io/) for Instagram. Both
are optional: without them, everything else works the same.

Copy and paste each line separately.

Termux:

```
pkg install -y python
```

```
pip install -U yt-dlp instaloader
```

Windows (cmd or PowerShell):

```
winget install yt-dlp.yt-dlp
pip install instaloader
```

Linux: install the `yt-dlp` package with your system's package manager, then:

```
pip install instaloader
```

You can also put the executables in `bin/yt-dlp` and `bin/instaloader`,
or set their paths with the `YTDLP_PATH` and `INSTALOADER_PATH` variables.

## Performance

<details>
<summary><b>Bot speed (tap to see)</b></summary>

The bot makes the stickers on the same phone or PC where you installed
it, so the speed depends on that device. On a low-end phone, stickers
take longer than on a high-end phone or a PC.

Photos come out fast on almost any device. Videos take longer, because
the bot converts them several times, lowering the quality each time,
until the sticker is as small as WhatsApp allows. `#s+a` takes a bit
longer because it also extracts the audio. With a link, it first has to
download the video, so your internet speed matters too.

The bot converts up to 3 videos at a time. If more arrive, they wait
their turn, and the bot tells each person how many files are ahead of
theirs. If a conversion takes more than 2 minutes, the bot cancels it and
says it took too long. If more than 30 are waiting, it reacts with 🕐 and
doesn't make that sticker. The owner's videos don't wait in line: they go
first as soon as a spot frees up and never get 🕐.

On Termux you can change how many it converts at a time when you start
the bot. On a high-end phone you can raise it to 5:

```bash
cd ~/botstickers && FFMPEG_MAX_CONCURRENT=5 bash start.sh
```

If your phone is low-end and Termux closes by itself while making
stickers, lower it to 1 with `FFMPEG_MAX_CONCURRENT=1`.

To make it faster:

- Turn off battery saving for Termux. If it's on, Android may slow the
  bot down or close it.

</details>

## Android (Termux)

### Install the bot

1. Install the Termux app from [F-Droid](https://f-droid.org/packages/com.termux/),
   [GitHub](https://github.com/termux/termux-app/releases) or the
   [Play Store](https://play.google.com/store/apps/details?id=com.termux).
2. To install the bot, open Termux, paste this line and press Enter:

   ```bash
   pkg update -y && pkg upgrade -y -o Dpkg::Options::="--force-confnew" && pkg install -y git && git clone https://github.com/opgbl/botstickers ~/botstickers && cd ~/botstickers && bash start.sh
   ```

   The first time takes a few minutes, because it downloads everything the bot needs.
3. Choose how to link the bot: `1` with a code or `2` with a QR.
4. The bot asks for your personal number, the owner's. If you chose a code,
   it first asks for the number you're going to link too. Type the numbers
   all together, with the country code and no spaces: `+50212345678`, not
   `+502 1234 5678`.
   The code lasts about 2 minutes. If it expires, the bot shows a new one.

If you get `dpkg was interrupted, you must manually run 'dpkg --configure -a'`,
a previous Termux install stopped halfway. Copy this and then paste the
install command again:

```bash
dpkg --configure -a
```

If it asks something with `[Y/I/N/O/D/Z]`, type `Y` and press Enter.

If you get `Mirror sync in progress?` or `Failed to fetch`, the package
server Termux picked was being updated. Type:

```bash
termux-change-repo
```

Pick a server from **North America** or **Europe** (not one from China),
move with the arrow keys and press Enter. Then paste the install command
again. If `termux-change-repo` doesn't exist, just paste the install
command again.

### Stop the bot

Press `CTRL` + `C` (the `CTRL` key is in the row of keys above the
keyboard). If it says "Reiniciando en 5 s", press `CTRL` + `C` again
before it starts again.

If Android closed Termux and the bot keeps replying even though you can't
see its session anymore, stop it with:

```bash
pkill -f start.sh; pkill -f "node index.js"
```

To close Termux completely, type `exit` or tap "Exit" in the Termux
notification.

### Start the bot again

```bash
cd ~/botstickers && bash start.sh
```

You don't need to link it again: the session stays saved in the
`baileys_auth_info` folder.

If the bot was still running in the background, `start.sh` closes that
copy before starting. That way there are never two copies at once.

### Update the bot

Every time you start the bot with `bash start.sh`, it checks for a new
version and asks if you want to update. Type `si` and Enter.

To update by hand, stop the bot and type:

```bash
cd ~/botstickers && git pull && bash start.sh
```

If it says it couldn't update because you changed the bot's files,
discard those changes and update:

```bash
cd ~/botstickers && git checkout . && git pull && bash start.sh
```

You don't lose the session or your settings: the `baileys_auth_info`
folder, `config/owners.json` and `config/settings.json` aren't touched
when updating.

### If the bot stops replying when you leave Termux

Android closes apps running in the background to save battery. If it closes
Termux, the bot stops replying, and when you open it again it no longer
answers commands older than 2 minutes. To avoid it:

- When Termux asks whether to stop optimizing battery usage, tap
  "Allow". If you already cancelled it, go to Settings → Apps → Termux →
  Battery and choose "Unrestricted".
- Leave the Termux tab open. Don't close it from the recent apps.
- Termux should show up in your notifications with "wake lock held". If it
  doesn't, tap "Acquire wakelock" in that notification.

### Connection problems or linking again

If the bot doesn't connect, keeps disconnecting, or you logged out the
session in WhatsApp, delete the session and link it again:

```bash
rm -rf ~/botstickers/baileys_auth_info && cd ~/botstickers && bash start.sh
```

### If the bot no longer replies to your commands

Versions of the bot from before December 3, 2026 stopped receiving messages
even though they said "Bot Conectado". This happened because WhatsApp
changed how it sends contacts' status updates. First update the bot (see
[Update the bot](#update-the-bot)). The first time it starts after the
update, the bot can take a few minutes to catch up on pending messages.
Commands sent to it while it was stuck get no reply.

If the bot still doesn't answer commands after updating, and nothing above
worked, reinstall Termux from scratch:

1. Go to Settings → Apps → Termux and tap "Force stop".
2. Open "Storage" and tap "Clear data" and "Clear cache".
3. Open Termux and install the bot again with the command in
   [Install the bot](#install-the-bot).

This deletes everything that was in Termux, including the bot and its
session, so you'll have to link it again. Before linking it, log out the
bot's old session in WhatsApp (the steps are further down, in "Log out the
linked device").

### Remove the bot completely

1. Stop the bot.
2. Log out the session in WhatsApp (the steps are further down, in
   "Log out the linked device").
3. Delete the bot's folder:

   ```bash
   rm -rf ~/botstickers
   ```

4. Optional: if you don't use Node.js or ffmpeg for anything else, you
   can remove them too:

   ```bash
   pkg uninstall -y nodejs-lts ffmpeg
   ```


## Windows

### Install the bot

1. Install [Node.js](https://nodejs.org) (version 20 or newer).
2. Install ffmpeg. In PowerShell or CMD:

   ```
   winget install Gyan.FFmpeg
   ```

3. Download the bot from Code > Download ZIP and unzip it.

   You can also download it with Git. If you don't have it, install it in
   PowerShell or CMD with `winget install Git.Git`, close the window and
   open a new one. Then type:

   ```
   git clone https://github.com/opgbl/botstickers
   ```

   The bot ends up in the `botstickers` folder, inside the folder where you
   typed the command. If you didn't change folders, it's
   `C:\Users\YourUser\botstickers`.

4. Open `iniciar.bat`. The first time, it installs the dependencies.
5. Choose how to link the bot: `1` with a code or `2` with a QR.
6. The bot asks for your personal number, the owner's. If you chose a code,
   it first asks for the number you're going to link too. Type the numbers
   all together, with the country code and no spaces: `+50212345678`, not
   `+502 1234 5678`.
   The code lasts about 2 minutes. If it expires, the bot shows a new one.

### Stop the bot

Close the `iniciar.bat` window. You can also press `Ctrl` + `C` and, when
it asks "¿Desea terminar el trabajo por lotes?" ("Terminate batch job?"),
type `S` (or `Y`) and Enter.

### Start the bot again

Open `iniciar.bat` again. You don't need to link it again.

### Update the bot

Every time you open `iniciar.bat`, it checks for a new version and asks
if you want to update. Type `si` and Enter. You keep your session and
settings.

If `iniciar.bat` never says "Buscando actualizaciones...", you have an
old version that doesn't update itself. Update it by hand once:

1. Stop the bot.
2. Download the ZIP again and unzip it into a new folder.
3. Copy the `baileys_auth_info` folder and the `config/owners.json` and
   `config/settings.json` files from the old folder into the new one. If
   `config/settings.json` doesn't exist, it's because you never used the
   owner commands, and you don't need to copy it.
4. Open `iniciar.bat` in the new folder.

If you downloaded the bot with Git, just type `git pull` in the bot's
folder and open `iniciar.bat`.

### If the bot no longer replies to your commands

Versions of the bot from before December 3, 2026 stopped receiving messages
even though they said "Bot Conectado". Update the bot as explained above.
The first time it starts after the update, the bot can take a few minutes to
catch up on pending messages. Commands sent to it while it was stuck get no
reply.

### Connection problems or linking again

If the bot doesn't connect, keeps disconnecting, or you logged out the
session in WhatsApp, stop the bot, delete the `baileys_auth_info` folder
and open `iniciar.bat` again.

### Remove the bot completely

1. Stop the bot.
2. Log out the session in WhatsApp (the steps are below).
3. Delete the folder where you unzipped the bot.
4. Optional: if you don't use Node.js or ffmpeg for anything else,
   uninstall Node.js from Settings > Apps, and ffmpeg with:

   ```
   winget uninstall Gyan.FFmpeg
   ```

## Log out the linked device

This disconnects the bot from your WhatsApp. It's useful if you won't use
it anymore, if you think someone else has your session, or if you want to
link another number.

1. Open WhatsApp on your phone.
2. On Android, tap the three dots (⋮) at the top right. On iPhone, go to
   Settings.
3. Go to Linked devices.
4. Tap the bot's device and then Log out.

After this the bot can't get in anymore. If you start it, it will show
"Sesión cerrada por WhatsApp". To use it again, follow the steps in
"Connection problems or linking again" for Termux or Windows.

If you change phones or link the bot again, also remove the old device
from Linked devices.
