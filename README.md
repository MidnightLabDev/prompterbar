# PrompterBar

**[Download for Windows](https://github.com/MidnightLabDev/prompterbar/releases/latest/download/PrompterBar-Setup.exe)** · [Download for Mac](https://github.com/MidnightLabDev/prompterbar/releases/latest/download/PrompterBar-Mac.dmg) · [Website](https://midnightlabdev.github.io/prompterbar/)

A free, open-source teleprompter bar that sits right under your webcam, so you can read your script while looking at the camera. It stays hidden when you share your screen or record.

## Features (v0.6)

- Floats at the top of your screen, right under the webcam, above Zoom, Teams and Meet
- Hidden from screen share and screen recordings (Windows 10 version 2004 or later)
- Three ways to scroll:
  - **Manual**: smooth scrolling at the speed you set
  - **Talk**: scrolls while you speak and pauses when you stop. Works in any language
  - **Voice**: follows the exact words you say, in English and Arabic, even when one script mixes both. Speech runs offline on your computer. Voice packs download once: English 40 MB, Arabic 318 MB (Modern Standard Arabic)
- Pick your microphone, with a live level meter
- Saved scripts library: keep as many scripts as you like, and open or drop in .txt, .md and Word (.docx) files
- Jump points: start a line with `#` and jump between sections with Ctrl+Alt+← / →
- 3, 5 or 10 second countdown before scrolling starts
- Dark, light and high-contrast themes, adjustable text size and background
- Drag and resize the bar anywhere; it remembers where you left it (⌖ puts it back under the camera)
- Arabic and other right-to-left scripts work out of the box
- Mirror mode for glass teleprompter rigs
- Global shortcuts, so you never have to click it during a call
- Everything is saved on your computer, with no account and no cloud

- Updates itself on Windows: new versions download quietly and install when you quit

Coming next: AI script writing with your own API key.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+Alt+Space | Play / pause |
| Ctrl+Alt+↑ / ↓ | Faster / slower |
| Ctrl+Alt+← / → | Previous / next jump point |
| Ctrl+Alt+R | Back to the start |
| Ctrl+Alt+E | Switch between edit and prompt |
| Ctrl+Alt+V | Switch scroll mode (Manual, Talk, Voice) |
| Ctrl+Alt+H | Hide / show the bar |

## Run it from source (Windows, Git Bash)

You need [Node.js 20 or newer](https://nodejs.org).

```bash
git clone https://github.com/MidnightLabDev/prompterbar.git
cd prompterbar
npm install
npm run dev
```

## Make a release

Bump `version` in `package.json`, then push a tag (for example `git tag v0.6.1 && git push --tags`). GitHub Actions builds the Windows installer and the Mac app and publishes them to Releases. Installed copies update themselves.

## Build the Windows installer yourself

```bash
npm run dist
```

The installer and a portable `.exe` land in the `dist/` folder.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Committers and reviewers: [MidnightLabDev](https://github.com/MidnightLabDev)
- Approvers: [MidnightLabDev](https://github.com/MidnightLabDev)

Every release is built from this repository by GitHub Actions, and each signing request is approved by hand.

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. Speech is recognised on your computer. The only network requests are: downloading a voice pack from [alphacephei.com](https://alphacephei.com/vosk/models) the first time you turn on Voice mode, and checking [GitHub Releases](https://github.com/MidnightLabDev/prompterbar/releases) for updates.

## Uninstall

Windows: Settings → Apps → Installed apps → PrompterBar → Uninstall. Mac: drag PrompterBar from Applications to the Bin.

## Credits

Speech recognition by [Vosk](https://alphacephei.com/vosk/) (Apache 2.0). Arabic voice pack: Vosk MGB-2 model (Apache 2.0). Native bindings via [koffi](https://koffi.dev) (MIT). Word import via [mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2).

## Licence

MIT. Free to use, change and share.
