# Contributing to PrompterBar

Thank you for helping. You don't need to be a programmer to improve PrompterBar: fixing a translation is one of the most useful things you can do.

## Fix or improve a translation

All the app's text lives in one file per language, in [`src/renderer/src/locales/`](src/renderer/src/locales):

| File | Language |
| --- | --- |
| `en.json` | English (the original text) |
| `ar.json` | Arabic |
| `es.json` | Spanish |
| `fr.json` | French |
| `tr.json` | Turkish |
| `ur.json` | Urdu |
| `hi.json` | Hindi |
| `pt.json` | Portuguese (Brazil) |
| `zh.json` | Chinese (Simplified) |

Each line looks like this:

```json
"Save as new script": "Guardar como guion nuevo",
```

The left side is the English text exactly as it appears in the app. **Never change the left side.** Only change the right side, the translation.

The easiest way, all in your browser:

1. Open the file for your language on GitHub, for example [`es.json`](src/renderer/src/locales/es.json).
2. Press the pencil icon (Edit this file). GitHub makes your own copy for you.
3. Find the line you want to fix (Ctrl+F helps) and change the text on the right.
4. Press **Commit changes**, then **Propose changes**, then **Create pull request**. Say in a sentence what you fixed.

That's it. We check it and add it to the next version.

### A few rules that keep the app working

- Keep anything in curly brackets exactly as it is: `{name}`, `{n}`, `{pct}`, `{error}`. The app puts a name or a number there. You can move it within the sentence.
- Keep `<b>` and `</b>` around the same words. They make those words bold.
- Keep keyboard shortcuts like `Ctrl+Alt+L` and names like Notion, Linear, Zoom or PrompterBar as they are.
- Keep it short and plain. Buttons have little room; write what a friend would say, not a dictionary word.
- Don't leave a translation empty. If you're not sure, leave the current one.

## Add a new language

1. Copy `en.json` and name the copy with the two-letter code of your language, for example `de.json` for German or `id.json` for Indonesian.
2. Translate the right side of every line. Keep the left side in English.
3. Open a pull request with your new file. If you're comfortable with code, also add the language to `UI_LANGS` and the imports at the top of [`src/renderer/src/i18n.ts`](src/renderer/src/i18n.ts) (and to `RTL` there if it's written right to left). If not, just say so in the pull request and we'll do that part.

You can also open an [issue](https://github.com/MidnightLabDev/prompterbar/issues) and attach your translated file.

## Check your work (optional, for people who build the app)

```bash
npm install
npm test        # checks that every language has every text, with nothing empty and every {placeholder} kept
npm run dev     # run the app, then pick your language in ⚙ → App language
```

When you add new text to the app's code, wrap it in `t('…')` and run `node scripts/i18n-keys.mjs` to update `en.json`; `npm test` then lists what each language is missing.

## Other contributions

Bug reports, ideas and code are welcome too. Open an [issue](https://github.com/MidnightLabDev/prompterbar/issues) to talk about bigger changes first. PrompterBar is MIT licensed, and by contributing you agree your work is shared under the same licence.
