# PrompterBar

A free, open-source teleprompter bar that sits right under your webcam, so you can read your script while looking at the camera. It stays hidden when you share your screen or record.

## Features (v0.1)

- Floats at the top of your screen, right under the webcam, above Zoom, Teams and Meet
- Hidden from screen share and screen recordings (Windows 10 version 2004 or later)
- Smooth auto-scroll with adjustable speed, text size and background
- Arabic and other right-to-left scripts work out of the box
- Mirror mode for glass teleprompter rigs
- Global shortcuts, so you never have to click it during a call
- Your script is saved automatically on your computer, with no account and no cloud

Coming next: the script follows your voice (offline, including Arabic), AI script writing with your own API key, and a Mac version.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+Alt+Space | Play / pause |
| Ctrl+Alt+↑ / ↓ | Faster / slower |
| Ctrl+Alt+R | Back to the start |
| Ctrl+Alt+E | Switch between edit and prompt |
| Ctrl+Alt+H | Hide / show the bar |

## Run it from source (Windows, Git Bash)

You need [Node.js 20 or newer](https://nodejs.org).

```bash
git clone https://github.com/MidnightLabDev/prompterbar.git
cd prompterbar
npm install
npm run dev
```

## Build the Windows installer

```bash
npm run dist
```

The installer and a portable `.exe` land in the `dist/` folder.

## Licence

MIT. Free to use, change and share.
