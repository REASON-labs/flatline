# AGENTS.md
Flatline: self-hosted voice for web apps: speech-to-text (whisper.cpp), text-to-speech (Piper), a browser recorder that stops on silence, and a cast of voice characters. Read `CLAUDE.md` first: it holds the non-negotiable rules.

## Stack
- TypeScript (`typescript` `^7.0.2`, target ES2022, NodeNext modules), ES module package `flatline` 0.8.1, Node `>=20`.
- No runtime dependencies. Dev only: `playwright` `1.63.0`, `@types/node` `^22.10.0`. Tests use `node --test`.
- Exports `flatline/server`, `flatline/browser`, `flatline/cast` from the committed `dist/`.
- Server side: shell installers set up whisper.cpp and Piper as loopback-only systemd services on the app's own Linux server.
- CI: GitHub Actions (`.github/workflows/test.yml`).

## Commands
- `npm install`
- `npm run build` (`rm -rf dist && tsc -p tsconfig.json`)
- `npm run typecheck`
- `npm test` build, then unit and local-network tests
- `npx playwright install chromium`, then `npm run test:browser`
- `npm run test:whisper` needs `FLATLINE_URL` and `FLATLINE_SAMPLES`; `npm run test:voice` needs `FLATLINE_VOICE_URL` (CI runs both)
- `npm run samples` (`node tools/cast-samples.mjs`), needs `FLATLINE_VOICE_URL`

## Key files
- `src/server/transcribe.ts`, `src/server/speak.ts`, `src/server/backend.ts` createTranscriber, createSpeaker and the backends list
- `src/browser/recorder.ts`, `src/browser/silence.ts`, `src/browser/dixie.ts` recording, silence detection, the speaker
- `src/cast/characters.ts` the voice characters (preset, tone guide, lines)
- `server/install.sh`, `server/install-voice.sh` installers; whisper.cpp is pinned at a tag in `install.sh`
- `server/voice/server.mjs`, `server/voice/presets.json` the voice service and its presets
- `test/` unit (`*.test.mjs`), browser (`*.browser.mjs`) and integration (`*.integration.mjs`) tests
- `docs/INTEGRATION.md`, `docs/SERVER.md`, `docs/VOICE.md`, `docs/CAST.md` reference docs

## Conventions
- Errors are codes plus a plain sentence; expected failures are never thrown at the caller.
- Pure logic stays separate and unit-tested; browser-only code is tested in a real Chromium.
- Every cast character follows the rules in `docs/CAST.md`, enforced by `test/cast.test.mjs`.
- The repo is public: no personal hosts, names, addresses or app-specific wording.
- Releases: bump `version`, tag `vX.Y.Z`, attach the `npm pack` tarball.

## Gotchas
- `dist/` is committed (apps install from git): after any change to `src/`, run `npm run build` and commit `dist/`. CI fails if it differs. Never hand-edit `dist/`.
- Both services listen on loopback only (whisper 8086, voice 8087); never document exposing them.
- No cloud service by default; a backend's key must never appear in an error or a log. No telemetry.
- `test:whisper` and `test:voice` need real installed services; they are meant for CI.
- The installers need root and change the system (systemd units, system folders): do not run them on a dev machine casually.
- Only voices with permissive licences (`docs/VOICE.md`); credit CC BY voices; never imitate a real person's voice.
- `voice-lab/` output and `node_modules/` are gitignored.
