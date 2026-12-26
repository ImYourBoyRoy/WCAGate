# WCAGate

[![CI](https://github.com/ImYourBoyRoy/WCAGate/actions/workflows/check.yml/badge.svg)](https://github.com/ImYourBoyRoy/WCAGate/actions/workflows/check.yml)
[![Release](https://img.shields.io/github/v/release/ImYourBoyRoy/WCAGate)](https://github.com/ImYourBoyRoy/WCAGate/releases/latest)
[![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen)](https://nodejs.org)
[![License: MIT](https://img.shields.io/github/license/ImYourBoyRoy/WCAGate)](LICENSE)

Fail-closed **WCAG 2.2 AA** accessibility evidence gate — CLI `wcagate`, MCP `wcagate-mcp`, package `@imyourboyroy/wcagate`. Playwright + [axe-core](https://github.com/dequelabs/axe-core) for rendered web, Svelte compiler `a11y_*` diagnostics, native JSON for Tauri / Bevy / Godot. Built for **CI** and **coding agents**.

It does **not** invent a WCAG percentage and does **not** certify conformance.

```bash
pnpm add -D github:imyourboyroy/WCAGate
pnpm exec wcagate init --preset astro    # or web | static | tauri | native
pnpm exec wcagate doctor
pnpm exec wcagate run --base-url http://127.0.0.1:4321 --routes /
```

pnpm is the package manager used here and in the examples; npm works too (`npm install --save-dev github:imyourboyroy/WCAGate --allow-git=all`, `npx wcagate`). Not on the npm registry. Requires **Node 24 or newer** (26 is fine). Specifier: `github:imyourboyroy/WCAGate` (not `github://`, not `npm install @imyourboyroy/wcagate`). Use a semver range, not a pinned version, to always get the latest release: `github:imyourboyroy/WCAGate#semver:*` (or `#semver:^2` to stay on a major). Details: [Distribution](docs/DISTRIBUTION.md) · [Consumers](docs/CONSUMERS.md).

## Ask a coding model

Paste one of these into the project chat.

**1. Install only**

```text
Install WCAGate in this project from GitHub, not the npm registry.

pnpm add -D github:imyourboyroy/WCAGate

Add these scripts to package.json:
  "wcagate:doctor": "wcagate doctor",
  "wcagate:prepare": "wcagate prepare",
  "wcagate:audit": "wcagate run",
  "wcagate:results": "wcagate serve"

If this is an Astro site, set wcagate:audit to:
  "wcagate run --base-url http://127.0.0.1:4321 --routes /"

If there is no wcagate.config.mjs, run pnpm exec wcagate init --preset matching this repo (astro, web, static, tauri, or native). Do not overwrite an existing config unless I ask. Then: pnpm exec wcagate skills link --project .

Do not run npm install @imyourboyroy/wcagate. Do not invent a WCAG percentage.
```

**2. Install and audit**

```text
Install WCAGate from GitHub and run an accessibility evidence gate on this project.

1. pnpm add -D github:imyourboyroy/WCAGate
2. Add package.json scripts wcagate:doctor, wcagate:prepare, wcagate:audit, and wcagate:results (wcagate doctor / prepare / run / serve). For a live site preview, put --base-url and --routes on wcagate:audit.
3. If wcagate.config.mjs is missing, pnpm exec wcagate init --preset matching this stack.
4. pnpm run wcagate:doctor — fix missing tools. pnpm run wcagate:prepare if Playwright is needed.
5. Start the project's preview if the audit needs a live URL, then pnpm run wcagate:audit.
6. Tell me the gate: exit 0 pass, 1 blocking, 2 execution/config, 3 unresolved — and each blocking or unresolved finding with file:line. Do not invent a WCAG percentage or certification.
7. Optional: pnpm run wcagate:results and give me http://127.0.0.1:4179/results.html. Do not open results.html as a text file.
```

**3. Audit (already installed)**

```text
WCAGate is already a dependency. Run the accessibility evidence gate on this project.

1. pnpm run wcagate:doctor (or pnpm exec wcagate doctor). Fix missing tools first.
2. pnpm run wcagate:audit — or pnpm exec wcagate run --base-url <preview-url> --routes / if a live URL is required.
3. Tell me the gate (exit 0 pass, 1 blocking, 2 execution/config, 3 unresolved) and each blocking or unresolved finding with file:line. Do not invent a WCAG percentage or certification.
4. Optional HTML: pnpm run wcagate:results → http://127.0.0.1:4179/results.html. Do not open the HTML as text.
```

## In your package.json

```json
{
  "devDependencies": {
    "@imyourboyroy/wcagate": "github:imyourboyroy/WCAGate"
  },
  "scripts": {
    "wcagate:doctor": "wcagate doctor",
    "wcagate:prepare": "wcagate prepare",
    "wcagate:audit": "wcagate run",
    "wcagate:results": "wcagate serve"
  }
}
```

`wcagate:results` is the optional HTML view (`serve`), not a GUI. Astro preview variant and CI notes: [Consumers](docs/CONSUMERS.md).

## What you get

| Exit | Meaning |
|---:|---|
| `0` | Gate passed |
| `1` | Blocking findings |
| `2` | Config, missing tools, or empty surface — not a silent pass |
| `3` | Evidence still untested or inconclusive |

Each run overwrites `wcag-audit/agent.md` (grouped by root cause, token-lean: what coding models read), `wcag-audit/latest.json` (full evidence) and `wcag-audit/results.html`. Default target is WCAG 2.2 AA. Optional HTML view: `pnpm run wcagate:results` → [results](docs/RESULTS.md).

Need Playwright or Svelte? `pnpm run wcagate:prepare` installs those peers in **your** project, not inside this package.

Config is `wcagate.config.mjs`. Copy a preset with `init`, or start from [examples/](examples/). Adapter and suppression rules: [Architecture](docs/ARCHITECTURE.md).

Routes are audited as they load. For what appears after interaction (form results, errors, dialogs, open `<details>`), add states:

```bash
pnpm exec wcagate run --base-url http://127.0.0.1:4321 --routes /,/contact/ --states wcag-states.json
```

`--concurrency <n>` sets how many scenarios run at once (default: up to 6). See [States](docs/STATES.md).

## Stacks

| You have | Start with |
|---|---|
| Astro / Vite / static HTML | `init --preset astro` / `web` / `static` |
| Svelte | Playwright + optional Svelte compiler adapter |
| Tauri | `init --preset tauri` — [example](examples/tauri-gui/) |
| Bevy / Godot | `init --preset native` — they export JSON, this package gates it |

Presets, CI, and consumer wiring: [Consumers](docs/CONSUMERS.md). Native JSON contract: [Native integration](docs/NATIVE_INTEGRATION.md).

## Docs

- [Start here](START_HERE.md) — operator quick path
- [Consumers](docs/CONSUMERS.md) — install, `package.json` scripts, presets, prompts
- [Agent report](docs/AGENT_REPORT.md) — grouped, token-lean output and `wcagate report`
- [Results](docs/RESULTS.md) — `latest.json`, optional HTML, what to tell a human
- [MCP](docs/MCP.md) — `wcagate-mcp` for coding agents
- [CI](docs/CI.md) — keep exit codes `0` / `1` / `2` / `3` distinct
- [Architecture](docs/ARCHITECTURE.md) — planes, adapters, suppressions, fail-closed gate
- [Coverage](docs/COVERAGE.md) — everything a run checks, what it does not
- [States](docs/STATES.md) — audit forms, tools, and dialogs after interaction (`--states`)
- [Contrast resolution](docs/CONTRAST.md) — how gradient, image, and glass `cantTell` contrast is measured from pixels
- [Glassmorphism](docs/GLASSMORPHISM.md) — frost UI and `cantTell` contrast
- [Skills](docs/SKILLS.md) — local agent skills only
- [Manual testing](docs/MANUAL_TESTING.md) · [Rule authoring](docs/RULE_AUTHORING.md) · [Evidence sources](docs/SOURCE_EVALUATION.md)
- [Contributing](CONTRIBUTING.md) · [Migration](MIGRATION.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)
- [ADR-001](docs/decisions/ADR-001-canonical-package.md) · [ADR-002](docs/decisions/ADR-002-document-plane.md) (withdrawn) · [ADR-003](docs/decisions/ADR-003-surfaces.md)

`pnpm exec wcagate help` lists every command. `pnpm run check` is the verification suite.

Automated checks find many defects. They cannot prove every process works with assistive technology — that still needs human evidence.

## Author

[Roy Dawson IV](https://github.com/ImYourBoyRoy) · MIT · [github.com/ImYourBoyRoy/WCAGate](https://github.com/ImYourBoyRoy/WCAGate)
