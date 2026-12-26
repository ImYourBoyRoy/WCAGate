export type Outcome = 'passed' | 'failed' | 'inapplicable' | 'cantTell' | 'untested' | 'executionError';
export type Severity = 'critical' | 'serious' | 'moderate' | 'minor' | 'advisory';
export type Confidence = 'high' | 'medium' | 'low';
export type AutomationLevel = 'automatic' | 'semi-automatic' | 'manual';
export type StandardMappingKind = 'conformance' | 'secondary' | 'policy';

export interface StandardMapping {
  document: string;
  requirement: string;
  level?: string;
  mapping?: StandardMappingKind;
}

export interface FindingTarget {
  project?: string;
  adapter?: string;
  routeOrScene?: string;
  state?: string;
  selectorOrNode?: string | string[];
  file?: string;
  line?: number;
  column?: number;
  sourceHint?: string;
  sourceMatch?: string;
  sourceKind?: string;
}

export interface RawFinding {
  ruleId: string;
  ruleVersion?: string;
  title: string;
  description?: string;
  outcome: Outcome;
  severity: Severity;
  confidence?: Confidence;
  automation?: AutomationLevel;
  target?: FindingTarget;
  standards?: StandardMapping[];
  evidence?: unknown;
  remediation?: string;
  helpUrl?: string;
  tags?: string[];
  fingerprint?: string;
}

export interface Finding extends Omit<RawFinding, 'target' | 'confidence' | 'automation' | 'standards' | 'tags'> {
  runId: string;
  target: Required<Pick<FindingTarget, 'project' | 'adapter'>> & FindingTarget;
  confidence: Confidence;
  automation: AutomationLevel;
  standards: StandardMapping[];
  tags: string[];
  fingerprint: string;
  suppressed: boolean;
  outOfScope?: boolean;
  /** True when a --baseline file already knows this finding; it stays visible but does not block the gate. */
  baselined?: boolean;
  suppression?: AppliedSuppression;
}

export interface Suppression {
  fingerprint?: string;
  ruleId?: string;
  adapter?: string;
  routeOrScene?: string;
  state?: string;
  justification: string;
  owner: string;
  ticket: string;
  createdAt: string;
  expiresAt: string;
  outcomes?: Array<'failed' | 'cantTell'>;
}

export type AppliedSuppression = Pick<Suppression, 'justification' | 'owner' | 'ticket' | 'createdAt' | 'expiresAt' | 'outcomes'>;

export interface AdapterResult {
  findings: RawFinding[];
  surfaceCount: number;
  metadata?: Record<string, unknown>;
}

export interface AdapterContext {
  runId: string;
  now: Date;
  projectName: string;
  projectRoot: string;
  outputDirectory: string;
  adapterName: string;
  profile: string;
  metadata: Record<string, unknown>;
  importModule?: (specifier: string) => Promise<unknown>;
  modules?: Record<string, unknown>;
  /** Parsed baseline (see readBaseline). Known findings stay visible but stop blocking the gate. */
  baseline?: { file: string; document: BaselineDocument };
  /** The previous run (see readPreviousRun); the report marks findings absent from it as new. */
  previous?: AccessibilityRun | null;
  /** 'verbose' keeps the per-finding console listing; default is the grouped agent view. */
  consoleStyle?: 'agent' | 'verbose';
}

export interface BaselineEntry {
  key: string;
  ruleId: string;
  outcome?: string;
  severity?: string;
  location?: string;
}

export interface BaselineDocument {
  schemaVersion: 1;
  createdAt?: string;
  project?: string;
  profile?: string;
  entries: BaselineEntry[];
}

export interface BaselineSummary {
  file: string;
  createdAt?: string;
  known: number;
  new: number;
  fixed: number;
  newFindings: Array<{ ruleId: string; severity: string; outcome: string; fingerprint: string }>;
  fixedEntries: Array<{ key: string; ruleId: string; location?: string }>;
}

export type AdapterRunner<Config extends object = Record<string, unknown>> = (
  config: Config,
  context: AdapterContext
) => Promise<AdapterResult>;

interface AdapterBase {
  id?: string;
  required?: boolean;
}

export interface ManualEvidenceAdapterConfig extends AdapterBase {
  type: 'manual-evidence';
  file: string;
  allowProjectMismatch?: boolean;
}

export interface NativeEvidenceAdapterConfig extends AdapterBase {
  type: 'native-evidence';
  file?: string;
  files?: string[];
}

export interface CommandEvidenceAdapterConfig extends AdapterBase {
  type: 'command-evidence';
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  maxOutputBytes?: number;
  outputFile?: string;
  captureStderr?: boolean;
}

export interface ModuleAdapterConfig extends AdapterBase {
  type: 'module';
  module: string;
  options?: Record<string, unknown>;
}

export interface SvelteAdapterConfig extends AdapterBase {
  type: 'svelte';
  include?: string[];
  ignoreNames?: string[];
  maxFiles?: number;
  allowEmpty?: boolean;
  compilerOptions?: Record<string, unknown>;
}

export type PlaywrightStep =
  | ((page: unknown) => void | Promise<void>)
  | { action: 'click' | 'check' | 'uncheck'; selector: string; options?: Record<string, unknown> }
  | { action: 'fill'; selector: string; value?: unknown; options?: Record<string, unknown> }
  | { action: 'press'; selector: string; key: string; options?: Record<string, unknown> }
  | { action: 'selectOption'; selector: string; value: unknown; options?: Record<string, unknown> }
  | { action: 'waitFor' | 'expectVisible'; selector: string; state?: string; options?: Record<string, unknown> }
  | { action: 'waitForURL'; url: string | RegExp; options?: Record<string, unknown> }
  | { action: 'waitForTimeout'; milliseconds: number }
  | { action: 'setViewport'; width: number; height: number }
  /** Opens every matching `<details>` (default: all on the page), nested ones included. */
  | { action: 'openDetails'; selector?: string; options?: { timeout?: number } };

export interface TargetSizeProbeConfig {
  enabled: boolean;
  minimum?: number;
  selector?: string;
  ignoreSelector?: string;
  severity?: Severity;
}

export interface FocusIndicatorProbeConfig {
  enabled: boolean;
  maxTabs?: number;
  severity?: Severity;
}

export interface ContrastResolutionConfig {
  /** Default true. Set false to leave axe color-contrast incompletes as cantTell. */
  enabled?: boolean;
  maxNodes?: number;
  /** At most this share of sampled pixels may fail for a pass (default 0.02). */
  passShare?: number;
  /** At least this share of sampled pixels must fail for a failure (default 0.5). */
  failShare?: number;
}

export interface ReflowProbeConfig {
  enabled: boolean;
  width?: number;
  height?: number;
  tolerance?: number;
  settleMs?: number;
  ignoreSelector?: string;
  severity?: Severity;
}

export interface TextSpacingProbeConfig {
  enabled: boolean;
  css?: string;
  ignoreSelector?: string;
  severity?: Severity;
}

export interface RuntimeProbeConfig {
  targetSizeEnhanced?: TargetSizeProbeConfig;
  focusIndicatorReview?: FocusIndicatorProbeConfig;
  contrastResolution?: ContrastResolutionConfig;
  reflow?: ReflowProbeConfig;
  textSpacing?: TextSpacingProbeConfig;
}

export type ViewportPreset = 'mobile' | 'tablet' | 'desktop';
export type ViewportConfig = ViewportPreset | { name?: string; width: number; height: number };

export interface SettleConfig {
  enabled?: boolean;
  /** Scroll the whole page once to trigger reveal-on-scroll and lazy content (default true). */
  scroll?: boolean;
  /** Budget for the whole settle step in ms (default 4000). */
  timeoutMs?: number;
}

export interface ScenarioMatrixConfig {
  colorSchemes?: Array<'light' | 'dark'>;
  viewports?: ViewportConfig[];
}

export interface PlaywrightScenarioConfig {
  name: string;
  path?: string;
  url?: string;
  waitUntil?: string;
  timeoutMs?: number;
  setup?: (page: unknown, context: AdapterContext) => void | Promise<void>;
  teardown?: (page: unknown, context: AdapterContext) => void | Promise<void>;
  steps?: PlaywrightStep[];
  runOnly?: string[];
  include?: string[];
  exclude?: string[];
  axeOptions?: Record<string, unknown>;
  probes?: RuntimeProbeConfig;
  screenshotOnFinding?: boolean;
  colorScheme?: 'light' | 'dark';
  viewport?: ViewportConfig;
  reducedMotion?: 'reduce' | 'no-preference';
  forcedColors?: 'active' | 'none';
  /** Expected HTTP status (default: any status below 400). A route returning something else is an executionError. */
  expectStatus?: number | number[];
  settle?: false | SettleConfig;
}

/** An extra audited state of a page. Same shape and rules as a configured scenario; names must be unique. */
export type PlaywrightState = PlaywrightScenarioConfig;

export interface ManagedWebServerConfig {
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  url?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  maxOutputBytes?: number;
  reuseExistingServer?: boolean;
}

export interface PlaywrightAxeAdapterConfig extends AdapterBase {
  type: 'playwright-axe';
  baseURL?: string;
  browser?: 'chromium' | 'firefox' | 'webkit';
  scenarios: PlaywrightScenarioConfig[];
  timeoutMs?: number;
  launchOptions?: Record<string, unknown>;
  contextOptions?: Record<string, unknown>;
  webServer?: ManagedWebServerConfig;
  runOnly?: string[];
  include?: string[];
  exclude?: string[];
  axeOptions?: Record<string, unknown>;
  probes?: RuntimeProbeConfig;
  screenshotOnFinding?: boolean;
  /** Expand every scenario across color schemes and viewports. */
  matrix?: ScenarioMatrixConfig;
  /** Scenarios audited in parallel (default: min(6, CPUs - 1)). Use 1 to run them one at a time. */
  concurrency?: number;
  /** Wait for load, fonts, a scroll pass, and finite animations before auditing (default on). `false` disables. */
  settle?: false | SettleConfig;
}

export type AdapterConfig =
  | ManualEvidenceAdapterConfig
  | NativeEvidenceAdapterConfig
  | CommandEvidenceAdapterConfig
  | ModuleAdapterConfig
  | SvelteAdapterConfig
  | PlaywrightAxeAdapterConfig;

export interface ConsoleReporterConfig {
  type: 'console';
  /** style: 'agent' (default, grouped and token-lean) or 'verbose' (per-finding listing). */
  options?: { style?: 'agent' | 'verbose' } & Record<string, unknown>;
}

export interface FileReporterConfig {
  type: 'json' | 'sarif' | 'junit' | 'html' | 'markdown' | 'results' | 'dashboard' | 'agent';
  file: string;
  options?: Record<string, unknown>;
}

export type ReporterConfig = ConsoleReporterConfig | FileReporterConfig;

export interface GateConfig {
  failOnSeverities?: Severity[];
  failOnOutcomes?: Outcome[];
  unresolvedOutcomes?: Outcome[];
  unresolvedEvidence?: 'error' | 'ignore';
  executionErrors?: 'error' | 'ignore';
  requireApplicableSurface?: boolean;
}

export interface ToolkitConfig {
  schemaVersion: 1;
  project: {
    name: string;
    root?: string;
    commit?: string | null;
  };
  profile?: 'wcag22-a' | 'wcag22-aa' | 'wcag22-aaa';
  adapters: AdapterConfig[];
  gate?: GateConfig;
  reporters?: ReporterConfig[];
  suppressions?: Suppression[];
  outputDirectory?: string;
  metadata?: Record<string, unknown>;
}

export interface NormalizedToolkitConfig extends Omit<ToolkitConfig, 'project' | 'adapters' | 'gate' | 'reporters' | 'suppressions' | 'outputDirectory' | 'metadata' | 'profile'> {
  project: { name: string; root: string; commit: string | null };
  profile: string;
  adapters: Array<AdapterConfig & { id: string; required: boolean }>;
  gate: Required<GateConfig>;
  reporters: ReporterConfig[];
  suppressions: Suppression[];
  outputDirectory: string;
  metadata: Record<string, unknown>;
  configPath: string | null;
}

export interface GateResult {
  passed: boolean;
  exitCode: 0 | 1 | 2 | 3;
  reason: 'passed' | 'blockingFindings' | 'executionError' | 'noApplicableSurface' | 'unresolvedEvidence';
  blockingFingerprints: string[];
}

export interface AdapterRun {
  id: string;
  type: AdapterConfig['type'];
  required: boolean;
  status: 'completed' | 'skipped' | 'failed';
  surfaceCount: number;
  findingCount: number;
  durationMs: number;
  metadata: Record<string, unknown>;
}

export interface AccessibilitySummary {
  total: number;
  outcomes: Record<Outcome, number>;
  severities: Record<Severity, number>;
  suppressed: number;
  active: number;
}

export interface AccessibilityScorecard {
  profile: string;
  label: string;
  level: 'A' | 'AA' | 'AAA';
  inScope: number;
  outOfScope: number;
  conclusive: number;
  unresolved: number;
  blocking: number;
  completenessPercent: number | null;
  disclaimer: string;
}

export interface AccessibilityRun {
  schemaVersion: '1.0.0';
  id: string;
  toolkit: { name: string; version: string };
  project: { name: string; root: string; commit: string | null };
  profile: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  outputDirectory: string;
  surfaceCount: number;
  adapters: AdapterRun[];
  findings: Finding[];
  summary: AccessibilitySummary;
  scorecard: AccessibilityScorecard;
  gate: GateResult;
  baseline?: BaselineSummary;
  /** Comparison with the previous latest.json: counts of new, fixed, and unchanged findings. */
  sinceLastRun?: { new: number; fixed: number; unchanged: number; previousRunId?: string };
  metadata: Record<string, unknown>;
  reportFiles: string[];
  resultsUrl?: string;
  dashboardUrl?: string;
}

export interface WritableLike {
  write(chunk: string): unknown;
}

export interface RunOptions {
  cwd?: string;
  configIsNormalized?: boolean;
  now?: Date;
  runId?: string;
  quiet?: boolean;
  color?: boolean;
  stream?: WritableLike;
  adapters?: Record<string, AdapterRunner>;
  importModule?: (specifier: string) => Promise<unknown>;
  modules?: Record<string, unknown>;
}

export const TOOLKIT_NAME: string;
export const PACKAGE_NAME: string;
export const TOOLKIT_VERSION: string;
export const CONFIG_SCHEMA_VERSION: 1;
export const EVIDENCE_SCHEMA_VERSION: 1;
export const NATIVE_EVIDENCE_SCHEMA_VERSION: 1;
export const RUN_SCHEMA_VERSION: '1.0.0';
export const OUTCOMES: readonly Outcome[];
export const SEVERITIES: readonly Severity[];
export const EXIT_CODES: Readonly<{ PASS: 0; BLOCKING_FINDINGS: 1; EXECUTION_ERROR: 2; UNRESOLVED_EVIDENCE: 3 }>;

export function findConfig(startDirectory?: string): Promise<string | null>;
export function loadConfig(configPath: string, options?: { cwd?: string }): Promise<NormalizedToolkitConfig>;
export function normalizeConfig(config: ToolkitConfig, options?: { cwd?: string; configPath?: string }): NormalizedToolkitConfig;
export function validateConfig(config: unknown): string[];
export function writeStarterFiles(targetDirectory: string, options?: { force?: boolean; preset?: 'web' | 'astro' | 'static' | 'tauri' | 'native'; profile?: 'wcag22-a' | 'wcag22-aa' | 'wcag22-aaa'; projectName?: string }): Promise<{ configPath: string; evidencePath: string; nativeEvidencePath?: string }>;
export function runAccessibility(config: ToolkitConfig | NormalizedToolkitConfig, options?: RunOptions): Promise<AccessibilityRun>;
export function evaluateGate(run: AccessibilityRun, gate: Required<GateConfig>): GateResult;
export function normalizeFinding(input: RawFinding, context: { runId: string; projectName: string; adapterName: string }): Finding;
export function createFindingFingerprint(input: RawFinding, context: { projectName: string; adapterName: string }): string;
export function summarizeFindings(findings: Finding[]): AccessibilitySummary;
export function summarizeForAgent(run: AccessibilityRun, options?: { limit?: number }): {
  exitCode?: 0 | 1 | 2 | 3;
  reason?: GateResult['reason'];
  passed: boolean;
  profile: string;
  surfaceCount: number;
  summary?: AccessibilitySummary;
  scorecard?: AccessibilityScorecard;
  outputDirectory: string;
  reportFiles?: string[];
  blocking: Array<{ ruleId: string; title: string; outcome: Outcome; severity: Severity; file?: string; line?: number; location?: string; remediation?: string }>;
  blockingOmitted: number;
  unresolved: Array<{ ruleId: string; title: string; outcome: Outcome; severity: Severity; file?: string; line?: number; location?: string; remediation?: string }>;
  unresolvedOmitted: number;
  tellTheUser: string;
};
export function applySuppressions(findings: Finding[], suppressions?: Suppression[], now?: Date): { findings: Finding[]; expired: Suppression[]; invalid: Array<{ suppression: unknown; problem: string }> };
export function validateSuppression(value: unknown, now?: Date): string | null;
export function getBuiltinAdapters(): Record<string, AdapterRunner>;
export function getBuiltinRules(): Array<Record<string, unknown>>;
export function findBuiltinRule(ruleId: string): Record<string, unknown> | null;
export function renderHtmlReport(run: AccessibilityRun): string;
export function renderJsonReport(run: AccessibilityRun, options?: { compact?: boolean }): string;
export function renderJunitReport(run: AccessibilityRun): string;
export function renderMarkdownReport(run: AccessibilityRun): string;
export function renderSarifReport(run: AccessibilityRun): string;
export function renderDashboardReport(run: AccessibilityRun): string;
export function renderResultsReport(run: AccessibilityRun): string;
export function startResultsServer(options: { directory: string; port?: number }): Promise<{
  url: string;
  port: number;
  directory: string;
  server: { close(callback?: (error?: Error) => void): void };
}>;
export function startDashboardServer(options: { directory: string; port?: number }): Promise<{
  url: string;
  port: number;
  directory: string;
  server: { close(callback?: (error?: Error) => void): void };
}>;
export function formatResultsOpenLine(url: string): string;
export function formatDashboardOpenLine(url: string): string;
export function shouldServeResults(options?: { serve?: boolean; noServe?: boolean; env?: Record<string, string | undefined> }): boolean;
export function shouldServeDashboard(options?: { serve?: boolean; noServe?: boolean; env?: Record<string, string | undefined> }): boolean;
export function applyRunOverrides(config: NormalizedToolkitConfig, overlays?: { baseUrl?: string; routes?: string | string[]; colorSchemes?: string | string[]; viewports?: string | string[]; states?: PlaywrightState[]; concurrency?: number | string }): NormalizedToolkitConfig;
/** Problems in a states list, using the rules of config scenarios; [] when valid. */
export function validateStates(states: unknown): string[];
/** Reads a --states JSON file (an array, or an object with `states`). Contents are validated by applyRunOverrides. */
export function readStatesFile(file: string): Promise<PlaywrightState[]>;
export function firstBaseUrl(config: { adapters?: Array<{ type: string; baseURL?: string }> }): string | null;
export function createBaseline(run: AccessibilityRun, now?: Date): BaselineDocument;
export function readPreviousRun(file: string): Promise<AccessibilityRun | null>;
export function compareWithPrevious(findings: Finding[], previous: AccessibilityRun | null, projectName?: string): { previousRunId?: string; new: number; fixed: number; unchanged: number } | null;
export function renderAgentReport(run: AccessibilityRun, options?: { maxGroups?: number; maxElements?: number; maxRoutes?: number }): string;
export function agentSummary(run: AccessibilityRun, options?: { maxGroups?: number; maxElements?: number; maxRoutes?: number }): Record<string, unknown>;
export function groupDetail(run: AccessibilityRun, groupId: string): Record<string, unknown>;
export function groupFindings(run: AccessibilityRun): { groups: Array<Record<string, unknown>>; routeCount: number; variantCount: number; measuredPasses: number; totals: { findings: number; groups: number } };
export function readBaseline(file: string): Promise<BaselineDocument>;
export function writeBaseline(file: string, baseline: BaselineDocument): Promise<void>;
export function applyBaseline(findings: Finding[], baseline: BaselineDocument, file: string): BaselineSummary;
export function baselineKey(finding: Pick<Finding, 'ruleId' | 'title' | 'target'>): string;
export function routesFromSitemap(options: { baseUrl: string; source?: string; limit?: number; fetchImpl?: typeof fetch }): Promise<{ routes: string[]; source: string; truncated: boolean; skippedCrossOrigin: number }>;
export function expandScenarioMatrix<T extends { name: string }>(scenarios: T[], matrix?: ScenarioMatrixConfig): T[];
export const VIEWPORT_PRESETS: Readonly<Record<ViewportPreset, { width: number; height: number }>>;
export function contrastRatio(a: ArrayLike<number>, b: ArrayLike<number>): number;
export function requiredRatio(input: { sizePx: number; weight?: string | number; level?: 'AA' | 'AAA' }): number;
export function suggestForeground(foreground: ArrayLike<number>, background: ArrayLike<number>, need: number): { color: string; ratio: number } | null;
export function configUsesPlaywright(config: { adapters?: Array<{ type: string }> }): boolean;
export function diagnoseEnvironment(options?: {
  config?: NormalizedToolkitConfig | { adapters?: Array<{ type: string; id?: string; command?: string; required?: boolean; allowEmpty?: boolean }> };
  projectRoot?: string;
  packageRoot?: string;
  env?: Record<string, string | undefined>;
  autoInstallPlaywright?: boolean;
  nodeVersion?: string;
}): Promise<{
  ok: boolean;
  exitCode: 0 | 2;
  checks: Array<{ id: string; ok: boolean; required: boolean; detail: string; fix: string }>;
  blocking: Array<{ id: string; ok: boolean; required: boolean; detail: string; fix: string }>;
}>;
export function formatDoctorReport(diagnosis: { ok: boolean; checks: Array<{ id: string; ok: boolean; required: boolean; detail: string; fix: string }> }, options?: { json?: boolean }): string;
export const DEFAULT_PROFILE: 'wcag22-aa';
export const KNOWN_PROFILES: readonly ['wcag22-a', 'wcag22-aa', 'wcag22-aaa'];
export function parseProfile(value: unknown): { id: string; document: string; level: 'A' | 'AA' | 'AAA'; label: string } | null;
export function isFindingInScope(finding: { standards?: StandardMapping[]; tags?: string[] }, profileId?: string): boolean;
export function buildScorecard(findings: Finding[], profileId?: string): AccessibilityScorecard;
export function annotateScope<T extends { tags?: string[] }>(findings: T[], profileId?: string): Array<T & { outOfScope: boolean }>;

