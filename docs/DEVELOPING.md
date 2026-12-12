# Developing EditAI

Independent web version of the EditAI iOS video editor. Live: https://editai.it.com · Source: https://github.com/tappj/EditAI-Webapp/tree/main

The original iOS app and older private marketing/waitlist site remain independent. Work on `codex/desktop-migration`. **Development stays local until the owner explicitly requests sharing or releasing it.** The owner's latest November 29 instruction restores local-first development after completing the currently authorized consolidated-AI release, superseding the short-lived immediate-production instruction. `main` is reserved for released source; preserve remote history and never force-push.

## Everyday development

Think of your laptop as a workshop and production as the shop customers visit.
Saving files changes your workshop. A Git commit saves a checkpoint locally.
Pushing your development branch backs up source to GitHub. Deploying the website
or publishing a desktop release changes what customers can use. These are separate
operations, and you can make frequent checkpoints without releasing anything.

On this checkout, dependencies are already installed. On a fresh clone, run
`npm ci` first (Node 22.13+, Node 24 recommended), then:

```sh
npm run dev:setup
npm run dev
```

Open **http://127.0.0.1:5173** for the local website. Saved source changes reload
there. The command binds to loopback and fails if that port is already occupied.
Local D1/R2 storage is simulated on your computer, separate from customer data;
do not enable remote bindings. Setup applies migrations only to the local
development database under `.wrangler/development`; the built-server QA profile
under `.wrangler/state` stays separate. Re-run `npm run dev:setup` after pulling
schema changes. Local IndexedDB belongs to this local browser
origin. Setup creates an ignored `.dev.vars` with a fresh local encryption key
only if none exists. It never reads, copies, or overwrites existing credentials.

Real local web sign-in also needs a developer-authorized, web-app-scoped
`PUBLIK_APP_TOKEN` configured privately in `.dev.vars`. It is deliberately not
copied from production, and desktop's public bootstrap belongs to the desktop
app. Without that web configuration, public pages work but real web sign-in
reports unavailable. Do not bypass it. The development-only Sites sign-in
emulation is separate from Publik and does not authenticate an EditAI user.

For the desktop version:

```sh
npm run desktop:dev
```

This builds the shared editor and opens **EditAI Dev**, without replacing
`/Applications/EditAI.app`. Re-run after changes; desktop currently rebuilds
rather than hot reloading. All unpackaged source launches, including
`npm run desktop:start`, use `EditAI Desktop Development` under the OS application
data folder. On Mac this is `~/Library/Application Support/EditAI Desktop Development`.
Projects, local backups, browser storage, and OS-encrypted Publik credentials
are separate from the installed release. Sign in through the genuine Publik
gate independently; no production account data is copied. The existing public
desktop bootstrap resource supports source installations. Update installation
is available only in a packaged release. Development telemetry is disabled.

**Local does not mean every external service is a sandbox.** Signed-in AI actions
still call Publik or your configured provider and can use real credits. The
checked-in AI engine runs in the local web backend or Electron main; recoverable
jobs are stored with that environment's local project data. Desktop support submissions use the live support
endpoint. Use test projects and deliberate requests; do not delete a real account
as a test. Local web dev requests send DNT to suppress engagement telemetry.
Browser tests use their documented fixtures instead of paid provider calls.

### PostHog analytics

For local testing, the pilot accepts a US Cloud project token in
`EDITAI_POSTHOG_PILOT_TOKEN`. Start the web dev server with that variable in the
ignored `.dev.vars` file, or start the built Worker locally with Wrangler's
`--env-file .dev.vars.posthog-pilot`. For desktop, put only the pilot token in
that separate ignored file and run:

```sh
node --env-file=.dev.vars.posthog-pilot --run desktop:dev
```

Configure `EDITAI_POSTHOG_TOKEN` as a Sites runtime variable for
`https://editai.it.com` and pass the public project token to the signed desktop
build under the same variable name. It is safe for the public desktop artifact
to carry the capture token. Use Sites to remove the runtime variable and
redeploy if web capture needs to be disabled.

Events include the platform and an environment of either `test` or
`production`. The integration records onboarding step IDs, studio entry,
profile completion, media imports, caption generation, and export outcomes.
The sender honors Do Not Track and Global Privacy Control. Signed-in capture
also respects the application's existing usage opt-out. Production uses a
random in-memory ID for the browser page or desktop visit. It never joins that
ID to an account or across visits, so production supports visit-level
conversion and activity metrics. The local pilot can exercise identity
linking with test data. Both modes exclude questionnaire answers and project
content from the event payload.

The test dashboard filters every chart to `environment: test`. It tracks
onboarding through studio entry, first successful export within 24 hours of
studio entry, and weekly repeat exporting. Use production-specific filters
for customer visits. Weekly person retention is available only in the pilot.
[EditAI Analytics Pilot](https://us.posthog.com/project/811246/dashboard/2494786)

Save a checkpoint whenever it helps; it need not be a large update:

```sh
git status
git add <the-files-you-changed>
git commit -m "Describe the change"
```

These commands do not upload or release anything. When the owner requests an
off-device source backup, `git push origin codex/desktop-migration` shares the
development branch and runs QA without deploying the site or publishing a
desktop release. Other people with repository access can see pushed source.

Setup installs a checkout-local pre-push guard that rejects pushes to `main`,
`master`, and release tags, including deletions and multi-ref pushes. It also
preserves the existing `.git/hooks/pre-push` privacy/history check. Its hook path
is configured for this worktree only, so older worktrees retain their original
privacy guard even when they do not contain `.githooks`. Normal pushes
default to the current branch. Git hooks are an accident-prevention measure;
they do not replace GitHub branch protection and do not prevent direct Sites
publishing or GitHub UI actions. Run setup again after cloning. Do not bypass
the hook during development.

## Deliberate releases

Use small development commits and batch them into a release when ready. A bug
fix can justify an immediate small release; there is no required update size.
Only begin this sequence when the owner explicitly asks to release:

1. Review the accumulated changes against current `origin/main`; fetch first,
   preserve history, and open a pull request from `codex/desktop-migration` to
   `main`. Run `npm run typecheck`, `npm test`, `npm run build`,
   `npm run test:desktop`, and `npm run desktop:build`, plus relevant browser
   acceptance using a freshly started production build. PR QA never publishes.
2. For an owner-authorized local push to `main` or a release tag, prefix that one
   command with `EDITAI_ALLOW_RELEASE_PUSH=1`. The existing privacy guard still
   runs. This technical switch is not release authorization and does not deploy.
   A reviewed GitHub PR merge is another way to update `main`.
3. Publish the exact tested web commit through the existing Sites workflow,
   retaining the Site identity, access, secrets, D1 and R2. A GitHub source push
   alone does not publish this Site. Verify the resulting deployed version.
4. For desktop, bump version references together and use the existing signed,
   notarized release and installed-app acceptance process before publishing
   GitHub release assets/updater metadata. Do not publish internal QA artifacts.
   A working Apple notarization profile is required; never claim web/desktop
   release parity while a binary is deferred. The November 27 release resolved
   the prior profile deferral and verified the installed Mac app.
5. Record actual evidence and limits in `docs/VERIFICATION.md` and
   `docs/desktop/VERIFICATION.md`. Keep backend APIs compatible with installed
   older desktop clients. Use backward-compatible database migrations so
   rollback remains possible; reverting code does not undo database changes.

After web deployment, visitors get the new version on a new load or refresh;
an already open editor can keep its loaded version until reloaded. No download
or Git pull is required. For this desktop app, users currently choose **File →
Check for updates…**, approve **Download update**, then **Restart and install**.
They can also download a verified installer. Updates are not forced and users
do not run Git commands. The installed-to-next-version updater exercise remains
an outstanding release acceptance check; configuration alone does not prove it.

Production backend changes can affect existing desktop clients immediately even
before they install a new app, which is why API compatibility matters.
A hosted staging environment can be added later for testers, with its own Site,
database, media bucket, and secrets. This setup uses local development and does
not create a second hosted service or change production.

## Architecture and verification

React/TypeScript + Vinext, Cloudflare Worker through Sites, D1 project metadata, optional private R2 source backup, browser IndexedDB and FFmpeg. Preview and MP4 export share the same nondestructive compositor. Publik supplies linked-user AI chat, editorial selection, analysis and Chirp word timestamps; a user can alternatively connect an OpenAI key.

Node 22.13+: `npm ci`, `npm run dev`, `npm run typecheck`, `npm test`, `npm run build`. Production builds use `node <sites-plugin>/scripts/build-site.mjs`; publication uses its source workflow and `.openai/hosting.json`. Sites applies the versioned D1 migrations. No separate render worker or paid subscription was provisioned.

Runtime secrets: `PUBLIK_APP_TOKEN` and a base64 32-byte `SESSION_ENCRYPTION_KEY`, configured through hosting secret management. Never read existing environment files to recover credentials, place keys in browser variables, log them, or commit private browser test state. Do not rotate the encryption key without a credential migration. Visitor install/API keys are encrypted at rest; session cookies are HTTP-only.

Read [feature parity](WEB-PARITY.md), [actual verification and limits](VERIFICATION.md), [domain/cost research](DOMAINS-AND-COSTS.md), and [progress](../plan.md). In particular, accounts whose Publik wallet lacks a public identity use browser-scoped persistence; source backups are optional; browser exports are re-encoded SDR; catalog review and physical camera/Safari checks remain outstanding.

Desktop: shared local Electron editor, native FFmpeg and OS-encrypted Publik credentials. The [signed and notarized macOS arm64 installer](https://github.com/tappj/EditAI-Webapp/releases/download/v0.2.66/EditAI-0.2.66-mac-arm64.dmg) has a rounded macOS app icon and passed installed-app acceptance; macOS 15 or newer is required. See [desktop architecture, benchmarks, release process and remaining limits](desktop/README.md). Windows is still internal QA and has no public installer. [Migration verification and remaining boundaries](desktop/VERIFICATION.md) record the 24 deployed browser checks, real AI workflow, native tests and platform build results.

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
browser/renderer assets fail. The owner will manage GitHub repository visibility;
local consolidation neither changes access nor uploads the source.

The consolidated implementation is being released as the currently authorized
batch. Future changes require a new explicit release request. Older desktop
clients can still use the authenticated `/api/desktop-ai/execute` compatibility
endpoint on the main web backend, which executes this same local engine. The old
private AI endpoint has been retired to a 410 response with no model calls; its
owner-only archive/database is retained. The main website no longer has the old
service origin/access-token settings. Historical jobs were retained there, not
copied into the main database. New jobs use the main environment's database
without a remote fallback.
