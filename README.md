<h1 align="center"><img src="docs/banner.svg" width="100%" alt="Aerra Translator | Web app, Chrome extension and API"></h1>

<p align="center">
  <a href="https://translate.aerra.io/"><b>Open translator</b></a> &nbsp;·&nbsp;
  <a href="https://chromewebstore.google.com/detail/dgiieelbalhcfbifkckjklghfdcianla"><b>Chrome Web Store</b></a> &nbsp;·&nbsp;
  <a href="#chrome-extension">Install from ZIP</a> &nbsp;·&nbsp;
  <a href="https://translate.aerra.io/docs">API docs</a> &nbsp;·&nbsp;
  <a href="#run-locally">Run locally</a> &nbsp;·&nbsp;
  <a href="https://translate.aerra.io/privacy">Privacy</a> &nbsp;·&nbsp;
  <a href="#license">License</a>
</p>

Select a sentence to read it in your language. When you're ready to reply, type in your own language and press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>R</kbd> to translate the draft in place with the Chrome extension.

**Bring your own [OpenRouter key](https://openrouter.ai/settings/keys).** OpenRouter bills your account for model requests. To try the [web app](https://translate.aerra.io/), click **Add key**, choose a language and start typing.

[![A Russian sentence translated into English beside the selected text, with pronunciation and audio controls](store/screenshot-1-panel.png)](store/screenshot-1-panel.png)

## Chrome extension

| Installation | Steps |
| :--- | :--- |
| [**Chrome Web Store**](https://chromewebstore.google.com/detail/dgiieelbalhcfbifkckjklghfdcianla) | Choose **Add to Chrome** and confirm. If the listing isn't available yet, use the ZIP below. |
| [**Download ZIP · 1.0.0**](https://github.com/BapeJKM/aerra-translator/releases/download/extension-v1.0.0/aerra-translator-1.0.0.zip) | Extract the ZIP to a folder you'll keep. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`. |

Open **Options**, paste your OpenRouter key, choose a target language and click **Save**. If you cloned this repository, you can load the [extension/](extension/) folder directly.

### Keyboard shortcuts and controls

| While reading or writing | What to do |
| :--- | :--- |
| Translate a selection | Hover over the blue dot or press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>T</kbd>. |
| Look up a word | Select just that word to see its dictionary entry. Toggle **[ ]** for English pronunciation. |
| Translate part of a draft | Select the part you want to change and press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>R</kbd>. With no selection, this replaces the whole field. |
| Undo a replacement | Press <kbd>Ctrl</kbd> + <kbd>Z</kbd> in editors that support undo. |

| [Word lookup](store/screenshot-2-dictionary.png) | [Extension options](store/screenshot-3-options.png) |
| :---: | :---: |
| ![Dictionary panel](store/screenshot-2-dictionary.png) | ![Language, style and model settings](store/screenshot-3-options.png) |

Chrome restricts extensions on internal pages. In embedded editors, try the toolbar popup if the shortcut doesn't work.

## Web app

Speak into the microphone to dictate a message, or switch to **Conversation** when two people are taking turns. Select part of a translation and click the speaker to hear just that passage.

In **Settings**, adjust how long the app waits before translating as you type. Live translation can make several billed requests while you draft a sentence. Advanced mode lets you choose separate models for translation, dictation and speech.

## API

Check the [available languages and models](https://translate.aerra.io/api/v1/config) without a key. To translate, set `OPENROUTER_API_KEY` in your shell and run this in Bash.

```bash
curl https://translate.aerra.io/api/v1/translate \
  -H "Authorization: Bearer $OPENROUTER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"text":"Are we still on for lunch?","target":"German","style":"chat"}'
```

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
