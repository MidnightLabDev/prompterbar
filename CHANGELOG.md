# Changelog

## 0.11.2 (2026-12-12)
- Clicker keys (Page Up / Page Down) are now off by default, so they don't take over your slides. Turn them on in ⚙ Settings.
- Fixed: on Intel Macs, voice-follow and speaker names couldn't start (the Intel part of the speech bridge was missing from the Mac app).
- Fixed: call transcription on Macs older than macOS 13.3 could fail to start; the Mac speech engine is now built to run on macOS 11 and later.
- Intel Macs now start on the Small transcription model (the big one is very slow without an Apple chip).
- Fixed: on Linux the bar could show a black box instead of being see-through.
- Linux AppImage now updates itself, like the Windows installer.
- Phone remote: picks your real Wi-Fi or cable address and skips WSL, Docker, Hyper-V, VirtualBox and VPN adapters, so the QR code works on more PCs. A busy network port no longer risks crashing the app.
- Shortcuts another app already uses (for example Cmd+Option+Space on a Mac) are now listed in ⚙ Settings instead of silently doing nothing. On a Mac the app shows Cmd+Option in place of Ctrl+Alt.
- More of the app translated into Arabic; call detection now says plainly that it isn't on Linux yet.
- Release builds use the newer GitHub Actions versions.

## 0.11.1 (2026-12-12)
- Fixed: the phone remote's QR code didn't show (the app blocked the image).
- Website: new features, Linux download.

## 0.11.0 (2026-12-11)
- Voice-follow in 23 languages, offline. Auto picks the language from your script.
- Studio mode: fill a second screen or teleprompter glass; upside-down option; text size while reading.
- Phone remote by QR code on your Wi-Fi, with notes to the screen.
- Clickers and foot pedals (Page Up / Page Down).
- App menus in Arabic (⚙ → App language).
- Linux AppImage and .deb.

## 0.10.1 (2026-12-11)
- AI model picker lists every model.

## 0.10.0 (2026-12-11)
- Next meeting from your calendar, import recordings, call detection, speaker names, Send to Notion or Linear, reading line.
