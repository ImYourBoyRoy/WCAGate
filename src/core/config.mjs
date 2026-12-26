import path from 'node:path';
import { promises as fs } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  CONFIG_SCHEMA_VERSION,
  DEFAULT_GATE,
  DEFAULT_OUTPUT_DIRECTORY,
  DEFAULT_REPORTERS,
  KNOWN_ADAPTER_TYPES,
  KNOWN_REPORTER_TYPES,
  OUTCOMES,
  SEVERITIES
} from './constants.mjs';
import { ConfigError } from './errors.mjs';
import { pathExists, readJsonFile } from './filesystem.mjs';
import { toJsonSafe, validateJsonSafe } from './json.mjs';
import { validateRelativeOutputFile } from './path-policy.mjs';
import { KNOWN_PROFILES } from './profile.mjs';
import { COLOR_SCHEMES, normalizeViewport } from './matrix.mjs';
import { INIT_PRESETS, normalizePreset, starterConfigSource, starterEvidenceDocument, starterNativeEvidenceDocument } from './presets.mjs';
import { validateSuppression } from './suppressions.mjs';
import { detectPackageManager } from './package-manager.mjs';

const CONFIG_NAMES = ['wcagate.config.mjs', 'wcagate.config.js', 'wcagate.config.json'];

export async function findConfig(startDirectory = process.cwd()) {
  let current = path.resolve(startDirectory);
  while (true) {
    for (const name of CONFIG_NAMES) {
      const candidate = path.join(current, name);
      if (await pathExists(candidate)) return candidate;
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export async function loadConfig(configPath, options = {}) {
  const absolute = path.resolve(options.cwd ?? process.cwd(), configPath);
  if (!(await pathExists(absolute))) throw new ConfigError(`Configuration file does not exist: ${absolute}`);

  let raw;
  try {
    if (absolute.endsWith('.json')) {
      raw = await readJsonFile(absolute);
    } else {
      const moduleUrl = `${pathToFileURL(absolute).href}?loaded=${Date.now()}`;
      const imported = await import(moduleUrl);
      raw = imported.default ?? imported.config;
    }
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError(`Unable to load configuration ${absolute}: ${error.message}`, undefined, error);
  }
  return normalizeConfig(raw, { configPath: absolute, cwd: options.cwd });
}

export function normalizeConfig(raw, options = {}) {
  const errors = validateConfig(raw);
  if (errors.length > 0) {
    throw new ConfigError(`Invalid accessibility configuration:\n- ${errors.join('\n- ')}`, errors);
  }

  const configDirectory = options.configPath
    ? path.dirname(options.configPath)
    : path.resolve(options.cwd ?? process.cwd());
  const projectRoot = path.resolve(configDirectory, raw.project.root ?? '.');
  const outputDirectory = path.resolve(projectRoot, raw.outputDirectory ?? DEFAULT_OUTPUT_DIRECTORY);

  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    project: {
      name: raw.project.name.trim(),
      root: projectRoot,
      commit: raw.project.commit ?? process.env.GITHUB_SHA ?? process.env.CI_COMMIT_SHA ?? null
    },
    profile: raw.profile ?? 'wcag22-aa',
    adapters: raw.adapters.map((adapter, index) => ({
      ...adapter,
      id: adapter.id ?? `${adapter.type}-${index + 1}`,
      required: adapter.required ?? true
    })),
    gate: {
      ...DEFAULT_GATE,
      ...(raw.gate ?? {}),
      failOnSeverities: raw.gate?.failOnSeverities ?? [...DEFAULT_GATE.failOnSeverities],
      failOnOutcomes: raw.gate?.failOnOutcomes ?? [...DEFAULT_GATE.failOnOutcomes],
      unresolvedOutcomes: raw.gate?.unresolvedOutcomes ?? [...DEFAULT_GATE.unresolvedOutcomes]
    },
    reporters: raw.reporters ?? DEFAULT_REPORTERS.map((reporter) => ({ ...reporter })),
    suppressions: raw.suppressions ?? [],
    outputDirectory,
    metadata: toJsonSafe(raw.metadata ?? {}, 'metadata'),
    configPath: options.configPath ?? null
  };
}

export function validateConfig(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ['configuration must export an object'];
  rejectUnknownKeys(raw, ['schemaVersion', 'project', 'profile', 'outputDirectory', 'adapters', 'gate', 'reporters', 'suppressions', 'metadata'], 'configuration', errors);
  if (raw.schemaVersion !== CONFIG_SCHEMA_VERSION) errors.push(`schemaVersion must equal ${CONFIG_SCHEMA_VERSION}`);

  if (!raw.project || typeof raw.project !== 'object' || Array.isArray(raw.project)) {
    errors.push('project is required');
  } else {
    rejectUnknownKeys(raw.project, ['name', 'root', 'commit'], 'project', errors);
    if (typeof raw.project.name !== 'string' || raw.project.name.trim() === '') {
      errors.push('project.name must be a non-empty string');
    }
    if (raw.project.root !== undefined && typeof raw.project.root !== 'string') {
      errors.push('project.root must be a string');
    }
    if (raw.project.commit !== undefined && raw.project.commit !== null && typeof raw.project.commit !== 'string') {
      errors.push('project.commit must be a string or null');
    }
  }

  if (raw.profile !== undefined) {
    if (typeof raw.profile !== 'string' || raw.profile.trim() === '') {
      errors.push('profile must be a non-empty string');
    } else if (!KNOWN_PROFILES.includes(raw.profile.trim())) {
      errors.push(`profile must be one of: ${KNOWN_PROFILES.join(', ')}`);
    }
  }
  if (raw.outputDirectory !== undefined && (typeof raw.outputDirectory !== 'string' || raw.outputDirectory.trim() === '')) {
    errors.push('outputDirectory must be a non-empty string');
  }
  if (raw.metadata !== undefined) {
    if (!raw.metadata || typeof raw.metadata !== 'object' || Array.isArray(raw.metadata)) {
      errors.push('metadata must be an object');
    } else {
      const metadataProblem = validateJsonSafe(raw.metadata, 'metadata');
      if (metadataProblem) errors.push(metadataProblem);
    }
  }

  if (!Array.isArray(raw.adapters) || raw.adapters.length === 0) {
    errors.push('adapters must contain at least one adapter');
  } else {
    const ids = new Set();
    raw.adapters.forEach((adapter, index) => {
      if (!adapter || typeof adapter !== 'object' || Array.isArray(adapter)) {
        errors.push(`adapters[${index}] must be an object`);
        return;
      }
      if (!KNOWN_ADAPTER_TYPES.includes(adapter.type)) {
        errors.push(`adapters[${index}].type must be one of: ${KNOWN_ADAPTER_TYPES.join(', ')}`);
      }
      const id = adapter.id ?? `${adapter.type}-${index + 1}`;
      if (typeof id !== 'string' || id.trim() === '') {
        errors.push(`adapters[${index}].id must be a non-empty string`);
      } else {
        if (ids.has(id)) errors.push(`adapter id must be unique: ${id}`);
        ids.add(id);
      }
      if (adapter.required !== undefined && typeof adapter.required !== 'boolean') {
        errors.push(`adapters[${index}].required must be boolean`);
      }
      validateAdapterConfig(adapter, index, errors);
    });
  }

  if (raw.reporters !== undefined) {
    if (!Array.isArray(raw.reporters) || raw.reporters.length === 0) {
      errors.push('reporters must be a non-empty array');
    } else {
      const reportFiles = new Set();
      raw.reporters.forEach((reporter, index) => {
        if (!reporter || typeof reporter !== 'object' || Array.isArray(reporter)) {
          errors.push(`reporters[${index}] must be an object`);
          return;
        }
        rejectUnknownKeys(reporter, ['type', 'file', 'options'], `reporters[${index}]`, errors);
        if (!KNOWN_REPORTER_TYPES.includes(reporter.type)) {
          errors.push(`reporters[${index}].type must be one of: ${KNOWN_REPORTER_TYPES.join(', ')}`);
          return;
        }
        if (reporter.options !== undefined) {
          if (!reporter.options || typeof reporter.options !== 'object' || Array.isArray(reporter.options)) {
            errors.push(`reporters[${index}].options must be an object`);
          } else {
            const optionsProblem = validateJsonSafe(reporter.options, `reporters[${index}].options`);
            if (optionsProblem) errors.push(optionsProblem);
          }
        }
        if (reporter.type === 'console') {
          if (reporter.file !== undefined) errors.push(`reporters[${index}].file is not valid for console`);
          return;
        }
        const fileProblem = validateRelativeOutputFile(reporter.file);
        if (fileProblem) {
          errors.push(`reporters[${index}].file ${fileProblem}`);
          return;
        }
        const canonical = path.normalize(reporter.file);
        if (reportFiles.has(canonical)) errors.push(`reporter file must be unique: ${reporter.file}`);
        reportFiles.add(canonical);
      });
    }
  }

  if (raw.gate !== undefined) validateGate(raw.gate, errors);
  if (raw.suppressions !== undefined) {
    if (!Array.isArray(raw.suppressions)) {
      errors.push('suppressions must be an array');
    } else {
      raw.suppressions.forEach((suppression, index) => {
        const problem = validateSuppression(suppression);
        if (problem) errors.push(`suppressions[${index}]: ${problem}`);
      });
    }
  }
  return errors;
}


/**
 * Validates extra audited states ({ name, path, steps, ... }) with the rules of config scenarios.
 * Names must also be unique, because a finding points at its state by name.
 * @returns {string[]} one message per problem; [] when valid
 */
export function validateStates(states) {
  if (!Array.isArray(states)) return ['states must be an array'];
  const errors = [];
  const names = new Set();
  states.forEach((state, index) => {
    const prefix = `states[${index}]`;
    validateScenario(state, prefix, errors);
    if (typeof state?.name !== 'string') return;
    const name = state.name.trim();
    if (name && names.has(name)) errors.push(`${prefix}.name must be unique: ${name}`);
    names.add(name);
  });
  return errors;
}

function validateAdapterConfig(adapter, index, errors) {
  const prefix = `adapters[${index}]`;
  const common = ['type', 'id', 'required'];
  switch (adapter.type) {
    case 'manual-evidence':
      rejectUnknownKeys(adapter, [...common, 'file', 'allowProjectMismatch'], prefix, errors);
      requireNonEmptyString(adapter.file, `${prefix}.file`, errors);
      if (adapter.allowProjectMismatch !== undefined && typeof adapter.allowProjectMismatch !== 'boolean') {
        errors.push(`${prefix}.allowProjectMismatch must be boolean`);
      }
      break;
    case 'native-evidence': {
      rejectUnknownKeys(adapter, [...common, 'file', 'files'], prefix, errors);
      const hasFile = typeof adapter.file === 'string' && adapter.file.trim() !== '';
      const hasFiles = Array.isArray(adapter.files) && adapter.files.length > 0
        && adapter.files.every((file) => typeof file === 'string' && file.trim() !== '');
      if (!hasFile && !hasFiles) errors.push(`${prefix} requires file or non-empty files`);
      if (hasFile && hasFiles) errors.push(`${prefix} must use file or files, not both`);
      break;
    }
    case 'command-evidence':
      rejectUnknownKeys(adapter, [...common, 'command', 'args', 'cwd', 'env', 'timeoutMs', 'maxOutputBytes', 'outputFile', 'captureStderr'], prefix, errors);
      requireNonEmptyString(adapter.command, `${prefix}.command`, errors);
      if (adapter.args !== undefined && (!Array.isArray(adapter.args) || adapter.args.some((arg) => typeof arg !== 'string'))) {
        errors.push(`${prefix}.args must be an array of strings`);
      }
      if (adapter.cwd !== undefined) requireNonEmptyString(adapter.cwd, `${prefix}.cwd`, errors);
      if (adapter.env !== undefined && (!adapter.env || typeof adapter.env !== 'object' || Array.isArray(adapter.env)
        || Object.values(adapter.env).some((value) => typeof value !== 'string'))) {
        errors.push(`${prefix}.env must be an object containing only string values`);
      }
      validatePositiveInteger(adapter.timeoutMs, `${prefix}.timeoutMs`, errors);
      validatePositiveInteger(adapter.maxOutputBytes, `${prefix}.maxOutputBytes`, errors);
      if (adapter.captureStderr !== undefined && typeof adapter.captureStderr !== 'boolean') {
        errors.push(`${prefix}.captureStderr must be boolean`);
      }
      if (adapter.outputFile !== undefined) requireNonEmptyString(adapter.outputFile, `${prefix}.outputFile`, errors);
      break;
    case 'module':
      rejectUnknownKeys(adapter, [...common, 'module', 'options'], prefix, errors);
      requireNonEmptyString(adapter.module, `${prefix}.module`, errors);
      validateJsonObject(adapter.options, `${prefix}.options`, errors);
      break;
    case 'svelte':
      rejectUnknownKeys(adapter, [...common, 'include', 'ignoreNames', 'maxFiles', 'allowEmpty', 'compilerOptions'], prefix, errors);
      validateStringArray(adapter.include, `${prefix}.include`, errors, { nonEmpty: true });
      validateStringArray(adapter.ignoreNames, `${prefix}.ignoreNames`, errors);
      validatePositiveInteger(adapter.maxFiles, `${prefix}.maxFiles`, errors);
      if (adapter.allowEmpty !== undefined && typeof adapter.allowEmpty !== 'boolean') {
        errors.push(`${prefix}.allowEmpty must be boolean`);
      }
      validatePlainObject(adapter.compilerOptions, `${prefix}.compilerOptions`, errors);
      break;
    case 'playwright-axe': {
      rejectUnknownKeys(adapter, [...common, 'baseURL', 'browser', 'scenarios', 'timeoutMs', 'launchOptions', 'contextOptions', 'runOnly', 'include', 'exclude', 'axeOptions', 'probes', 'screenshotOnFinding', 'webServer', 'matrix', 'concurrency', 'settle'], prefix, errors);
      if (adapter.baseURL !== undefined) requireNonEmptyString(adapter.baseURL, `${prefix}.baseURL`, errors);
      if (adapter.browser !== undefined && !['chromium', 'firefox', 'webkit'].includes(adapter.browser)) {
        errors.push(`${prefix}.browser must be chromium, firefox, or webkit`);
      }
      validateStringArray(adapter.runOnly, `${prefix}.runOnly`, errors);
      validateStringArray(adapter.include, `${prefix}.include`, errors);
      validateStringArray(adapter.exclude, `${prefix}.exclude`, errors);
      validatePositiveInteger(adapter.timeoutMs, `${prefix}.timeoutMs`, errors);
      validatePositiveInteger(adapter.concurrency, `${prefix}.concurrency`, errors);
      validateSettle(adapter.settle, `${prefix}.settle`, errors);
      validatePlainObject(adapter.launchOptions, `${prefix}.launchOptions`, errors);
      validatePlainObject(adapter.contextOptions, `${prefix}.contextOptions`, errors);
      validatePlainObject(adapter.axeOptions, `${prefix}.axeOptions`, errors);
      validateRuntimeProbes(adapter.probes, `${prefix}.probes`, errors);
      if (adapter.matrix !== undefined) validateMatrix(adapter.matrix, `${prefix}.matrix`, errors);
      if (adapter.screenshotOnFinding !== undefined && typeof adapter.screenshotOnFinding !== 'boolean') {
        errors.push(`${prefix}.screenshotOnFinding must be boolean`);
      }
      if (adapter.webServer !== undefined) validateWebServerConfig(adapter.webServer, `${prefix}.webServer`, errors);
      if (!Array.isArray(adapter.scenarios) || adapter.scenarios.length === 0) {
        errors.push(`${prefix}.scenarios must be a non-empty array`);
        break;
      }
      adapter.scenarios.forEach((scenario, scenarioIndex) => validateScenario(scenario, `${prefix}.scenarios[${scenarioIndex}]`, errors));
      const everyScenarioHasUrl = adapter.scenarios.every((scenario) => scenario && typeof scenario.url === 'string' && scenario.url.trim() !== '');
      if (!everyScenarioHasUrl) requireNonEmptyString(adapter.baseURL, `${prefix}.baseURL`, errors);
      break;
    }
    default:
      break;
  }
}

function validateScenario(scenario, prefix, errors) {
  if (!scenario || typeof scenario !== 'object' || Array.isArray(scenario)) {
    errors.push(`${prefix} must be an object`);
    return;
  }
  rejectUnknownKeys(scenario, ['name', 'path', 'url', 'waitUntil', 'timeoutMs', 'setup', 'teardown', 'steps', 'runOnly', 'include', 'exclude', 'axeOptions', 'probes', 'screenshotOnFinding', 'colorScheme', 'viewport', 'reducedMotion', 'forcedColors', 'expectStatus', 'settle'], prefix, errors);
  requireNonEmptyString(scenario.name, `${prefix}.name`, errors);
  const hasUrl = typeof scenario.url === 'string' && scenario.url.trim() !== '';
  const hasPath = typeof scenario.path === 'string' && scenario.path.trim() !== '';
  if (!hasUrl && !hasPath) errors.push(`${prefix} requires path or url`);
  if (hasUrl && hasPath) errors.push(`${prefix} must use path or url, not both`);
  if (scenario.waitUntil !== undefined && !['commit', 'domcontentloaded', 'load', 'networkidle'].includes(scenario.waitUntil)) {
    errors.push(`${prefix}.waitUntil must be commit, domcontentloaded, load, or networkidle`);
  }
  validatePositiveInteger(scenario.timeoutMs, `${prefix}.timeoutMs`, errors);
  for (const field of ['setup', 'teardown']) {
    if (scenario[field] !== undefined && typeof scenario[field] !== 'function') errors.push(`${prefix}.${field} must be a function`);
  }
  validateStringArray(scenario.runOnly, `${prefix}.runOnly`, errors);
  validateStringArray(scenario.include, `${prefix}.include`, errors);
  validateStringArray(scenario.exclude, `${prefix}.exclude`, errors);
  validatePlainObject(scenario.axeOptions, `${prefix}.axeOptions`, errors);
  validateRuntimeProbes(scenario.probes, `${prefix}.probes`, errors);
  validateSettle(scenario.settle, `${prefix}.settle`, errors);
  if (scenario.expectStatus !== undefined) {
    const list = [].concat(scenario.expectStatus);
    if (list.length === 0 || list.some((status) => !Number.isInteger(status) || status < 100 || status > 599)) {
      errors.push(`${prefix}.expectStatus must be an HTTP status code or an array of them`);
    }
  }
  if (scenario.colorScheme !== undefined && !COLOR_SCHEMES.includes(scenario.colorScheme)) errors.push(`${prefix}.colorScheme must be light or dark`);
  if (scenario.reducedMotion !== undefined && !['reduce', 'no-preference'].includes(scenario.reducedMotion)) errors.push(`${prefix}.reducedMotion must be reduce or no-preference`);
  if (scenario.forcedColors !== undefined && !['active', 'none'].includes(scenario.forcedColors)) errors.push(`${prefix}.forcedColors must be active or none`);
  if (scenario.viewport !== undefined && !normalizeViewport(scenario.viewport)) errors.push(`${prefix}.viewport must be mobile, tablet, desktop, or { width, height }`);
  if (scenario.screenshotOnFinding !== undefined && typeof scenario.screenshotOnFinding !== 'boolean') {
    errors.push(`${prefix}.screenshotOnFinding must be boolean`);
  }
  if (scenario.steps !== undefined) {
    if (!Array.isArray(scenario.steps)) errors.push(`${prefix}.steps must be an array`);
    else scenario.steps.forEach((step, index) => validateStep(step, `${prefix}.steps[${index}]`, errors));
  }
}

function validateStep(step, prefix, errors) {
  if (typeof step === 'function') return;
  if (!step || typeof step !== 'object' || Array.isArray(step)) {
    errors.push(`${prefix} must be a function or object`);
    return;
  }
  const actions = ['click', 'fill', 'press', 'check', 'uncheck', 'selectOption', 'waitFor', 'expectVisible', 'waitForURL', 'waitForTimeout', 'setViewport', 'openDetails'];
  if (!actions.includes(step.action)) {
    errors.push(`${prefix}.action must be one of: ${actions.join(', ')}`);
    return;
  }
  const allowedByAction = {
    click: ['action', 'selector', 'options'],
    fill: ['action', 'selector', 'value', 'options'],
    press: ['action', 'selector', 'key', 'options'],
    check: ['action', 'selector', 'options'],
    uncheck: ['action', 'selector', 'options'],
    selectOption: ['action', 'selector', 'value', 'options'],
    waitFor: ['action', 'selector', 'state', 'options'],
    expectVisible: ['action', 'selector', 'options'],
    waitForURL: ['action', 'url', 'options'],
    waitForTimeout: ['action', 'milliseconds'],
    setViewport: ['action', 'width', 'height'],
    openDetails: ['action', 'selector', 'options']
  };
  rejectUnknownKeys(step, allowedByAction[step.action], prefix, errors);
  if (['click', 'fill', 'press', 'check', 'uncheck', 'selectOption', 'waitFor', 'expectVisible'].includes(step.action)) {
    requireNonEmptyString(step.selector, `${prefix}.selector`, errors);
  }
  if (step.action === 'openDetails' && step.selector !== undefined) requireNonEmptyString(step.selector, `${prefix}.selector`, errors);
  if (step.action === 'press') requireNonEmptyString(step.key, `${prefix}.key`, errors);
  if (step.action === 'waitForURL' && !(typeof step.url === 'string' || step.url instanceof RegExp)) {
    errors.push(`${prefix}.url must be a string or RegExp`);
  }
  if (step.action === 'waitForTimeout') validatePositiveInteger(step.milliseconds, `${prefix}.milliseconds`, errors);
  if (step.action === 'setViewport') {
    validatePositiveInteger(step.width, `${prefix}.width`, errors);
    validatePositiveInteger(step.height, `${prefix}.height`, errors);
  }
  validatePlainObject(step.options, `${prefix}.options`, errors);
}

function validateRuntimeProbes(probes, prefix, errors) {
  if (probes === undefined) return;
  if (!probes || typeof probes !== 'object' || Array.isArray(probes)) {
    errors.push(`${prefix} must be an object`);
    return;
  }
  rejectUnknownKeys(probes, ['targetSizeEnhanced', 'focusIndicatorReview', 'contrastResolution', 'reflow', 'textSpacing'], prefix, errors);
  validateContrastProbe(probes.contrastResolution, `${prefix}.contrastResolution`, errors);
  validateSimpleProbe(probes.reflow, `${prefix}.reflow`, ['enabled', 'width', 'height', 'tolerance', 'settleMs', 'ignoreSelector', 'severity'], errors);
  validateSimpleProbe(probes.textSpacing, `${prefix}.textSpacing`, ['enabled', 'css', 'ignoreSelector', 'severity'], errors);
  if (probes.targetSizeEnhanced !== undefined) {
    const probe = probes.targetSizeEnhanced;
    if (!probe || typeof probe !== 'object' || Array.isArray(probe)) errors.push(`${prefix}.targetSizeEnhanced must be an object`);
    else {
      rejectUnknownKeys(probe, ['enabled', 'minimum', 'selector', 'ignoreSelector', 'severity'], `${prefix}.targetSizeEnhanced`, errors);
      if (typeof probe.enabled !== 'boolean') errors.push(`${prefix}.targetSizeEnhanced.enabled must be boolean`);
      validatePositiveInteger(probe.minimum, `${prefix}.targetSizeEnhanced.minimum`, errors);
      if (probe.selector !== undefined) requireNonEmptyString(probe.selector, `${prefix}.targetSizeEnhanced.selector`, errors);
      if (probe.ignoreSelector !== undefined) requireNonEmptyString(probe.ignoreSelector, `${prefix}.targetSizeEnhanced.ignoreSelector`, errors);
      if (probe.severity !== undefined && !SEVERITIES.includes(probe.severity)) errors.push(`${prefix}.targetSizeEnhanced.severity is invalid`);
    }
  }
  if (probes.focusIndicatorReview !== undefined) {
    const probe = probes.focusIndicatorReview;
    if (!probe || typeof probe !== 'object' || Array.isArray(probe)) errors.push(`${prefix}.focusIndicatorReview must be an object`);
    else {
      rejectUnknownKeys(probe, ['enabled', 'maxTabs', 'severity'], `${prefix}.focusIndicatorReview`, errors);
      if (typeof probe.enabled !== 'boolean') errors.push(`${prefix}.focusIndicatorReview.enabled must be boolean`);
      validatePositiveInteger(probe.maxTabs, `${prefix}.focusIndicatorReview.maxTabs`, errors);
      if (probe.severity !== undefined && !SEVERITIES.includes(probe.severity)) errors.push(`${prefix}.focusIndicatorReview.severity is invalid`);
    }
  }
}

function validateSettle(settle, prefix, errors) {
  if (settle === undefined || settle === false) return;
  if (!settle || typeof settle !== 'object' || Array.isArray(settle)) {
    errors.push(`${prefix} must be false or an object`);
    return;
  }
  rejectUnknownKeys(settle, ['enabled', 'scroll', 'timeoutMs'], prefix, errors);
  for (const field of ['enabled', 'scroll']) {
    if (settle[field] !== undefined && typeof settle[field] !== 'boolean') errors.push(`${prefix}.${field} must be boolean`);
  }
  validatePositiveInteger(settle.timeoutMs, `${prefix}.timeoutMs`, errors);
}

function validateMatrix(matrix, prefix, errors) {
  if (!matrix || typeof matrix !== 'object' || Array.isArray(matrix)) {
    errors.push(`${prefix} must be an object`);
    return;
  }
  rejectUnknownKeys(matrix, ['colorSchemes', 'viewports'], prefix, errors);
  if (matrix.colorSchemes !== undefined) {
    if (!Array.isArray(matrix.colorSchemes) || matrix.colorSchemes.some((scheme) => !COLOR_SCHEMES.includes(scheme))) {
      errors.push(`${prefix}.colorSchemes must be an array of light or dark`);
    }
  }
  if (matrix.viewports !== undefined) {
    if (!Array.isArray(matrix.viewports)) errors.push(`${prefix}.viewports must be an array`);
    else matrix.viewports.forEach((viewport, index) => {
      if (!normalizeViewport(viewport)) errors.push(`${prefix}.viewports[${index}] must be mobile, tablet, desktop, or { width, height }`);
    });
  }
}

function validateContrastProbe(probe, prefix, errors) {
  if (probe === undefined) return;
  if (!probe || typeof probe !== 'object' || Array.isArray(probe)) {
    errors.push(`${prefix} must be an object`);
    return;
  }
  rejectUnknownKeys(probe, ['enabled', 'maxNodes', 'passShare', 'failShare'], prefix, errors);
  if (probe.enabled !== undefined && typeof probe.enabled !== 'boolean') errors.push(`${prefix}.enabled must be boolean`);
  validatePositiveInteger(probe.maxNodes, `${prefix}.maxNodes`, errors);
  for (const field of ['passShare', 'failShare']) {
    if (probe[field] !== undefined && !(typeof probe[field] === 'number' && probe[field] >= 0 && probe[field] <= 1)) {
      errors.push(`${prefix}.${field} must be a number between 0 and 1`);
    }
  }
}

function validateSimpleProbe(probe, prefix, allowed, errors) {
  if (probe === undefined) return;
  if (!probe || typeof probe !== 'object' || Array.isArray(probe)) {
    errors.push(`${prefix} must be an object`);
    return;
  }
  rejectUnknownKeys(probe, allowed, prefix, errors);
  if (typeof probe.enabled !== 'boolean') errors.push(`${prefix}.enabled must be boolean`);
  for (const field of ['width', 'height', 'settleMs']) validatePositiveInteger(probe[field], `${prefix}.${field}`, errors);
  if (probe.severity !== undefined && !SEVERITIES.includes(probe.severity)) errors.push(`${prefix}.severity is invalid`);
  for (const field of ['css', 'ignoreSelector']) {
    if (probe[field] !== undefined) requireNonEmptyString(probe[field], `${prefix}.${field}`, errors);
  }
}

function validateWebServerConfig(server, prefix, errors) {
  if (!server || typeof server !== 'object' || Array.isArray(server)) {
    errors.push(`${prefix} must be an object`);
    return;
  }
  requireNonEmptyString(server.command, `${prefix}.command`, errors);
  if (server.args !== undefined && (!Array.isArray(server.args) || server.args.some((arg) => typeof arg !== 'string'))) {
    errors.push(`${prefix}.args must be an array of strings`);
  }
  if (server.env !== undefined && (!server.env || typeof server.env !== 'object' || Array.isArray(server.env)
    || Object.values(server.env).some((value) => typeof value !== 'string'))) {
    errors.push(`${prefix}.env must contain only string values`);
  }
  for (const field of ['timeoutMs', 'pollIntervalMs', 'requestTimeoutMs', 'shutdownTimeoutMs', 'maxOutputBytes']) {
    validatePositiveInteger(server[field], `${prefix}.${field}`, errors);
  }
  if (server.reuseExistingServer !== undefined && typeof server.reuseExistingServer !== 'boolean') {
    errors.push(`${prefix}.reuseExistingServer must be boolean`);
  }
  if (server.autoPort !== undefined && typeof server.autoPort !== 'boolean') {
    errors.push(`${prefix}.autoPort must be boolean`);
  }
  if (server.cwd !== undefined) requireNonEmptyString(server.cwd, `${prefix}.cwd`, errors);
  if (server.url !== undefined) requireNonEmptyString(server.url, `${prefix}.url`, errors);
}

function rejectUnknownKeys(value, allowed, prefix, errors) {
  const known = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!known.has(key)) errors.push(`${prefix}.${key} is not supported`);
  }
}

function validateStringArray(value, field, errors, options = {}) {
  if (value === undefined) return;
  if (!Array.isArray(value) || (options.nonEmpty && value.length === 0)
    || value.some((entry) => typeof entry !== 'string' || entry.trim() === '')) {
    errors.push(`${field} must be ${options.nonEmpty ? 'a non-empty' : 'an'} array of non-empty strings`);
  }
}

function validatePlainObject(value, field, errors) {
  if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value))) {
    errors.push(`${field} must be an object`);
  }
}

function validateJsonObject(value, field, errors) {
  if (value === undefined) return;
  validatePlainObject(value, field, errors);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const problem = validateJsonSafe(value, field);
    if (problem) errors.push(problem);
  }
}

function requireNonEmptyString(value, field, errors) {
  if (typeof value !== 'string' || value.trim() === '') errors.push(`${field} must be a non-empty string`);
}

function validatePositiveInteger(value, field, errors) {
  if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
    errors.push(`${field} must be a positive integer`);
  }
}

function validateGate(gate, errors) {
  if (!gate || typeof gate !== 'object' || Array.isArray(gate)) {
    errors.push('gate must be an object');
    return;
  }
  rejectUnknownKeys(gate, ['failOnSeverities', 'failOnOutcomes', 'unresolvedOutcomes', 'unresolvedEvidence', 'executionErrors', 'requireApplicableSurface'], 'gate', errors);
  validateEnumArray(gate.failOnSeverities, SEVERITIES, 'gate.failOnSeverities', errors);
  validateEnumArray(gate.failOnOutcomes, OUTCOMES, 'gate.failOnOutcomes', errors);
  validateEnumArray(gate.unresolvedOutcomes, OUTCOMES, 'gate.unresolvedOutcomes', errors);
  for (const field of ['unresolvedEvidence', 'executionErrors']) {
    if (gate[field] !== undefined && !['error', 'ignore'].includes(gate[field])) {
      errors.push(`gate.${field} must be error or ignore`);
    }
  }
  if (gate.requireApplicableSurface !== undefined && typeof gate.requireApplicableSurface !== 'boolean') {
    errors.push('gate.requireApplicableSurface must be boolean');
  }
}

function validateEnumArray(value, allowed, field, errors) {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.some((entry) => !allowed.includes(entry))) {
    errors.push(`${field} must contain only: ${allowed.join(', ')}`);
  }
}

export async function writeStarterFiles(targetDirectory, options = {}) {
  const directory = path.resolve(targetDirectory);
  const preset = normalizePreset(options.preset ?? 'web');
  if (!preset) {
    throw new ConfigError(`Unknown init preset. Use one of: ${INIT_PRESETS.join(', ')}`);
  }
  const configPath = path.join(directory, 'wcagate.config.mjs');
  const evidenceDirectory = path.join(directory, 'wcag-audit');
  const evidencePath = path.join(evidenceDirectory, 'manual-evidence.json');
  const nativePath = path.join(evidenceDirectory, 'native-evidence.json');

  if (!options.force && ((await pathExists(configPath)) || (await pathExists(evidencePath)))) {
    throw new ConfigError('Starter files already exist. Use --force to overwrite them.');
  }
  await fs.mkdir(evidenceDirectory, { recursive: true });
  await fs.writeFile(configPath, starterConfigSource({
    preset,
    profile: options.profile ?? 'wcag22-aa',
    projectName: options.projectName ?? 'replace-with-project-name',
    packageManager: options.packageManager ?? detectPackageManager(directory)
  }), 'utf8');
  await fs.writeFile(evidencePath, `${JSON.stringify(starterEvidenceDocument(options.projectName ?? 'replace-with-project-name'), null, 2)}\n`, 'utf8');
  const created = { configPath, evidencePath };
  if (preset === 'native') {
    await fs.writeFile(nativePath, `${JSON.stringify(starterNativeEvidenceDocument(options.projectName ?? 'replace-with-project-name'), null, 2)}\n`, 'utf8');
    created.nativeEvidencePath = nativePath;
  }
  return created;
}
