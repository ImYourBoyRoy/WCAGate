// ./tests/states.test.mjs
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runPlaywrightAxeAdapter } from '../src/adapters/playwright-axe.mjs';
import { applyRunOverrides, validateConfig, validateStates } from '../src/index.mjs';
import { main } from '../src/cli.mjs';

const config = (scenarios) => ({ adapters: [{ type: 'playwright-axe', baseURL: 'http://127.0.0.1:1', scenarios }] });
const fill = { action: 'fill', selector: '#name', value: 'Ada' };
const names = (value) => value.adapters[0].scenarios.map((scenario) => scenario.name);

test('validateStates applies scenario rules and returns messages', () => {
  assert.deepEqual(validateStates([]), []);
  assert.deepEqual(validateStates([{ name: 'filled', path: '/form/', steps: [fill, { action: 'openDetails' }], viewport: 'mobile' }]), []);
  assert.deepEqual(validateStates(undefined), ['states must be an array']);
  assert.deepEqual(validateStates({ states: [] }), ['states must be an array']);
  const errors = validateStates([null, { name: 'a' }, { name: 'a', path: '/', steps: [{ action: 'jump' }], extra: 1 }]).join('\n');
  assert.match(errors, /states\[0\] must be an object/);
  assert.match(errors, /states\[1\] requires path or url/);
  assert.match(errors, /states\[2\]\.extra is not supported/);
  assert.match(errors, /states\[2\]\.steps\[0\]\.action must be one of/);
  assert.match(errors, /states\[2\]\.name must be unique: a/);
});

test('openDetails validates with and without a selector', () => {
  const errors = (step) => validateConfig({ schemaVersion: 1, project: { name: 'x' }, ...config([{ name: 'a', path: '/', steps: [step] }]) });
  assert.deepEqual(errors({ action: 'openDetails' }), []);
  assert.deepEqual(errors({ action: 'openDetails', selector: '.faq' }), []);
  assert.match(errors({ action: 'openDetails', selector: '' }).join(), /selector must be a non-empty string/);
  assert.match(errors({ action: 'openDetails', value: 1 }).join(), /value is not supported/);
});

test('states are appended after routes or after the configured scenarios, without changing the input', () => {
  const states = [{ name: 'form filled', path: '/form/', steps: [fill] }];
  const before = structuredClone(states);
  assert.deepEqual(names(applyRunOverrides(config([{ name: 'home', path: '/' }]), { states })), ['home', 'form filled']);
  assert.deepEqual(names(applyRunOverrides(config([{ name: 'home', path: '/' }]), { routes: '/a/,/b/', states })), ['a', 'b', 'form filled']);
  assert.deepEqual(states, before);
  assert.deepEqual(names(applyRunOverrides(config([{ name: 'home', path: '/' }]), { states: [] })), ['home']);
  assert.throws(() => applyRunOverrides(config([]), { states: [{ name: 'x' }] }), /Invalid states:\n- states\[0\] requires path or url/);
  assert.throws(() => applyRunOverrides({ adapters: [{ type: 'manual-evidence' }] }, { states }), /playwright-axe adapter/);
});

test('route overrides keep configured scenarios that are scripted and on a selected route', () => {
  const setup = async () => {};
  const base = () => config([
    { name: 'plain', path: '/form/', steps: [] },
    { name: 'filled', path: '/form', steps: [fill] },
    { name: 'prepared', path: '/form/', setup },
    { name: 'elsewhere', path: '/other/', steps: [fill] },
    { name: 'absolute', url: 'http://127.0.0.1:1/form/', steps: [fill] },
    { name: 'home', path: '/', steps: [fill] }
  ]);
  assert.deepEqual(names(applyRunOverrides(base(), { routes: ['/form/'] })), ['form', 'filled', 'prepared']);
  const all = applyRunOverrides(base(), { routes: '/,/form/', states: [{ name: 'filled', path: '/form/', steps: [fill] }] });
  assert.deepEqual(names(all), ['home', 'form', 'filled', 'prepared', 'home (state)', 'filled (state)'], 'names stay unique, because findings point at them');
});

test('concurrency overlay accepts positive integers only', () => {
  assert.equal(applyRunOverrides(config([]), { concurrency: '6' }).adapters[0].concurrency, 6);
  assert.equal(applyRunOverrides(config([]), { concurrency: 2 }).adapters[0].concurrency, 2);
  for (const value of ['0', '-1', '1.5', 'many', '', true]) {
    assert.throws(() => applyRunOverrides(config([]), { concurrency: value }), /--concurrency: .* must be a positive integer/);
  }
});

test('CLI: unusable --states and --concurrency values exit 2 with the reason', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wcagate-states-'));
  try {
    const document = { schemaVersion: 1, project: { name: 'x' }, ...config([{ name: 'home', path: '/' }]) };
    await fs.writeFile(path.join(directory, 'wcagate.config.json'), JSON.stringify(document));
    await fs.writeFile(path.join(directory, 'broken.json'), '{');
    await fs.writeFile(path.join(directory, 'shape.json'), '{"items":[]}');
    await fs.writeFile(path.join(directory, 'empty.json'), '[]');
    await fs.writeFile(path.join(directory, 'invalid.json'), JSON.stringify({ states: [{ name: 'x', path: '/', steps: [{ action: 'jump' }] }] }));
    const run = async (...flags) => {
      let stderr = '';
      const code = await main(['run', '--cwd', directory, ...flags], { stdout: { write() {} }, stderr: { write(text) { stderr += text; } } });
      assert.equal(code, 2, flags.join(' '));
      return stderr;
    };
    assert.match(await run('--states', 'missing.json'), /--states: Unable to read .*missing\.json/);
    assert.match(await run('--states', 'broken.json'), /--states: Invalid JSON/);
    assert.match(await run('--states', 'shape.json'), /must contain an array of states/);
    assert.match(await run('--states', 'empty.json'), /contains no states/);
    assert.match(await run('--states', 'invalid.json'), /states\[0\]\.steps\[0\]\.action must be one of/);
    assert.match(await run('--states'), /--states requires a value/);
    assert.match(await run('--state', 'x.json'), /Unknown option: --state/);
    assert.match(await run('--concurrency', '0'), /--concurrency: "0" must be a positive integer/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

async function browserModules() {
  try {
    const playwright = await import('playwright');
    const axe = await import('@axe-core/playwright');
    const browser = await (playwright.chromium ?? playwright.default.chromium).launch();
    await browser.close();
    return { playwright: playwright.default ?? playwright, axePlaywright: axe };
  } catch {
    return null;
  }
}

async function audit(modules, body, adapter) {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(`<!doctype html><html lang="en"><head><title>Tool</title><style>:focus-visible{outline:3px solid #000}</style></head><body><main><h1>Tool</h1>${body}</main></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await runPlaywrightAxeAdapter(
      { baseURL: `http://127.0.0.1:${server.address().port}`, concurrency: 1, ...adapter },
      { runId: 'run', now: new Date(), projectName: 'Fixture', projectRoot: process.cwd(), outputDirectory: process.cwd(), adapterName: 'browser', profile: 'wcag22-aa', metadata: {}, modules }
    );
  } finally {
    server.close();
  }
}

const SKIP = 'Playwright, @axe-core/playwright, and Chromium are not installed here';
const unnamed = (id) => `<button id="${id}"></button>`;
const buttonNames = (result, scenario) => result.findings
  .filter((entry) => entry.ruleId === 'axe/button-name' && entry.target.routeOrScene === scenario)
  .map((entry) => String(entry.target.selectorOrNode)).sort();

test('real browser: a state finds what the blank page hides, and states of one page are not duplicate titles', async (t) => {
  const modules = await browserModules();
  if (!modules) return t.skip(SKIP);
  const body = `<label for="name">Name</label><input id="name"><button id="go" onclick="document.getElementById('result').hidden=false">Create</button>
    <section id="result" hidden>${unnamed('download')}</section>`;
  const states = [{ name: 'result', path: '/tool', steps: [fill, { action: 'click', selector: '#go' }, { action: 'expectVisible', selector: '#result' }] }];
  const { adapters: [adapter] } = applyRunOverrides(config([{ name: 'x', path: '/' }]), { routes: '/tool/', states });
  const result = await audit(modules, body, { scenarios: adapter.scenarios });
  assert.deepEqual(buttonNames(result, 'tool'), []);
  assert.deepEqual(buttonNames(result, 'result'), ['#download']);
  assert.equal(result.findings.filter((entry) => entry.ruleId === 'wcagate/site/duplicate-title').length, 0);
});

test('real browser: openDetails opens all, nested, exclusive, or selected details and fails closed', async (t) => {
  const modules = await browserModules();
  if (!modules) return t.skip(SKIP);
  const body = `<details id="outer"><summary>Outer</summary>${unnamed('a')}<details><summary>Nested</summary>${unnamed('b')}</details></details>
    <details name="group"><summary>One</summary>${unnamed('c')}</details><details name="group"><summary>Two</summary>${unnamed('d')}</details>`;
  const result = await audit(modules, body, {
    scenarios: [
      { name: 'closed', path: '/' },
      { name: 'all', path: '/', steps: [{ action: 'openDetails' }] },
      { name: 'outer', path: '/', steps: [{ action: 'openDetails', selector: '#outer' }] }
    ]
  });
  assert.deepEqual(buttonNames(result, 'closed'), []);
  assert.deepEqual(buttonNames(result, 'all'), ['#a', '#b', '#c', '#d']);
  assert.deepEqual(buttonNames(result, 'outer'), ['#a', '#b']);

  const failing = (html, step) => audit(modules, html, { scenarios: [{ name: 'x', path: '/', steps: [step] }] });
  await assert.rejects(failing(body, { action: 'openDetails', selector: '.none', options: { timeout: 200 } }), /step 1 \(openDetails \.none\): openDetails: "\.none" matches nothing/);
  await assert.rejects(failing(body, { action: 'openDetails', selector: 'main > h1' }), /matches no <details> element/);
  const oneAtATime = `${body}<script>document.querySelectorAll('details').forEach((d)=>d.addEventListener('toggle',()=>{if(d.open)document.querySelectorAll('details').forEach((o)=>{if(o!==d)o.open=false})}))</script>`;
  await assert.rejects(failing(oneAtATime, { action: 'openDetails' }), /the page closed \d of 4 <details> again/);
  assert.deepEqual((await audit(modules, '<p>No details</p>', { scenarios: [{ name: 'x', path: '/', steps: [{ action: 'openDetails' }] }] })).metadata.scenarios.length, 1);
});

test('real browser: the focus probe reaches every control, also after steps, date inputs and repeated markup', async (t) => {
  const modules = await browserModules();
  if (!modules) return t.skip(SKIP);
  const card = '<article><a href="#x">Details</a></article>';
  const body = `<section>${card}${card}${card}</section><label for="when">When</label><input id="when" type="date">
    <label for="name">Name</label><input id="name"><button>Save</button><button id="bare" style="outline:none">Bare</button>
    <style>.switch input{position:absolute;width:0;height:0;opacity:0}.switch span{display:inline-block;width:40px;height:20px;background:#ccc}
    .on input:focus-visible+span{outline:3px solid #000}</style>
    <label class="switch on">Shown <input type="checkbox" id="shown"><span></span></label><label class="switch">Silent <input type="checkbox" id="silent"><span></span></label>`;
  const result = await audit(modules, body, {
    scenarios: [{ name: 'blank', path: '/' }, { name: 'filled', path: '/', steps: [fill] }],
    probes: { focusIndicatorReview: { enabled: true } }
  });
  for (const scenario of result.metadata.scenarios) {
    assert.deepEqual(scenario.focus, { tabbed: 9, visible: 7, failed: 2, unresolved: 0 }, scenario.name);
  }
  assert.deepEqual([...new Set(result.findings.filter((entry) => entry.ruleId.startsWith('wcagate/runtime/focus-')).map((entry) => entry.target.selectorOrNode))], ['#bare', '#silent']);
});

test('real browser: settle does not wait for scroll-driven animations', async (t) => {
  const modules = await browserModules();
  if (!modules) return t.skip(SKIP);
  const body = `<style>@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
    #bar{height:4px;background:#000;animation:grow linear both;animation-timeline:scroll()}</style><div id="bar"></div><div style="height:1500px"></div>`;
  const result = await audit(modules, body, { scenarios: [{ name: 'x', path: '/' }], settle: { timeoutMs: 20_000 } });
  const { settle } = result.metadata.scenarios[0];
  assert.equal(settle.scrollSteps > 1, true);
  assert.equal(settle.settled, true);
  assert.ok(settle.durationMs < 15_000, `settled in ${settle.durationMs} ms`);
});

test('real browser: smooth scrolling neither leaves the page mid-scroll nor hides horizontal overflow', async (t) => {
  const modules = await browserModules();
  if (!modules) return t.skip(SKIP);
  const { settlePage } = await import('../src/adapters/settle.mjs');
  const browser = await modules.playwright.chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<style>html{scroll-behavior:smooth}</style><div style="height:6000px"></div><p id="end">End</p>');
    await page.evaluate(() => {
      window.reached = 0;
      addEventListener('scroll', () => { window.reached = Math.max(window.reached, scrollY); });
    });
    await settlePage(page);
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.ok(await page.evaluate(() => window.reached) > 4500, 'the scroll pass reaches the end of the page');
  } finally {
    await browser.close();
  }
  const result = await audit(modules, '<style>html{scroll-behavior:smooth}</style><div style="width:900px">Wide</div>', {
    scenarios: [{ name: 'x', path: '/' }], probes: { reflow: { enabled: true } }
  });
  assert.equal(result.findings.filter((entry) => entry.ruleId === 'wcagate/runtime/reflow').length, 1);
});
