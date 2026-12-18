/**
 * Orchestration, concurrency queue, snapshot deduplication, and batch/manual icon generation.
 */

import type { NormalizedCodexProvider, RankedCodexCandidate } from "./codexExtract";
import {
  extractFolderName,
  getConfig,
  hasUsableConfig,
  renderPromptTemplate,
  type IconGenConfig,
} from "./config";
import { getIconGenCopy } from "./i18n";
import { generateIconImage, type FetchLike, type GeneratedIconResult } from "./imageProviders";
import {
  buildProjectIconKey,
  collectProjectTargets,
  consumeProjectCreatedMark,
  getLatestProjects,
  hasRepoFavicon,
  isEnhancementsEnabled,
  isProjectSeen,
  lookupProjectIcon,
  markEnvironmentHydrated,
  markProjectsSeen,
  saveProjectIcon,
  setProjectStatus,
  type IconStoreSnapshot,
  type ProjectLike,
} from "./store";

export interface CodexStatusSummary {
  readonly available: boolean;
  readonly providers: readonly NormalizedCodexProvider[];
  readonly selected: RankedCodexCandidate | null;
  readonly candidates?: readonly RankedCodexCandidate[];
}

export interface IconGenToastPayload {
  readonly type: "success" | "error" | "warning" | "info";
  readonly title: string;
  readonly description?: string;
}

export type CodexImageGeneratorFn = (input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly projectOrGroup: ProjectLike | null;
}) => Promise<GeneratedIconResult>;

export type CodexStatusReaderFn = (
  config: IconGenConfig,
  preferredEnvironmentId?: string | null,
) => CodexStatusSummary;

export interface GenerateIconOutcome {
  readonly ok: boolean;
  readonly reason?: string;
  readonly error?: string;
  readonly dataUrl?: string;
  readonly keys?: readonly string[];
}

const MAX_HTTP_CONCURRENCY = 2;
const MAX_CODEX_CONCURRENCY = 1;
const FRESH_PROJECT_WINDOW_MS = 120_000;

interface LaneState {
  readonly limit: number;
  active: number;
  readonly queue: Array<() => void>;
}

const lanes: Record<"codex" | "http", LaneState> = {
  codex: { limit: MAX_CODEX_CONCURRENCY, active: 0, queue: [] },
  http: { limit: MAX_HTTP_CONCURRENCY, active: 0, queue: [] },
};

const inFlightByKey = new Map<string, Promise<GenerateIconOutcome>>();
let toastHandler: ((payload: IconGenToastPayload) => void) | null = null;
let codexImageGenerator: CodexImageGeneratorFn | null = null;
let codexStatusReader: CodexStatusReaderFn | null = null;

export function registerToastHandler(fn: ((payload: IconGenToastPayload) => void) | null): void {
  toastHandler = typeof fn === "function" ? fn : null;
}

export function registerCodexImageGenerator(fn: CodexImageGeneratorFn | null): void {
  codexImageGenerator = typeof fn === "function" ? fn : null;
}

export function registerCodexStatusReader(fn: CodexStatusReaderFn | null): void {
  codexStatusReader = typeof fn === "function" ? fn : null;
}

export function getCodexStatus(
  config: IconGenConfig = getConfig(),
  preferredEnvironmentId: string | null = null,
): CodexStatusSummary {
  if (!codexStatusReader) {
    return { available: false, providers: [], selected: null };
  }
  try {
    return (
      codexStatusReader(config, preferredEnvironmentId) ?? {
        available: false,
        providers: [],
        selected: null,
      }
    );
  } catch {
    return { available: false, providers: [], selected: null };
  }
}

function emitToast(payload: IconGenToastPayload): void {
  if (!toastHandler) return;
  try {
    toastHandler(payload);
  } catch {
    // Ignore toast errors.
  }
}

function enqueueTask<T>(laneName: "codex" | "http", run: () => Promise<T>): Promise<T> {
  const lane = lanes[laneName];
  return new Promise<T>((resolve, reject) => {
    const execute = async () => {
      lane.active += 1;
      try {
        resolve(await run());
      } catch (err) {
        reject(err);
      } finally {
        lane.active -= 1;
        const next = lane.queue.shift();
        if (next) next();
      }
    };

    if (lane.active < lane.limit) {
      void execute();
    } else {
      lane.queue.push(() => {
        void execute();
      });
    }
  });
}

function hasConfiguredCredentials(
  config: IconGenConfig,
  preferredEnvironmentId: string | null = null,
): boolean {
  if (config.protocol === "codex-openai") {
    return Boolean(codexImageGenerator && getCodexStatus(config, preferredEnvironmentId).available);
  }
  return Boolean(
    config.apiKey.trim().length > 0 &&
    config.baseUrl.trim().length > 0 &&
    config.model.trim().length > 0,
  );
}

export function isEligibleProject(project: ProjectLike | null | undefined): project is ProjectLike {
  if (!project || typeof project !== "object") return false;
  if (project.isScratch === true) return false;
  if (project.deletedAt != null) return false;
  if (project.archivedAt != null) return false;
  if (typeof project.environmentId !== "string" || !project.environmentId.trim()) return false;
  if (typeof project.workspaceRoot !== "string" || !project.workspaceRoot.trim()) return false;
  return true;
}

export function shouldAutoGenerateForProject(
  project: ProjectLike | null | undefined,
  config: IconGenConfig = getConfig(),
): boolean {
  if (!isEnhancementsEnabled()) return false;
  if (!config.enabled || !config.autoGenerateOnCreate) return false;
  if (!isEligibleProject(project)) return false;
  const codexAvailable =
    config.protocol === "codex-openai"
      ? Boolean(
          codexImageGenerator && getCodexStatus(config, project.environmentId ?? null).available,
        )
      : false;
  if (!hasUsableConfig(config, { codexAvailable })) return false;
  if (project.projectIcon) return false;
  if (lookupProjectIcon(project)) return false;
  if (!config.overwriteRepoFavicon && (project.faviconPath || hasRepoFavicon(project))) {
    return false;
  }
  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runImageBackend(input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly projectOrGroup: ProjectLike | null;
  readonly fetchImpl?: FetchLike | undefined;
}): Promise<GeneratedIconResult> {
  if (input.config.protocol === "codex-openai") {
    if (!codexImageGenerator) {
      throw new Error("Codex image generator bridge is not ready");
    }
    return codexImageGenerator({
      config: input.config,
      prompt: input.prompt,
      projectOrGroup: input.projectOrGroup,
    });
  }
  return generateIconImage({
    config: input.config,
    prompt: input.prompt,
    fetchImpl: input.fetchImpl,
  });
}

export async function generateProjectIcon(
  projectOrGroup: ProjectLike,
  options: {
    readonly source?: "manual" | "auto" | undefined;
    readonly locale?: string | undefined;
    readonly silent?: boolean | undefined;
    readonly fetchImpl?: FetchLike | undefined;
    readonly configOverride?: Partial<IconGenConfig> | undefined;
  } = {},
): Promise<GenerateIconOutcome> {
  const { source = "manual", locale = "en", silent = false, fetchImpl, configOverride } = options;
  const copy = getIconGenCopy(locale);
  const config: IconGenConfig = configOverride
    ? { ...getConfig(), ...configOverride }
    : getConfig();
  const targets = collectProjectTargets(projectOrGroup);
  if (targets.length === 0) {
    return { ok: false, reason: "no-target" };
  }

  const primaryTarget = targets[0]!;
  const preferredEnvId = primaryTarget.environmentId ?? projectOrGroup.environmentId ?? null;
  if (!hasConfiguredCredentials(config, preferredEnvId)) {
    if (source === "manual" && !silent) {
      const isCodex = config.protocol === "codex-openai";
      emitToast({
        type: "warning",
        title: isCodex ? copy.toastNoCodexTitle : copy.toastNoConfigTitle,
        description: isCodex ? copy.toastNoCodexDesc : copy.toastNoConfigDesc,
      });
    }
    return { ok: false, reason: "missing-config" };
  }

  const primaryKey = primaryTarget.key;
  const existingFlight = inFlightByKey.get(primaryKey);
  if (existingFlight) {
    return existingFlight;
  }

  const projectName =
    projectOrGroup.displayName ||
    projectOrGroup.title ||
    primaryTarget.title ||
    extractFolderName(primaryTarget.workspaceRoot) ||
    "project";
  const workspaceRoot = primaryTarget.workspaceRoot || projectOrGroup.workspaceRoot || "";
  const folderName = extractFolderName(workspaceRoot) || projectName;

  const laneName = config.protocol === "codex-openai" ? "codex" : "http";
  const promise = enqueueTask<GenerateIconOutcome>(laneName, async () => {
    setProjectStatus(targets, { state: "generating" });
    try {
      const prompt = renderPromptTemplate(config.promptTemplate, {
        name: projectName,
        folder: folderName,
        workspaceRoot,
      });
      const result = await runImageBackend({
        config,
        prompt,
        projectOrGroup,
        fetchImpl,
      });
      await saveProjectIcon(targets, {
        dataUrl: result.dataUrl,
        source,
        protocol: config.protocol,
        model: result.model || config.model,
        title: projectName,
      });
      if (!silent) {
        emitToast({
          type: "success",
          title: copy.toastSuccessTitle(projectName),
        });
      }
      return { ok: true, dataUrl: result.dataUrl, keys: targets.map((t) => t.key) };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn("[project-icon-gen] Icon generation failed", {
        projectName,
        protocol: config.protocol,
        error: message,
      });
      setProjectStatus(targets, { state: "error", error: message });
      if (!silent) {
        emitToast({
          type: "error",
          title: copy.toastErrorTitle(projectName),
          description: message,
        });
      }
      return { ok: false, reason: "error", error: message };
    } finally {
      for (const target of targets) {
        inFlightByKey.delete(target.key);
      }
    }
  });

  for (const target of targets) {
    inFlightByKey.set(target.key, promise);
  }
  return promise;
}

function parseTimestampMs(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Date.parse(value);
  if (value && typeof value === "object" && "epochMillis" in value) {
    const ms = (value as { epochMillis?: unknown }).epochMillis;
    if (typeof ms === "number") return ms;
  }
  return Number.NaN;
}

export async function handleProjectsSnapshot(
  projects: ReadonlyArray<ProjectLike>,
  options: {
    readonly now?: number | undefined;
    readonly repoFaviconDelayMs?: number | undefined;
    readonly fetchImpl?: FetchLike | undefined;
    readonly locale?: string | undefined;
  } = {},
): Promise<GenerateIconOutcome[]> {
  if (!Array.isArray(projects) || projects.length === 0) {
    return [];
  }

  const { now = Date.now(), repoFaviconDelayMs = 1200, fetchImpl, locale = "en" } = options;
  const config = getConfig();
  const seenKeysToPersist: string[] = [];
  const candidates: Array<{ readonly project: ProjectLike; readonly key: string }> = [];
  const envIds = new Set<string>();

  for (const project of projects) {
    if (!isEligibleProject(project)) continue;
    if (project.environmentId) envIds.add(project.environmentId);
    const key = buildProjectIconKey(project);
    if (!key) continue;

    const wasMarkedCreated = consumeProjectCreatedMark(project, now);
    const createdAtMs = parseTimestampMs(project.createdAt);
    const isFresh =
      Number.isFinite(createdAtMs) &&
      now - createdAtMs <= FRESH_PROJECT_WINDOW_MS &&
      now - createdAtMs >= -30_000;
    const alreadySeen = isProjectSeen(key);

    if (!alreadySeen) {
      seenKeysToPersist.push(key);
    }

    if (wasMarkedCreated || (!alreadySeen && isFresh)) {
      candidates.push({ project, key });
    }
  }

  if (seenKeysToPersist.length > 0) {
    markProjectsSeen(seenKeysToPersist);
  }
  for (const envId of envIds) {
    markEnvironmentHydrated(envId);
  }

  const codexAvailable =
    config.protocol === "codex-openai"
      ? Boolean(codexImageGenerator && getCodexStatus(config).available)
      : false;

  if (
    candidates.length === 0 ||
    !isEnhancementsEnabled() ||
    !config.enabled ||
    !config.autoGenerateOnCreate ||
    !hasUsableConfig(config, { codexAvailable })
  ) {
    return [];
  }

  const jobs = candidates.map(async ({ project, key }): Promise<GenerateIconOutcome> => {
    const currentConfig = getConfig();
    if (!currentConfig.overwriteRepoFavicon && repoFaviconDelayMs > 0) {
      await sleep(repoFaviconDelayMs);
    }
    const latestMatch =
      getLatestProjects().find((item) => buildProjectIconKey(item) === key) ?? project;
    if (!shouldAutoGenerateForProject(latestMatch, getConfig())) {
      return { ok: false, reason: "skipped" };
    }
    return generateProjectIcon(latestMatch, {
      source: "auto",
      locale,
      silent: true,
      fetchImpl,
    });
  });

  return Promise.all(jobs);
}

export function getMissingIconProjects(
  projects: ReadonlyArray<ProjectLike>,
  config: IconGenConfig = getConfig(),
  snapshot?: IconStoreSnapshot,
): ProjectLike[] {
  if (!Array.isArray(projects)) return [];
  const uniqueByKey = new Map<string, ProjectLike>();
  for (const project of projects) {
    if (!isEligibleProject(project)) continue;
    if (project.projectIcon) continue;
    if (lookupProjectIcon(project, [], snapshot)) continue;
    if (!config.overwriteRepoFavicon && (project.faviconPath || hasRepoFavicon(project))) {
      continue;
    }
    const key = buildProjectIconKey(project);
    if (!key || uniqueByKey.has(key)) continue;
    uniqueByKey.set(key, project);
  }
  return Array.from(uniqueByKey.values());
}

export async function generateMissingProjectIcons(
  projects: ReadonlyArray<ProjectLike>,
  options: {
    readonly locale?: string | undefined;
    readonly onProgress?:
      | ((progress: {
          readonly completed: number;
          readonly total: number;
          readonly succeeded: number;
          readonly failed: number;
        }) => void)
      | undefined;
    readonly fetchImpl?: FetchLike | undefined;
  } = {},
): Promise<{
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly reason?: string;
  readonly failures?: ReadonlyArray<{ readonly name: string; readonly error: string }>;
}> {
  const { locale = "en", onProgress, fetchImpl } = options;
  const copy = getIconGenCopy(locale);
  const config = getConfig();
  if (!hasConfiguredCredentials(config)) {
    const isCodex = config.protocol === "codex-openai";
    emitToast({
      type: "warning",
      title: isCodex ? copy.toastNoCodexTitle : copy.toastNoConfigTitle,
      description: isCodex ? copy.toastNoCodexDesc : copy.toastNoConfigDesc,
    });
    return { total: 0, succeeded: 0, failed: 0, reason: "missing-config" };
  }

  const missing = getMissingIconProjects(projects, config);
  const total = missing.length;
  if (total === 0) {
    emitToast({
      type: "info",
      title: copy.batchNone,
    });
    return { total: 0, succeeded: 0, failed: 0 };
  }

  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  const failures: Array<{ readonly name: string; readonly error: string }> = [];
  onProgress?.({ completed, total, succeeded, failed });

  await Promise.all(
    missing.map(async (project) => {
      const res = await generateProjectIcon(project, {
        source: "manual",
        locale,
        silent: true,
        fetchImpl,
      });
      completed += 1;
      if (res.ok) {
        succeeded += 1;
      } else {
        failed += 1;
        const name = project.title || extractFolderName(project.workspaceRoot) || "project";
        failures.push({ name, error: res.error || res.reason || "unknown" });
      }
      onProgress?.({ completed, total, succeeded, failed });
    }),
  );

  emitToast({
    type: failed > 0 ? "warning" : "success",
    title: copy.batchDone(succeeded, failed),
    ...(failures.length > 0 ? { description: copy.batchErrorSummary(failures) } : {}),
  });
  return { total, succeeded, failed, failures };
}

export async function testGenerateIcon(
  sampleName = "your-code",
  options: {
    readonly configOverride?: Partial<IconGenConfig> | undefined;
    readonly fetchImpl?: FetchLike | undefined;
    readonly projectOrGroup?: ProjectLike | null | undefined;
  } = {},
): Promise<{ readonly dataUrl: string; readonly mimeType: string; readonly elapsedMs: number }> {
  const { configOverride, fetchImpl, projectOrGroup = null } = options;
  const config: IconGenConfig = configOverride
    ? { ...getConfig(), ...configOverride }
    : getConfig();
  const startedAt = Date.now();
  const prompt = renderPromptTemplate(config.promptTemplate, {
    name: sampleName,
    folder: sampleName,
  });
  const result = await runImageBackend({
    config,
    prompt,
    projectOrGroup,
    fetchImpl,
  });
  return {
    dataUrl: result.dataUrl,
    mimeType: result.mimeType,
    elapsedMs: Math.max(1, Date.now() - startedAt),
  };
}

export function resetGeneratorForTests(): void {
  for (const lane of Object.values(lanes)) {
    lane.queue.length = 0;
    lane.active = 0;
  }
  inFlightByKey.clear();
  toastHandler = null;
  codexImageGenerator = null;
  codexStatusReader = null;
}
