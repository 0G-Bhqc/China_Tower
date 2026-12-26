# Contributing to China Tower

China Tower is a Three.js exhibition of Chinese pavilions. Contributions may
address rendering, content, runtime asset verification, accessibility, deployment,
or the offline browser test harness.

## Before you start

Read [README.md](README.md), [docs/ASSETS.md](docs/ASSETS.md), and
[docs/RELEASE.md](docs/RELEASE.md). Open an issue before changing the asset
distribution contract, deployment layout, or visual direction.

Do not commit downloaded GLB asset packs, credentials, large generated outputs,
or third-party assets without a documented license and provenance. Preserve the
graceful fallback when an asset is missing or fails verification.

## Development setup

Use the Node.js and pnpm versions recorded in CI. From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm build
pnpm test:assets
pnpm test:browser
```

The fixture tests do not require the full runtime asset download. Browser tests
need Chromium; `CHINA_TOWER_CHROMIUM_EXECUTABLE` can select an installed browser.
Do not commit failure screenshots or local test artifacts.

## Pull requests

Use a focused branch and this description structure:

1. **Summary** — problem and proposed change.
2. **Scope** — affected pages/components/assets and explicit non-goals.
3. **Validation** — commands, browser/OS, results, and manual visual checks.
4. **Limitations** — untested devices, performance, or asset states.
5. **AI assistance** — tools used and their role.

CI must pass. Visual changes should include before/after screenshots and preserve
readable content and graceful degradation. Report security issues privately via
[SECURITY.md](SECURITY.md).
