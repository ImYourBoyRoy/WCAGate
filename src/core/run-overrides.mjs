// ./src/core/run-overrides.mjs
/**
 * CLI overlays for website runs (Astro, Vite, static, live URLs).
 *
 * Lets operators pass --base-url, --routes and --states without rewriting config.
 * Does not read Portable Web Toolkit site profiles.
 */

import { validateStates } from './config.mjs';
import { ConfigError } from './errors.mjs';
import { readJsonFile } from './filesystem.mjs';
import { COLOR_SCHEMES, normalizeViewport } from './matrix.mjs';

export function normalizeBaseUrl(value) {
  if (value === undefined || value === null || value === '') return null;
  return String(value).trim().replace(/\/$/, '');
}

export function scenariosFromRoutes(routes) {
  const list = Array.isArray(routes)
    ? routes
    : String(routes || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  if (list.length === 0) return null;
  return list.map((route, index) => {
    const pathname = route.startsWith('/') ? route : `/${route}`;
    const name = pathname === '/'
      ? 'home'
      : pathname.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || `route-${index + 1}`;
    return { name, path: pathname, steps: [] };
  });
}

/** Reads a --states file: a JSON array of states, or an object with a `states` array. */
export async function readStatesFile(file) {
  let document;
  try {
    document = await readJsonFile(file);
  } catch (error) {
    throw new ConfigError(`--states: ${error.message}`, undefined, error);
  }
  const states = Array.isArray(document) ? document : document?.states;
  if (!Array.isArray(states)) throw new ConfigError(`--states: ${file} must contain an array of states or { "states": [...] }`);
  if (states.length === 0) throw new ConfigError(`--states: ${file} contains no states`);
  return states;
}

export function configUsesPlaywright(config) {
  return (config?.adapters ?? []).some((adapter) => adapter.type === 'playwright-axe');
}

/** Page identity of a route: no query or hash, one leading slash, no trailing slash. */
function pageKey(route) {
  const pathname = `/${String(route).split(/[?#]/)[0]}`.replace(/\/{2,}/g, '/');
  return pathname.replace(/\/$/, '') || '/';
}

/** Configured scenarios that reach a state of a selected route; a plain route list cannot express them, so it keeps them. */
function scriptedScenariosFor(routeScenarios, configured) {
  const selected = new Set(routeScenarios.map((scenario) => pageKey(scenario.path)));
  return (configured ?? []).filter((scenario) => typeof scenario.path === 'string'
    && !scenario.url
    && ((scenario.steps?.length ?? 0) > 0 || typeof scenario.setup === 'function')
    && selected.has(pageKey(scenario.path)));
}

/** Appends scenarios, renaming one whose name is taken: findings are attributed by name. */
function appendScenarios(scenarios, additions) {
  const names = new Set(scenarios.map((scenario) => scenario.name));
  const output = [...scenarios];
  for (const addition of additions) {
    let name = addition.name;
    for (let count = 1; names.has(name); count += 1) name = `${addition.name} (state${count > 1 ? ` ${count}` : ''})`;
    names.add(name);
    output.push({ ...addition, name });
  }
  return output;
}

function parseConcurrency(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  const number = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isSafeInteger(number) || number < 1) throw new ConfigError(`--concurrency: "${value}" must be a positive integer`);
  return number;
}

/**
 * Mutates playwright-axe adapters in a loaded config.
 * @param {object} config
 * @param {{ baseUrl?: string, routes?: string | string[], colorSchemes?: string | string[], viewports?: string | string[], states?: object[], concurrency?: number | string }} overlays
 */
export function applyRunOverrides(config, overlays = {}) {
  const baseURL = normalizeBaseUrl(overlays.baseUrl);
  const scenarios = overlays.routes === undefined ? null : scenariosFromRoutes(overlays.routes);
  const states = overlays.states ?? null;
  if (states !== null) {
    const errors = validateStates(states);
    if (errors.length > 0) throw new ConfigError(`Invalid states:\n- ${errors.join('\n- ')}`, errors);
    if (states.length > 0 && !configUsesPlaywright(config)) throw new ConfigError('states need a playwright-axe adapter in the configuration');
  }
  const concurrency = parseConcurrency(overlays.concurrency);
  const colorSchemes = splitList(overlays.colorSchemes);
  const viewports = splitList(overlays.viewports);
  const matrix = colorSchemes.length > 0 || viewports.length > 0
    ? { ...(colorSchemes.length > 0 ? { colorSchemes } : {}), ...(viewports.length > 0 ? { viewports } : {}) }
    : null;
  if (matrix) {
    const errors = [];
    for (const scheme of colorSchemes) if (!COLOR_SCHEMES.includes(scheme)) errors.push(`--color-schemes: "${scheme}" must be light or dark`);
    for (const viewport of viewports) if (!normalizeViewport(viewport)) errors.push(`--viewports: "${viewport}" must be mobile, tablet, or desktop`);
    if (errors.length > 0) throw new Error(errors.join('; '));
  }
  if (!baseURL && !scenarios && !matrix && !states?.length && concurrency === null) return config;
  for (const adapter of config.adapters ?? []) {
    if (adapter.type !== 'playwright-axe') continue;
    if (baseURL) {
      adapter.baseURL = baseURL;
      if (adapter.webServer && typeof adapter.webServer === 'object') {
        adapter.webServer.url = baseURL;
        // An explicit --base-url names a server the caller runs: adopt it instead of choosing another port.
        adapter.webServer.autoPort = false;
        adapter.webServer.reuseExistingServer = true;
      }
    }
    if (scenarios) adapter.scenarios = appendScenarios(scenarios, scriptedScenariosFor(scenarios, adapter.scenarios));
    if (states?.length) adapter.scenarios = appendScenarios(adapter.scenarios, states);
    if (concurrency !== null) adapter.concurrency = concurrency;
    if (matrix) adapter.matrix = { ...(adapter.matrix ?? {}), ...matrix };
  }
  return config;
}

export function splitList(value) {
  if (value === undefined || value === null || value === true) return [];
  return (Array.isArray(value) ? value : String(value).split(','))
    .map((item) => String(item).trim())
    .filter(Boolean);
}

/** First playwright-axe baseURL in a loaded config, for deriving the sitemap origin. */
export function firstBaseUrl(config) {
  return (config?.adapters ?? []).find((adapter) => adapter.type === 'playwright-axe' && adapter.baseURL)?.baseURL ?? null;
}
