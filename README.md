# PrompterBar

**[Download for Windows](https://github.com/MidnightLabDev/prompterbar/releases/latest/download/PrompterBar-Setup.exe)** · [Download for Mac](https://github.com/MidnightLabDev/prompterbar/releases/latest/download/PrompterBar-Mac.dmg) · [Download for Linux](https://github.com/MidnightLabDev/prompterbar/releases/latest/download/PrompterBar-Linux.AppImage) · [Website](https://midnightlabdev.github.io/prompterbar/)

A free, open-source teleprompter bar that sits right under your webcam, so you can read your script while looking at the camera. It stays hidden when you share your screen or record.

![PrompterBar sitting under the webcam during a video call](docs/screenshots/call.jpg)

<p>
  <img src="docs/screenshots/editor.png" width="49%" alt="Script editor with English and Arabic, Voice mode" />
  <img src="docs/screenshots/ai-translate.png" width="49%" alt="AI scripts: translate into any language, here Gulf Arabic" />
</p>
<p align="center">
  <img src="docs/screenshots/studio.png" width="32%" alt="Studio mode on a second screen with a note from the phone" />
  <img src="docs/screenshots/remote.png" width="32%" alt="Phone remote QR code" />
  <img src="docs/screenshots/arabic.png" width="32%" alt="The app in Arabic" />
</p>

## Before you start

PrompterBar downloads the speech engines and models it needs by itself the first time you use each feature. You only need to set up a few things on your computer.

**Windows (10 version 2004 or later, 64-bit)**

- **First open:** the app isn't code-signed yet, so Windows may show "Windows protected your PC". Click **More info**, then **Run anyway**. You only do this once.
- **Microsoft Visual C++ Redistributable (x64)** is needed for call transcription. Most PCs already have it. If transcribing fails with a message about it, install it from [aka.ms/vs/17/release/vc_redist.x64.exe](https://aka.ms/vs/17/release/vc_redist.x64.exe) and try again.
- **NVIDIA graphics card (optional, much faster recaps):** update to a recent NVIDIA driver (version 551.61 or newer) from [nvidia.com/drivers](https://www.nvidia.com/drivers). Without one, PrompterBar uses your processor instead.
- **Microphone access:** Settings → Privacy & security → Microphone → turn on **Microphone access** and **Let desktop apps access your microphone**.

**Mac (macOS 10.15 or later)**

- **First open:** the app isn't notarised yet. Right-click PrompterBar in Applications, choose **Open**, then **Open** again. If macOS still blocks it, go to System Settings → Privacy & Security and press **Open Anyway**. If it says the app "is damaged", open Terminal and run `xattr -cr /Applications/PrompterBar.app`, then open it again.
- **Microphone:** allow it when asked, or turn it on later in System Settings → Privacy & Security → Microphone.
- **Shortcuts:** on a Mac, Ctrl+Alt means ⌘ Cmd + ⌥ Option (so play/pause is Cmd+Option+Space). If macOS or another app already uses one of these keys, ⚙ Settings lists it.
- **Call transcription** needs macOS 11 or later.
- **Phone remote:** the first time you turn it on, macOS may ask whether PrompterBar may accept incoming network connections. Choose **Allow**.

**Linux (64-bit, X11 or Wayland)**

- **AppImage:** make it executable (`chmod +x PrompterBar-Linux.AppImage`) and run it. Some newer distributions need `libfuse2` for AppImages. The AppImage updates itself; the .deb does not, so download the new .deb from Releases.
- **See-through bar:** your desktop needs a compositor (GNOME, KDE and most desktops have one). Without it the bar has a dark box around it.
- **Wayland:** some Wayland desktops don't let apps stay on top or use global shortcuts. If the bar hides behind other windows or the shortcuts do nothing, choose "GNOME on Xorg" (or your desktop's X11 session) at the login screen.
- **Saved keys:** keys and calendar links are encrypted with your desktop's keyring (GNOME Keyring or KWallet). Without a keyring they are only scrambled, not encrypted.
- Hiding from screen share and recording the call's sound are not available on Linux; your microphone is recorded.

**Free disk space**

About 3 GB covers everything: the Arabic voice pack (318 MB), the graphics-card speech engine (736 MB) and the best call model (1.6 GB). Smaller choices need far less: English voice only is 40 MB.

**Optional extras (only if you want those features)**

- An AI key (Claude or OpenAI), or [Ollama](https://ollama.com) installed for free, offline AI.
- A private calendar link from Google or Outlook, for Next meeting.
- A Notion integration token or a Linear API key, for sending recaps.

## Features

- Floats at the top of your screen, right under the webcam, above Zoom, Teams and Meet
- Hidden from screen share and screen recordings (Windows 10 version 2004 or later, and Mac; Linux does not support this)
- Three ways to scroll:
  - **Manual**: smooth scrolling at the speed you set
  - **Talk**: scrolls while you speak and pauses when you stop. Works in any language
  - **Voice**: follows the exact words you say in 23 languages, even when one script mixes two (for example English and Arabic). Speech runs offline on your computer. Auto picks the language from your script. Voice packs download once, most about 40 to 50 MB: English, English (India), Arabic (318 MB, Modern Standard), French, Spanish, German, Turkish, Portuguese, Italian, Dutch, Polish, Catalan, Russian, Ukrainian, Uzbek, Persian, Hindi, Gujarati, Telugu, Chinese, Japanese, Korean and Vietnamese. If your script is in a language without a voice pack (for example Urdu), Voice mode says so and uses Talk mode instead
- Pick your microphone, with a live level meter
- Saved scripts library: keep as many scripts as you like, and open or drop in .txt, .md and Word (.docx) files
- Jump points: start a line with `#` and jump between sections with Ctrl+Alt+← / →
- 3, 5 or 10 second countdown before scrolling starts
- Dark, light and high-contrast themes, adjustable text size and background
- Drag and resize the bar anywhere; it remembers where you left it (⌖ puts it back under the camera)
- Arabic and other right-to-left scripts work out of the box
- Mirror and upside-down modes for glass teleprompter rigs
- **Studio mode**: fill a whole second screen or teleprompter glass, with its own big text size (A− / A+ while reading)
- **Phone remote**: scan a QR code and control the prompter from your phone on the same Wi-Fi: play, pause, speed, jump, text size, and send a note to the screen. Off until you turn it on; the link carries a secret key. It picks your Wi-Fi or cable address and skips WSL, Docker, VirtualBox and VPN adapters. The first time, Windows may ask to allow PrompterBar through the firewall: tick **Private networks** and press **Allow**
- **Clickers and foot pedals**: turn on in ⚙ Settings. Page Down moves on, Page Up goes back, while you're reading. Off by default, because while it's on those keys stop working in your slides and browser
- App in English, Arabic, Spanish, French, Turkish, Urdu, Hindi, Portuguese and Chinese (⚙ → App language; Automatic follows your system). Arabic and Urdu are right to left. Translations can be improved by anyone: see [CONTRIBUTING.md](CONTRIBUTING.md)
- Windows, Mac and Linux
- Global shortcuts, so you never have to click it during a call
- Everything is saved on your computer, with no account and no cloud

- **Call recaps**: record a call, get a transcript made on your own computer, then a summary with decisions and action items (see below)
- **People**: a page for each person you talk to, with your calls together, who owes what, and a nudge when you're due a catch-up (see below)
- **Next meeting from your calendar**: your next meeting, its join link, who's on it and talking points, from your own private calendar link (see below)
- **Import recordings** you already have (MP3, M4A, WAV, OGG, WebM, MP4, MOV) and get the same transcript and summary
- **Call detection** on Windows: "Call started in Zoom. Record?" It only asks; it never records by itself
- **Speaker names**: tells voices apart and remembers people you've named, all on your computer
- **Send to Notion or Linear** with your own token or key
- **Reading line**: a line across the middle of the prompter to keep your place (Ctrl+Alt+L)

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+Alt+Space | Play / pause |
| Ctrl+Alt+↑ / ↓ | Faster / slower |
| Ctrl+Alt+← / → | Previous / next jump point |
| Ctrl+Alt+R | Back to the start |
| Ctrl+Alt+E | Switch between edit and prompt |
| Ctrl+Alt+V | Switch scroll mode (Manual, Talk, Voice) |
| Ctrl+Alt+L | Show / hide the reading line |
| Ctrl+Alt+C | Start / stop recording a call |
| Ctrl+Alt+H | Hide / show the bar |

On a Mac, use ⌘ Cmd + ⌥ Option in place of Ctrl+Alt (the app shows the Mac keys). If another app already uses one of these keys, ⚙ Settings lists it so you know why it does nothing.

## Run it from source (Windows, Git Bash)

You need [Node.js 20 or newer](https://nodejs.org).

```bash
git clone https://github.com/MidnightLabDev/prompterbar.git
cd prompterbar
npm install
npm run dev
```

## Make a release

Bump `version` in `package.json`, then push a tag (for example `git tag v0.6.1 && git push --tags`). GitHub Actions builds the Windows installer, the Mac app and the Linux AppImage and deb, and publishes them to Releases.

## Build the Windows installer yourself

```bash
npm run dist
```

The installer and a portable `.exe` land in the `dist/` folder.

## AI scripts (optional, your own key)

Click ✨ AI in the editor to:

- **Write from notes**: paste rough notes, pick a tone, length and language, get a ready-to-read script with jump points.
- **Translate**: from any language into any of the 23 voice-follow languages, or type another one under **Other…**. It works out which language your script is in by itself and writes it to sound natural when spoken. Regional versions: Arabic (Modern Standard, Gulf, Levantine, Egyptian, Iraqi, Maghrebi), Spanish (Spain, Latin America), Portuguese (Brazil, Portugal), French (France, Canada), Chinese (Simplified, Traditional) and English (American, British, Indian). A script in Arabic goes into English by default; otherwise PrompterBar remembers the language you picked last.
- **Rewrite for speaking**: shorter sentences, easier words, section jump points, in the same language or another one.

Right-to-left scripts (Arabic, Persian) keep their jump points, and Chinese and Japanese scripts are measured in characters, not words.

Works with your own Claude (Anthropic) or OpenAI key, or any OpenAI-compatible service such as OpenRouter or Groq. For free and fully offline, install [Ollama](https://ollama.com) and use `http://localhost:11434/v1` with no key. The old version is kept in your library whenever you replace a script.

## Call recaps

Open the **Recaps** tab and press **● Record** (or Ctrl+Alt+C) when your call starts. The bar shows a red timer while it records, even while you read your script.

- **Records** your microphone and, on Windows, the sound of the call (everything your computer plays), so it works with Zoom, Teams, Meet, Slack or a phone app on your screen. No bot joins the call. On Mac only your microphone is recorded for now.
- **Transcribes on your computer** with [whisper.cpp](https://github.com/ggml-org/whisper.cpp). Nothing is uploaded. With an NVIDIA graphics card it uses the graphics card; otherwise the processor. English, Arabic and many more languages, with timestamps. When the call audio is recorded too, lines are marked **You** and **Them**.
- Pick the speech model in ⚙: Base (148 MB, fastest), Small (488 MB), Medium (1.5 GB) or Large v3 Turbo (1.6 GB, best, especially for Arabic; the default with a graphics card). The first transcription downloads the engine (9 MB, or 736 MB for the NVIDIA graphics card version) and the model, once.
- **✨ Summarize** sends the transcript to the AI service you set up (Claude, OpenAI, or a local Ollama for free and offline) and writes a summary, decisions and action items with owner and due date, in the language of the call, or in any language you pick under ⚙ → **Summaries in**. Optional: without AI you still get the transcript.
- **Spoken language** in ⚙ lists every language Whisper transcribes (about 100). Leave it on Detect automatically, or pick one when a call is all in one language.
- Notes, an editable title, search across all recordings, delete.
- **Export**: copy as Markdown (pastes straight into Notion), save as .md, .txt or PDF.

Recordings are kept in your PrompterBar folder (📁 opens it). On Windows: `%APPDATA%\PrompterBar\recaps`.

**Please tell everyone on the call that you are recording.** Many countries and states require their consent.

Mac: the speech engine is built into the Mac app by the release workflow and needs macOS 11 or later. Apple-chip Macs start on the Large v3 Turbo model; Intel Macs start on Small, which is much quicker on them. If a Mac build doesn't include the engine, the app says "Transcription on Mac coming soon" and still records.

## People

Open the **People** tab to keep a simple page for everyone you talk to.

![A person page in PrompterBar](docs/screenshots/people.png)

- **Add a person** with **＋ Add person**. Only the name is needed. Under ⚙ you can add their role, company, email and other names they go by (for example "Sam R." or their name in Arabic), so PrompterBar recognises them in your recaps.
- **Link a call**: open a recap and use **People on this call** to pick someone or type a new name. PrompterBar also spots names it knows in the title, notes, transcript and summary and shows them with a **?**. Click ✓ to add them or ✕ if they weren't on the call. Nobody is added without your click.
- **Who owes what**: each page has two lists, **You owe them** and **They owe you**. Action items from a recap summary are added automatically when the summary names the owner (or, for your own tasks, when they were the only person on the call). Add your own items too, set a due date, and tick them off. Overdue items turn red. Double-click an item to edit it, ⇄ moves it to the other list, ↗ opens the call it came from.
- **Calls**: every call you linked, newest first. Click one to open the recap.
- **Catch-ups**: under ⚙ pick how often you want to talk (every week, 2 weeks, 4 weeks, month or 3 months). People you're due to catch up with move to the top of the list. Each person shows when you last talked. Had a chat you didn't record? Press **✓ Talked today**.
- **✨ Where we left off**: before your next call, press it for a short brief from your last few calls and open items, written in the language of your calls, or the one you picked under Recaps → ⚙ → **Summaries in**. It uses the AI you set up, only when you press it, and works offline with Ollama. Without AI you get a quick brief: your last call, part of its summary and what's still open.
- **During a call**: press 📌 on someone's page to show their open items in a corner of the prompter. 👤 on the prompter hides or shows them. Tick an item there to mark it done.
- **Search** people by name, company, notes or to-do. **Export** a page with ⧉ MD (copy as Markdown) or **.md** (save a file).

People are saved on your computer in your PrompterBar folder (Windows: `%APPDATA%\PrompterBar\people`). Links to calls are saved inside each recap.

## Next meeting from your calendar

PrompterBar can show your next meeting at the top of the bar. Click it to see when it is, who's on it (matched to your People pages), the join link and talking points.

It uses the private calendar link that Google and Outlook give you. No sign-in is needed. Open ⚙ → **Calendar**, paste the link and press Add.

**Google Calendar**
1. On a computer, open [calendar.google.com](https://calendar.google.com).
2. Click ⚙ → **Settings**.
3. On the left, under **Settings for my calendars**, click your calendar.
4. Scroll down to **Integrate calendar** and copy the **Secret address in iCal format**.

**Outlook / Microsoft 365**
1. Open [outlook.office.com](https://outlook.office.com).
2. Click ⚙ → **Settings** → **Calendar** → **Shared calendars**.
3. Under **Publish a calendar**, pick your calendar and **Can view all details**, then press **Publish**.
4. Copy the **ICS** link.

(Outlook.com works the same way from outlook.live.com.)

Treat this link like a password: anyone who has it can see your calendar. If it ever leaks, reset it in the same place and paste the new one into PrompterBar.

- Repeating meetings and time zones are handled.
- **Join** opens the meeting link in your own browser.
- **✨ Talking points** uses your AI (only when you press it) to write a short brief from the invite, open items with those people and your last calls. Without AI you still get the open items and recent calls.
- Recordings you start during a meeting are named after it.

## Import recordings

Already have a recording? In the **Recaps** tab press **Import** or drag files onto it. MP3, M4A, WAV, OGG, WebM, MP4 and MOV work. The sound is read inside PrompterBar (no extra programs to install), then transcribed and summarised like any other recap. Long files (2 hours and more) are fine.

## Call detection (Windows)

When Zoom, Teams, Webex, Slack, Discord or a call in your browser starts using your microphone, PrompterBar shows **"Call started in Zoom. Record?"** with **Record**, **Dismiss** and **Don't ask for this app**.

- It **never records by itself**. It only asks.
- It looks at the same "apps using your microphone" list Windows shows in its privacy settings. Nothing is sent anywhere.
- Turn it off in ⚙ → **Call detection**. Apps you said "Don't ask" for are listed there, and you can bring them back.
- On Mac this is not available yet: press ● Record (Ctrl+Alt+C) when your call starts.

## Speaker names

Press **🗣 Find speakers** in a recap. PrompterBar groups the lines by voice into Speaker 1, Speaker 2 and so on. Under **Voices**, pick who each speaker is. Next time that person is on a call, PrompterBar puts their name on their lines by itself (you can always correct it). Names then show up in summaries and exports.

- Everything runs on your computer. Nothing is uploaded.
- The first time, it downloads the voice model and a small English speech model (about 53 MB in total) from alphacephei.com.
- A voice fingerprint is a short list of numbers, not a recording of the voice. It is saved on that person's People page on your computer.
- **Forget voice** on a person's page deletes their fingerprint. Recaps keep the names already given.
- You can turn automatic speaker names on or off in ⚙ → **Speaker names**.

## Send to Notion or Linear

Open a recap and press **↗** → **Send to Notion** or **Send to Linear**.

- **Notion**: a page with the title, date, people, summary, to-dos and the transcript (folded away), into a page or database you choose.
- **Linear**: one issue per action item, or one issue with a checklist, in the team you choose.

You use your own token or key. It is encrypted with your system keychain and kept on your computer. Add, test or remove it in ⚙.

**Notion token**
1. Go to [notion.so/profile/integrations](https://www.notion.so/profile/integrations) and press **New integration**. Name it "PrompterBar", pick your workspace, choose **Internal** and save.
2. Copy the **Internal Integration Secret** and paste it into PrompterBar.
3. In Notion, open the page or database where recaps should go → **•••** (top right) → **Connections** → add your integration. PrompterBar can only see pages you connect this way.

**Linear key**
1. Go to [linear.app/settings/account/security](https://linear.app/settings/account/security).
2. Under **Personal API keys**, press **New API key**, name it "PrompterBar" and copy it.
3. Paste it into PrompterBar. Issues you send are created as you.

## Reading line

A thin yellow line across the middle of the prompter, so your eyes always know where to read. Turn it on or off with **Ctrl+Alt+L**, the **⎯** button on the prompter, or ⚙ → **Show reading line**. PrompterBar remembers your choice.

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. Speech is recognised on your computer. The only network requests are: downloading a voice pack from [alphacephei.com](https://alphacephei.com/vosk/models) the first time you turn on Voice mode, checking [GitHub Releases](https://github.com/MidnightLabDev/prompterbar/releases) for updates, and, only while you have 📱 Phone remote turned on, a small page served on your own network for your phone (it needs the secret key in the QR code), downloading the Whisper speech engine from [GitHub](https://github.com/ggml-org/whisper.cpp/releases) and its models from [Hugging Face](https://huggingface.co/ggerganov/whisper.cpp) the first time you transcribe a call, and, only if you press a button (✨ AI, ✨ Summarize or ✨ Where we left off), sending that script, those notes, that transcript, or a person's recent call summaries (or transcripts), your notes about them and their open items to the AI service you chose with your own key (Anthropic, OpenAI, or any address you enter, such as a local Ollama). If you add a calendar link, PrompterBar downloads your calendar from that link (your own Google or Outlook address) every 15 minutes; the link is encrypted on your computer and a copy of the calendar is kept for when you're offline. The first time you press 🗣 Find speakers, it downloads the voice model and a small English speech model from [alphacephei.com](https://alphacephei.com/vosk/models). Notion and Linear are contacted only when you press Test, choose where to send, or Send, using your own token or key. Join links and the **Help improve this translation** link open in your own browser. Call detection only reads which apps on your computer are using the microphone and sends nothing. Call recordings, transcripts, voice fingerprints and your people pages stay on your computer and are never uploaded. Your keys, tokens and calendar links are encrypted with your system keychain and stored only on your computer.

## Uninstall

Windows: Settings → Apps → Installed apps → PrompterBar → Uninstall. Mac: drag PrompterBar from Applications to the Bin.

## Credits

Speech recognition by [Vosk](https://alphacephei.com/vosk/) (Apache 2.0). Arabic voice pack: Vosk MGB-2 model (Apache 2.0). Speaker names: Vosk speaker model (Apache 2.0), downloaded on first use. Native bindings via [koffi](https://koffi.dev) (MIT). Word import via [mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2). QR codes via [node-qrcode](https://github.com/soldair/node-qrcode) (MIT). Call transcription by [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT) with OpenAI Whisper models (MIT) and the Silero voice activity model (MIT), downloaded on first use.

## Changes

See [CHANGELOG.md](CHANGELOG.md).

## Licence

MIT. Free to use, change and share.
