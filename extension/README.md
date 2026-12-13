# Aerra Translator for Chrome

Manifest V3 extension that calls the translator's public API (`/api/v1`, see `/docs`) with the
user's own OpenRouter key.

- Select text on a page: a dot appears; hover or click it for a panel with the translation, IPA
  when one side is English (the [ ] button hides it, remembered), read-aloud with pause and resume,
  copy, and the dictionary for one word.
- Context menu "Translate with Aerra" and `Alt+Shift+T` open the same panel.
- `Alt+Shift+R` translates the focused field's text (or its selection) and replaces it, through the
  editor's own `insertText` so `Ctrl+Z` undoes it.
- The toolbar popup translates any typed text.
- Options: key, target language, style, IPA on/off, model (server default Terra, Sol, Luna, or any OpenRouter
  model id under "Other"), server.

## Style and formality

In **Options → Style**, choose **Normal** for a close translation, **Chat** for a conversational message or **Raw** for casual texting. Use Terra or Sol for Raw. Luna supports Normal and Chat.

In **Options → Form of address**, choose **Auto** to keep the original form, **Formal** for *Sie* or **Informal** for *du* in German. This works with Normal and Chat. Raw always uses Informal and restores your previous choice when you switch back.

## Personal glossary

Open **Settings → Glossary** on the site or **Options → Glossary** in Chrome. Choose the output language, add one pair per line and click **Save**. For German, try the following entries.

~~~text
workspace = Arbeitsbereich
Aerra = Aerra
~~~

Edit a line to change a translation or remove it to delete the entry. Each language can have up to 100 pairs, with 100 characters per side. The site and extension save separate lists in this browser. Matching ignores case. Only matching pairs for the selected language go to the server and model. The model may adapt the wording.

## Files

- `manifest.json`: permissions `storage`, `contextMenus`, `activeTab`, `scripting`, `offscreen`;
  host permission for `https://translate.aerra.io`; another server is asked for in the options.
- `background.js`: the only place that calls the API (the key never enters a page), context menu,
  shortcuts, speech through `offscreen.html` (page CSPs often block extension audio).
- `content.js`: the dot, the panel (closed shadow DOM, `panel.css`) and field replace.
- `lib/`: `api.js` (API client), `replace.js` (field snapshot and replace), `place.js` (dot and
  panel position), `settings.js` (`chrome.storage.local`). Tests: `lib/*.test.ts` (run by the
  translator's `npx vitest run`).
- `options.html`, `popup.html`, `page.css`: settings and the toolbar popup.
- `dev-panel.html`: a local page with a stubbed `chrome` API to look at the panel; not referenced
  by the manifest.
- Icons: `node scripts/make_icons.mjs` from the translator folder.

## Install

Open the [Chrome Web Store listing](https://chromewebstore.google.com/detail/dgiieelbalhcfbifkckjklghfdcianla) and choose **Add to Chrome**. If the listing isn't available yet, [download the extension ZIP](https://github.com/BapeJKM/aerra-translator/releases/download/extension-v1.1.0/aerra-translator-1.1.0.zip) and extract it.

For a manual install, open `chrome://extensions`, enable **Developer mode** and click **Load unpacked**. Select the extracted folder or this directory if you cloned the repository.

Open **Options**, enter your OpenRouter key, choose a target language and click **Save**.

## Package for Chrome

From the [repository root](https://github.com/BapeJKM/aerra-translator), run `node scripts/pack_extension.mjs` with Windows tar or bsdtar installed. The ZIP in `store/` contains the runtime files with the manifest at the root. Extract it before using **Load unpacked**.
