# What a run covers

A `playwright-axe` adapter runs, per scenario (route, color scheme, viewport):

| Check | Source | Notes |
|---|---|---|
| axe-core rules for the profile | axe | `runOnly` follows the profile (A/AA/AAA) |
| Contrast on gradients, images, glass | pixel sampling | [Contrast resolution](CONTRAST.md) |
| Keyboard focus visible (2.4.7) | pixel diff | every Tab stop up to `maxTabs` (default 80; `focus.truncated` in the run metadata when there are more); focused vs blurred capture; also off-screen focus and sticky bars covering focus (2.4.11) |
| Reflow at 320 px (1.4.10) | `reflow` probe | on in AA/AAA presets |
| Text spacing (1.4.12) | `textSpacing` probe | on in AA/AAA presets |
| Target size (2.5.5) | `targetSizeEnhanced` probe | AAA presets |
| Reachable route | HTTP status guard | 4xx/5xx is an `executionError` |
| Duplicate titles (2.4.2) | cross-route | advisory; compares pages, so states and variants of one page never count |

## States

A route is audited as it loads. Forms, tools, dialogs, and closed `<details>` need a **state** with `steps`: `--states
file.json`, or scenarios in the config. See [States](STATES.md).

## Before auditing: settle

Pages are audited at rest: load, fonts, one scroll pass (reveal-on-scroll, lazy content), and finite animations
finished; infinite and scroll-driven animations are not waited for (`settle: { scroll, timeoutMs }`, `settle: false` to disable). Without it, axe measures text mid-fade and the
result depends on machine load.

## Scale

`--sitemap`, `--color-schemes`, `--viewports` (or `matrix`) multiply scenarios; `concurrency` (or `--concurrency`,
default `min(6, CPUs - 1)`) runs them in parallel while keeping results in config order. The same defect in several variants
is merged into one finding that lists its `variants`.

## Not covered (say so in reports)

Hover and active states, content behind interactions you did not script ([States](STATES.md)), shadow DOM and iframe
text sampling, video and canvas content beyond a single frame, and everything that needs a human (meaning of alt text,
reading order, captions). This is evidence for an accessibility gate, not a conformance certificate.
