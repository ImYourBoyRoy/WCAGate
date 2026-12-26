# States: auditing pages after interaction

A route audit sees a page as it first loads. On a form or a tool page that is the empty state: the results panel,
validation errors, dialogs, and closed `<details>` are hidden, and hidden content is never checked. A **state** is an extra
audited scenario that first performs steps on the page.

## Add states

From a file, next to any route selection:

```bash
wcagate run --base-url http://127.0.0.1:4321 --routes /,/tools/qr/ --states wcag-states.json
```

```json
{
  "states": [
    {
      "name": "qr result",
      "path": "/tools/qr/",
      "steps": [
        { "action": "fill", "selector": "#url", "value": "https://example.com" },
        { "action": "click", "selector": "button[type=submit]" },
        { "action": "expectVisible", "selector": "#result" }
      ]
    },
    { "name": "qr help open", "path": "/tools/qr/", "steps": [{ "action": "openDetails" }] }
  ]
}
```

A bare array works too. A state takes every field of a config scenario (`viewport`, `colorScheme`, `waitUntil`, `probes`,
`include`, ...) and is validated by the same rules, plus unique names. A missing, malformed, empty, or invalid file is
exit `2`.

From code, `validateStates(states)` returns the problems as strings (`[]` when valid) and `applyRunOverrides` adds the
states to every `playwright-axe` adapter:

```js
import { applyRunOverrides, validateStates } from '@imyourboyroy/wcagate';

const errors = validateStates(states);
if (errors.length === 0) applyRunOverrides(config, { routes: ['/', '/tools/qr/'], states });
```

MCP `run` accepts the same `states` array.

## What runs

1. The routes from `--routes` / `--sitemap`, or the configured scenarios when neither is given.
2. With `--routes` / `--sitemap`: configured scenarios that have `steps` or a `setup` function and whose `path` is one of
   the selected routes (a trailing slash does not matter). Other configured scenarios, and those that use `url`, are dropped.
3. The states.

Each runs in every `matrix` variant. A name that is already taken gets the suffix ` (state)`, because findings point at a
scenario by name. Reports count each state as a route.

## Steps

| Action | Fields |
|---|---|
| `click`, `check`, `uncheck` | `selector`, `options` |
| `fill`, `selectOption` | `selector`, `value`, `options` |
| `press` | `selector`, `key`, `options` |
| `openDetails` | `selector` (default: every `<details>`), `options.timeout` |
| `waitFor` | `selector`, `state`, `options` |
| `expectVisible` | `selector`, `options` |
| `waitForURL` | `url`, `options` |
| `waitForTimeout` | `milliseconds` (at most 10,000) |
| `setViewport` | `width`, `height` |

`openDetails` opens the matching elements and every `<details>` nested in them. Exclusive groups (`<details name="...">`)
are all opened, so it removes the `name` attribute first. A selector that matches no `<details>` is an error, and so is a
page script that closes them again; open those in separate states.

A step that fails stops the run with exit `2` and names the step. End a state with `expectVisible` on what it should show,
so that a broken interaction cannot pass as an audited state. Steps start at `domcontentloaded`; when a framework hydrates
the page later, set `"waitUntil": "networkidle"` on the state.

Use made-up values: evidence can contain page HTML and is written to `wcag-audit/`.
