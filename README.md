# EditAI

Upload your clips, edit with Eva, and export your video in your browser or on Mac.

![EditAI Studio Home — Upload clips, Record, Batch, Analyze and Transcribe](https://raw.githubusercontent.com/tappj/EditAI-Webapp/codex/desktop-migration/docs/images/editai-home.png)

[Open the app](https://editai.it.com/sign-in) · [Download for Mac (macOS 15+, Apple Silicon)](https://github.com/tappj/EditAI-Webapp/releases/download/v0.2.64/EditAI-0.2.64-mac-arm64.dmg)

- **Edit with Eva** — describe your edits or add a style reference.
- **Auto captions** — turn speech into captions and adjust the style.
- **Make it yours** — trim clips, add text, audio and overlays, and adjust your video.
- **Record or upload** — read your script while recording, or batch up to 10 uploads.
- **Export** — save your finished video as an MP4.

![Edit with Eva — video preview, clip controls, overlays and Auto captions on the timeline](https://raw.githubusercontent.com/tappj/EditAI-Webapp/codex/desktop-migration/docs/images/editai-editor.png)

## Before you start

Sign in with publik. For AI features, connect your publik account or use your own OpenAI API key in Settings.

The Mac app is signed and notarized. Editing and export stay on your device. AI prompts and editing logic live in this repository: web runs them in its backend and Mac runs them in its main process, calling Publik or your configured provider directly. iOS coming soon.

[Development notes](docs/DEVELOPING.md) · [Report a bug](https://github.com/tappj/EditAI-Webapp/issues)

## License

EditAI-authored code is available under the [MIT License](LICENSE). Bundled
FFmpeg and other third-party components retain their own licenses, including
the GPL. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the applicable
notices, full license texts and source/build links.
