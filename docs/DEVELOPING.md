# Developing and releasing EditAI

Independent web/desktop editor. Live: https://editai.it.com · Source: https://github.com/tappj/EditAI-Webapp/tree/main

## Current owner instruction: immediate production

The owner's November 29 instruction supersedes the November 27 local-only rule.
Until the owner explicitly returns to local-first development after users arrive,
work directly on `main`, commit/push completed changes and publish the verified
website plus matching signed/notarized desktop update. Routine changes already
have release authorization; do not ask for it again or stop at a GitHub push.
Preserve history and never force-push. The iOS and older marketing projects remain
independent and must not be modified.

The persistent local development server is off. Do not start it by default or
use a separate development checkout. Keep the optional tooling and isolated
profiles available for the future. Temporary test servers and fixture data are
allowed for verification and should be stopped when checks finish.

## Normal change and release sequence

1. Fetch `origin`, work on `main` and review the diff. Run `npm run typecheck`,
   `npm test`, `npm run test:desktop`, `npm run build`, `npm run desktop:build`
   and `npm run check:public`, plus relevant browser checks against a fresh build.
   Keep provider/account fixture boundaries explicit. Do not add product bypasses.
2. Commit the tested change and push `main`. A PR is optional, not the default.
   Main pushes are permitted by the checkout hook; the original privacy/history
   check still runs. Branch deletion, master and tags require deliberate
   `EDITAI_ALLOW_RELEASE_PUSH=1` opt-in. Never bypass the privacy/history guard.
3. Publish the exact tested website source through the existing Sites workflow,
   retaining its identity, audience, secrets, D1 and R2. A GitHub push alone does
   not deploy the live website. Verify the actual deployment and hosted flows.
4. Bump desktop version references together. Build/sign/notarize the Mac app,
   assemble the branded DMG from its verified signed ZIP, verify installer and
   updater artifacts, install and exercise the actual app, then publish through
   the guarded release publisher. Activate only that verified version's download
   metadata on the website. Windows remains internal QA until separately verified.
5. Record evidence and limitations in `docs/VERIFICATION.md` and
   `docs/desktop/VERIFICATION.md`. Complete both web and desktop unless the owner
   explicitly limits or defers a platform. Keep backend APIs compatible with older
   installed clients and use backward-compatible migrations. Stop owned temporary
   servers; do not leave the local dev server running.

A website refresh loads the new deployment. Desktop users choose **File → Check
for updates…**, approve the download, then restart/install; releases are not
forced. Installed-to-next-version updater acceptance remains a separate gate
from installer verification. Keep runtime secrets in hosting/Keychain, never Git,
frontend assets, screenshots or `.openai/hosting.json`.

## Optional local testing (only when requested)

The workspace remains usable when the owner asks to resume local testing:

```sh
npm ci
npm run dev:setup
npm run dev
```

The local site runs at http://127.0.0.1:5173 and reloads source changes. It uses
local D1/R2 under `.wrangler/development`, separate from customer storage and
`.wrangler/state` QA data. Setup only creates an ignored `.dev.vars` with a fresh
local encryption key if none exists; it never reads/copies existing credentials.
Real web sign-in requires a privately configured web-app-scoped PUBLIK_APP_TOKEN.
Do not bypass the genuine Publik gate. The Sites preview sign-in is separate.

`npm run desktop:dev` builds and opens **EditAI Dev**, with the isolated
`EditAI Desktop Development` application-data profile. It does not replace the
installed release or copy its projects/credentials. Genuine AI calls still use
the selected provider and real usage; local testing is not an inference sandbox.
Automated QA disables engagement telemetry and uses documented provider fixtures.

## Architecture and verification

React/TypeScript + Vinext, Cloudflare Worker through Sites, D1 project metadata, optional private R2 source backup, browser IndexedDB and FFmpeg. Preview and MP4 export share the same nondestructive compositor. Publik supplies linked-user AI chat, editorial selection, analysis and Chirp word timestamps; a user can alternatively connect an OpenAI key.

Node 22.13+: `npm ci`, `npm run dev`, `npm run typecheck`, `npm test`, `npm run build`. Production builds use `node <sites-plugin>/scripts/build-site.mjs`; publication uses its source workflow and `.openai/hosting.json`. Sites applies the versioned D1 migrations. No separate render worker or paid subscription was provisioned.

Runtime secrets: `PUBLIK_APP_TOKEN` and a base64 32-byte `SESSION_ENCRYPTION_KEY`, configured through hosting secret management. Never read existing environment files to recover credentials, place keys in browser variables, log them, or commit private browser test state. Do not rotate the encryption key without a credential migration. Visitor install/API keys are encrypted at rest; session cookies are HTTP-only.

Read [feature parity](WEB-PARITY.md), [actual verification and limits](VERIFICATION.md), [domain/cost research](DOMAINS-AND-COSTS.md), and [progress](../plan.md). In particular, accounts whose Publik wallet lacks a public identity use browser-scoped persistence; source backups are optional; browser exports are re-encoded SDR; catalog review and physical camera/Safari checks remain outstanding.

Desktop: shared local Electron editor, native FFmpeg and OS-encrypted Publik credentials. The [signed and notarized macOS arm64 installer](https://github.com/tappj/EditAI-Webapp/releases/download/v0.2.65/EditAI-0.2.65-mac-arm64.dmg) has a rounded macOS app icon and passed installed-app acceptance; macOS 15 or newer is required. See [desktop architecture, benchmarks, release process and remaining limits](desktop/README.md). Windows is still internal QA and has no public installer. [Migration verification and remaining boundaries](desktop/VERIFICATION.md) record the 24 deployed browser checks, real AI workflow, native tests and platform build results.

## License

EditAI-authored code is available under the [MIT License](../LICENSE). Bundled
FFmpeg and other third-party components retain their own licenses, including
the GPL. See [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) for the applicable
notices, full license texts and source/build links.

## Shared AI implementation

See [project locations and dependencies](PROJECT-DEPENDENCIES.md) for the folder
audit, preserved historical worktrees and external tools/services.

The editor and AI implementation now live in this one repository. The owner's
November 29 instruction replaces the separate private-service structure. Prompts,
examples, selection/review logic and provider orchestration are in `lib/ai`.
The web app imports that engine into its existing backend, and desktop imports
it into Electron main. Both call Publik or the configured personal-key provider
directly. Neither needs a second EditAI server, source checkout or AI-service
deployment. There are no AI-service origin/token settings to configure.

Use the same development commands above. Web backend changes reload through
`npm run dev`; desktop changes take effect after `npm run desktop:dev` rebuilds
and opens the isolated development app. This is real AI code; genuine sign-in,
consent and provider usage remain required. Test changed decisions with a new AI
run: completed saved jobs intentionally reuse their accepted result. No fake AI
responses or authentication bypasses are added to the product.

`lib/ai/engine.ts` handles model calls and the latest managed sampling settings.
`selection.mjs`, `editorial.mjs` and `final-review.mjs` handle selection and review;
`chat.mjs` handles Eva's instructions and output contract. The stable source-word
contracts under `lib/ios` still validate edits atomically. `npm run test:ai` runs
the model/editorial regressions; `npm run test:desktop` also exercises real Worker
and SQLite runtimes with isolated provider fixtures. Those fixtures do not prove
live provider connectivity.

The additive `0004_ai_execution.sql` migration stores checkpoints and account
request generations in the main app database. It adopts an existing checkpoint
table without dropping data. Account deletion fences pending writes and prevents
old requests from recreating data. Real user keys stay encrypted in the existing
server/native stores; none belongs in Git or browser/renderer assets.

Run `npm run check:public` after building web and desktop. That legacy command
name now checks the artifact boundary: AI code is allowed in source and Electron
main, while environment files, production source maps and AI instructions in
browser/renderer assets fail. The owner will manage GitHub repository visibility; do not change access without
a specific request.

The current production-first instruction authorizes the consolidation cutover.
Keep the old private service available until the verified cutover is complete. Older desktop
clients can still use the authenticated `/api/desktop-ai/execute` compatibility
endpoint on the main web backend, which executes this same local engine. Retiring
the extra service and its runtime secrets is a separate hosting operation after
cutover. Existing jobs in the old private service database are not copied by this
source migration; drain or export those jobs before retiring it. New jobs use
the main environment's database without a remote fallback.
