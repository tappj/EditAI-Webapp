# EditAI Studio

This is the independent web editor. Do not modify the sibling iOS project or the older private marketing website. Work directly on `main`. Preserve remote history and never force-push.

The owner's November 29 immediate-production instruction supersedes the November 27 development-only rule. Until the owner explicitly asks to return to local-first development after users arrive, ordinary requested changes include committing/pushing `main` and publishing the verified live website and matching desktop release. Do not stop at a source push or ask for repeated release permission. Do not use the development branch/workspace as the default or leave a local dev server running. Keep optional local testing tools/profiles available for the future; isolated temporary verification is still required and should be stopped afterward. Read `docs/DEVELOPING.md` for the release checklist.

Web and desktop are one shared product: a request mentioning either platform applies to both unless explicitly limited. Test shared changes in both. Production updates include the verified web deployment and matching signed/notarized desktop release, including installed-app verification, subject to any explicit owner deferral. Keep signing/notarization and installed-app acceptance working. Never force-push, rewrite old ancestry, expose credentials, bypass authentication or claim release parity when a binary is deferred.

Read `plan.md` and `docs/VERIFICATION.md` before claiming completion. Tests using fixture authentication do not prove real Publik connectivity. Do not add production authentication bypasses or fake AI responses. Native editing contracts and editorial safety checks live under `lib/ios`; keep stable source word IDs and validate AI edits atomically.

## AI architecture

The owner's November 29 consolidation instruction supersedes the separate private
AI-service boundary. Keep AI prompts, examples, selection/review logic and tests
in this repository under `lib/ai` and `tests/ai`. Web executes the shared engine
in its existing backend; Electron executes it in main. Call Publik or the user's
chosen supported provider directly. Do not restore a separate AI service, gateway
origin/token configuration or a second source checkout. Keep credentials outside
source/renderer assets and preserve consent, account isolation, deletion fencing,
saved-job reuse and atomic source-word validation. The owner will manage GitHub
visibility; do not change repository access without a specific request.

## publik API
- Base URL: https://publikhq.com/api/v1 (OpenAI Chat Completions, Responses, Anthropic Messages).
- Chat models: publik-fast, publik-balanced, publik-smart only; never a vendor model name on Publik chat.
- Word-timed transcription: audio/uploads -> signed PUT -> audio/transcriptions with chirp-3, verbose_json and word timestamps -> poll; do not POST a new paid job to check progress.
- Sign in with publik: the request-scoped module gate runs before the first application screen; it also sends usage telemetry.
- Hosted keys stay server-side, encrypted in D1; session cookies are HTTP-only. No global shared visitor key.
- App token: hosted PUBLIK_APP_TOKEN secret for web; desktop/publik-app-token.txt is Publik's explicitly public, app-scoped bootstrap resource required for source installs. It is not a private per-user key. Never print its value. Never read .env files to find a credential.
- 402: show error.message and its one error.top_up_url.
- Show use as wallet used_percent, never money or per-call cost in product screens.
- Telemetry: official app_opened and active_session only; require signed-in genuine activity and honor opt-out. No synthetic users/engagement/credit consumption.
- Never print, log, or commit keys. No secrets in frontend assets, screenshots, or .openai/hosting.json.
- Docs: https://publikhq.com/llms.txt, https://publikhq.com/developers, https://publikhq.com/skills/api.md.

## Checks
`npm run typecheck`, `npm test`, `npm run build`. Browser tests require a running production build and fixture media generated with scripts/make-fixture.mjs plus FFmpeg. Hosted smoke tests set TEST_BASE_URL. See docs/VERIFICATION.md for fixture authentication boundaries. Use a freshly started built server after rebuilding; an older Worker process can retain stale asset manifests.
