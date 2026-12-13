<h1 align="center"><img src="docs/banner.svg" width="100%" alt="Aerra Translator | Web app, Chrome extension and API"></h1>

<p align="center">
  <a href="https://translate.aerra.io/"><b>Open translator</b></a> &nbsp;·&nbsp;
  <a href="https://chromewebstore.google.com/detail/dgiieelbalhcfbifkckjklghfdcianla"><b>Chrome Web Store</b></a> &nbsp;·&nbsp;
  <a href="#chrome-extension">Install from ZIP</a> &nbsp;·&nbsp;
  <a href="https://translate.aerra.io/docs">API docs</a> &nbsp;·&nbsp;
  <a href="#personal-glossary">Glossary</a> &nbsp;·&nbsp;
  <a href="#style-and-formality">Style &amp; formality</a> &nbsp;·&nbsp;
  <a href="#run-locally">Run locally</a> &nbsp;·&nbsp;
  <a href="https://translate.aerra.io/privacy">Privacy</a> &nbsp;·&nbsp;
  <a href="#license">License</a>
</p>

Select a sentence to read it in your language. When you're ready to reply, type in your own language and press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>R</kbd> to translate the draft in place with the Chrome extension.

**Bring your own [OpenRouter key](https://openrouter.ai/settings/keys).** OpenRouter bills your account for model requests. To try the [web app](https://translate.aerra.io/), click **Add key**, choose a language and start typing.

[![A Russian sentence translated into English beside the selected text, with pronunciation and audio controls](store/screenshot-1-panel.png)](store/screenshot-1-panel.png)

## Style and formality

In the [web app](https://translate.aerra.io/), open **Translation style** below the input. Pick how the message should sound, then choose how to address the reader.

| Style | How it reads | Form of address |
| :--- | :--- | :--- |
| **Normal** | Stays close to the original wording and tone. | Auto, Informal or Formal |
| **Chat** | Sounds like a message you'd send in a chat. | Auto, Informal or Formal |
| **Raw** | Sounds like a quick text to a friend. | Always informal |

**Auto** keeps the original form of address. When the source leaves it open, choose one explicitly. For example, “Can you call me tomorrow?” could come out two ways in German.

| Informal · *du* | Formal · *Sie* |
| :--- | :--- |
| Kannst du mich morgen anrufen? | Können Sie mich morgen anrufen? |

The same choice applies to *tu* and *vous* in French or *ты* and *вы* in Russian. Switching back from Raw restores your previous choice. Among the built-in models, **Terra** and **Sol** support Raw. **Luna** supports Normal and Chat.

In extension version 1.1.0 or later, open **Options → Form of address** to choose Auto, Formal or Informal. The same choice applies to selections, the popup and drafts you replace in place.

## Personal glossary

Open **Glossary** in the [web app](https://translate.aerra.io/#glossary) or the Chrome toolbar popup. On a phone, tap the book icon. Select text in the input first to fill in the source term.

1. Choose **From** and **To**. Try **English (US) → Russian**.
2. Enter **gift** and **подарок**, then click **Add**. Switch to **German → Russian** and add **Gift** and **яд**. Each pair has its own entries. The swap button opens the reverse direction without creating a reverse entry.
3. Search either column to find a term. Click the pencil to edit it. Change From or To during editing to move the entry, then click **Save**.

**Auto-detect** is a translator setting. The model uses the sentence to identify the language and choose among matching entries in the same request. For example, “This gift is for you” and “Dieses Gift ist gefährlich” use different entries. For a single ambiguous word, choose the source manually. In Chrome, set it in the popup or Options. This also applies to selected text and drafts.

**Any language** is a glossary fallback. Entries from older versions appear here. A specific direction takes priority. For a manual translation, the client filters out other source languages. Auto-detect sends matching candidates for the selected target with source labels, so the model can choose the right one.

**No account required.** With Aerra Translator for Chrome 1.3.0 or later, the two lists merge automatically when you open translate.aerra.io in the same regular Chrome profile. If the site is closed, changes appear next time you open it. This does not sync across devices or profiles. Without the extension, terms stay in the current browser.

Identical entries merge. If older lists disagree, both translations appear so you can remove the unwanted one. For simultaneous edits to the same entry, the latest edit wins and deletion takes precedence. You can add up to 100 entries per direction, with 100 characters on each side. Matching ignores case. Only matching pairs go with translation requests. The model may adjust the wording.

[![Shared glossary in the web app](store/screenshot-5-language-pairs.png)](store/screenshot-5-language-pairs.png)

## Chrome extension

| Installation | Steps |
| :--- | :--- |
| [**Chrome Web Store**](https://chromewebstore.google.com/detail/dgiieelbalhcfbifkckjklghfdcianla) | Choose **Add to Chrome** and confirm. If the listing isn't available yet, use the ZIP below. |
| [**Download ZIP · 1.3.0**](https://github.com/BapeJKM/aerra-translator/releases/download/extension-v1.3.0/aerra-translator-1.3.0.zip) | Extract the ZIP to a folder you'll keep. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`. |

Open **Options**, paste your OpenRouter key, choose a target language and click **Save**. If you cloned this repository, you can load the [extension/](extension/) folder directly.

### Keyboard shortcuts and controls

| While reading or writing | What to do |
| :--- | :--- |
| Translate a selection | Hover over the blue dot or press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>T</kbd>. |
| Look up a word | Select just that word to see its dictionary entry. Toggle **[ ]** for English pronunciation. |
| Translate part of a draft | Select the part you want to change and press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>R</kbd>. With no selection, this replaces the whole field. |
| Undo a replacement | Press <kbd>Ctrl</kbd> + <kbd>Z</kbd> in editors that support undo. |

| [Word lookup](store/screenshot-2-dictionary.png) | [Extension options](store/screenshot-4-language-options.png) |
| :---: | :---: |
| ![Dictionary panel](store/screenshot-2-dictionary.png) | ![Language, style and model settings](store/screenshot-4-language-options.png) |

Right-click selected text and choose **Translate with Aerra**, or open the toolbar popup to translate text you type or paste. In the panel, copy the result or play, pause and resume the audio.

In **Options**, choose a style and model, toggle English pronunciation or connect your own server. Choose **Other** to enter an OpenRouter model ID. **Check** verifies your key and model with a small translation request.

Chrome restricts extensions on internal pages. In embedded editors, try the toolbar popup if the shortcut doesn't work.

## Web app

### Translate and revise

- **Languages.** Let Aerra detect the source language or pick it yourself. Search the language lists, pin favorites to the top of both lists or swap languages for a reply. The [language list](https://translate.aerra.io/api/v1/config) includes US and UK English as well as Simplified and Traditional Chinese.
- **Long texts.** Paste up to 50,000 characters. Aerra translates long passages in sections and reuses cached sections when you edit the text without changing settings.
- **Live translation.** A finished sentence translates immediately. For a pause mid-sentence, set **Live delay** from 0.2 to 4 seconds. Luna offers Live by default. Enable **Live for every model** to use it with Terra or Sol. Each pause can trigger a billed request.
- **Manual translation.** Press <kbd>Ctrl</kbd> + <kbd>Enter</kbd> or <kbd>⌘</kbd> + <kbd>Enter</kbd> on Mac. You can also set Enter to translate and Shift+Enter to start a new line. Undo and redo let you revisit earlier drafts.
- **Dictionary and alternatives.** Look up a word or short phrase. Select part of a finished translation to see other ways to say it, then click a suggestion to replace that passage. You can also edit the result directly and copy it.

### Speak and listen

- **Dictation.** Speak into the microphone and watch the text appear as you talk.
- **Conversation.** Choose two languages and take turns speaking. Each person can choose the voice the other person hears. Adjust playback speed or turn automatic read-aloud off.
- **Pronunciation.** Toggle **[ ]** to see English phonetic transcription (IPA). Listen to the source, translation or a dictionary entry. Select a passage to hear just that part. You can pause and resume playback.

### Settings and history

- **Models.** Choose Terra, Sol or Luna. In **Advanced mode**, search OpenRouter separately for translation, speech recognition and text-to-speech models. Choose a voice when the speech model offers one. If a backup model takes over before translation starts, the app shows which model answered.
- **History.** Search and reopen translations saved in this browser. Keep them for a day, a week (default), a month or forever. You can clear history manually.
- **Appearance.** Switch between light and dark themes on desktop.

## API

Check the [available languages and models](https://translate.aerra.io/api/v1/config) without a key. To translate, set `OPENROUTER_API_KEY` in your shell and run this in Bash.

```bash
curl https://translate.aerra.io/api/v1/translate \
  -H "Authorization: Bearer $OPENROUTER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"text":"Can you call me tomorrow?","target":"German","style":"chat","formality":"formal"}'
```

### Translate with a glossary

Send the entries you need in each request. The API cannot read the glossary in your browser. Use names from /config. For Auto, include the source language as the third field. The model picks the matching entry from the sentence. Omit the third field for a fallback. With an explicit source, the server filters out other directions before calling the model. Send up to 100 matches per request.

~~~bash
curl https://translate.aerra.io/api/v1/translate \
  -H "Authorization: Bearer $OPENROUTER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Dieses Gift ist gefährlich.",
    "source": "auto",
    "target": "Russian",
    "glossary": [
      ["Gift", "сувенир", "English (US)"],
      ["Gift", "токсин", "German"]
    ]
  }'
~~~

Use `"formality":"informal"` for the familiar form or omit `formality` for Auto. The `raw` style ignores this field.

The [API reference](https://translate.aerra.io/docs) covers streaming, dictionary lookups, English pronunciation and audio.

## Run locally

With Node.js and npm installed, run these commands from the repository root.

```sh
npm ci
npm run typecheck
npm test
npm run dev
```

Open the local address printed by Wrangler and add your key in the browser. The Worker needs no shared key. To test the extension locally, set its server to that address too. Before deploying your own copy, change the domain in [wrangler.jsonc](wrangler.jsonc).

- [public/](public/) contains the browser app, fonts and voice samples.
- [src/](src/) contains the Cloudflare Worker, model routing and prompts.
- [extension/](extension/) contains the Chrome extension and its packaging instructions.

## Privacy

The web app keeps history in your browser. The extension saves its settings and key separately. Your chosen server receives your key and the content you ask it to process, then forwards the request to OpenRouter. Only use a server you trust. See the [privacy policy](https://translate.aerra.io/privacy).

## Support

[Report a problem](https://github.com/BapeJKM/aerra-translator/issues) with your browser version and a short example that reproduces it. Remove API keys and private messages from screenshots before posting.

## License

Aerra Translator source code is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). [Geist](public/fonts/Geist-LICENSE.txt) uses the SIL Open Font License. Third-party dependencies and hosted services retain their own terms.
