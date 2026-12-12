# Changelog

## 0.12.0 "Every language" (2026-12-12)
- The app now comes in 9 languages: English, Arabic, Spanish, French, Turkish, Urdu, Hindi, Portuguese (Brazil) and Chinese (Simplified). ⚙ → App language; Automatic follows your system language. Arabic and Urdu show right to left.
- Arabic is finished: Notion, Linear and calendar help, recaps, people pages, imports and progress messages are all translated now.
- AI scripts in any language: Write, Translate and Rewrite offer all 23 voice-follow languages, plus Other… where you type any language.
- Translate from any language into any other. The script's language is found automatically, and the language list is shown as one big grid.
- Regional versions: Arabic (Modern Standard, Gulf, Levantine, Egyptian, Iraqi, Maghrebi), Spanish (Spain, Latin America), Portuguese (Brazil, Portugal), French (France, Canada), Chinese (Simplified, Traditional), English (American, British, Indian).
- PrompterBar remembers the language you last picked. A script in Arabic goes into English by default.
- Recaps: pick the spoken language from every language Whisper transcribes (about 100), and a separate "Summaries in" language for recaps, briefs and talking points.
- Voice mode: when your script is in a language without a voice pack (for example Urdu or Hebrew), it says so and scrolls in Talk mode instead of doing nothing. Gujarati, Telugu and Vietnamese scripts are now picked up by Auto.
- Dates and times follow the app language.
- "Help improve this translation" link in ⚙, and a CONTRIBUTING guide for fixing or adding a language.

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
