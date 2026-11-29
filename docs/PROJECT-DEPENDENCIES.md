# Project location and dependencies

The active project is `EditAI-Web`, published to `tappj/EditAI-Webapp`. All current
editor, Eva, support, AI and desktop implementation is in this repository.
The web backend and Electron main build graphs contain no source inputs outside
this folder. Installed npm packages are ordinary dependencies in `node_modules`;
that directory is local, not a link to another workspace.

## Code in this repository

| Feature | Source |
| --- | --- |
| AI prompts, examples, selection, review and provider calls | `lib/ai` |
| Authentication, storage, support delivery and web API | `lib/server` |
| Eva, editor and support interface | `app` and `public/mascot` |
| Desktop runtime, native media and startup schema loading | `desktop` |
| Shared database schema | `db` and `drizzle` |
| Model, API, UI and native regressions | `tests` and `desktop/tests` |

Desktop startup loads every checked-in SQL migration in order, including the AI
checkpoint and deletion-generation tables. It needs no separate AI-service
checkout or database process. The desktop application uses its local SQLite
store; web uses the database bound to its existing backend.

## Sibling folders

| Folder | Status | Required by current code/builds? |
| --- | --- | --- |
| `EditAI-Local/EditAI-AI-Service` | Removed to macOS Trash after consolidation | No |
| `EditAI-Local/Eva-Support` | Preserved historical support Git worktree | No; current Eva/support code is already here |
| `EditAI-Local/Deployment/.sites-checkout` | Preserved historical deployment checkout | No; a fresh deployment can be prepared from this repo |
| `EditAI-Local/EditAI-Web` | Preserved shortcut to this folder | No separate copy or implementation |
| `Website resources` and `Tests` | Preserved design references and local input material | Not application dependencies |
| Original iOS and older marketing projects | Independent projects, untouched | No |

Historical worktrees and deployment archives retain their own Git metadata.
Do not merge their old ancestry into the current clean branch. The active local
quality-evaluation harness under ignored `outputs` now builds from this repo too.
Historical logs may still mention retired paths.

## External tools, services and data

These remain necessary where used, but are not separate EditAI source projects:

- Node/npm and downloaded packages; FFmpeg/FFprobe and the bundled speech/OCR
  assets prepared by this repo's scripts. Xcode/macOS tools and Keychain signing
  identities are needed for signed Mac releases. GitHub CLI and Sites tooling
  are publication tools, not application source dependencies.
- Publik authentication and hosted models/transcription, or the supported
  personal-key provider. The app contains AI instructions and orchestration,
  not a local copy of the provider's model weights.
- The website's existing backend/storage and support-email provider. Web sign-in,
  storage and support still need that backend, implemented in this same repo.
  Desktop support sends to the main website's support endpoint; it does not use
  the old `Eva-Support` worktree.
- User projects and OS-encrypted credentials in application data, runtime secrets
  and signing identities. Keep them outside Git. Generated builds, caches,
  personal media and evaluation results stay ignored.

## Current local-first workflow

The owner's latest November 29 instruction is to finish the currently authorized
production batch, then return to local-first development. Future small changes
and model experiments remain local on codex/desktop-migration until the owner
explicitly requests another release. Main remains released source; GitHub's
default branch is main. Local testing tools and isolated profiles are available.
A GitHub source push alone never deploys a running app.

The consolidated release removes the separate AI-service dependency. Its old
owner-only endpoint now returns a 410 retirement response with no model calls;
the archival Site and database are retained. Current web and desktop AI execute
from this repository directly against the provider. Older Mac clients can use
the compatible endpoint on the main website without the retired service.
Repository visibility remains owner-managed.
