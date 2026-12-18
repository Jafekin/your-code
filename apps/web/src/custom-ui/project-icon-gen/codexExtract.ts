/**
 * Pure helpers for Codex provider discovery across linked environments, model &
 * reasoning-effort selection, multi-turn projection completion/image extraction, thread
 * cleanup retries, and orphan sweeping. Zero T3 runtime dependencies (unit-testable).
 */

export const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "failed",
  "cancelled",
  "interrupted",
  "rolled_back",
]);

export const ACTIVE_THREAD_STATUSES = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

/**
 * Prefer flagship `gpt-6.3-astra` with explicit `reasoningEffort: "low"` (reliable direct
 * `tools.image_gen__imagegen` invocation without hallucinating unrelated MCP/subagent tools),
 * then fall back to other Codex models.
 */
export const CODEX_PREFERRED_MODELS = [
  "gpt-6.3-astra",
  "gpt-5.4",
  "gpt-5.3-codex",
  "gpt-6.2-sol",
  "gpt-6.1-terra",
  "gpt-5.2",
  "gpt-5",
  "gpt-6-luna",
] as const;

const FAST_REASONING_EFFORT_ORDER = ["minimal", "low", "none"] as const;

export interface NormalizedCodexProvider {
  readonly environmentId: string;
  readonly environmentLabel: string;
  readonly connectionPhase: string;
  readonly instanceId: string;
  readonly targetKey: string;
  readonly displayName: string;
  readonly status: string;
  readonly models: readonly string[];
  readonly modelReasoningValues: Readonly<Record<string, readonly string[]>>;
}

export interface CodexModelOption {
  readonly id: string;
  readonly value: string;
}

export interface RankedCodexCandidate {
  readonly provider: NormalizedCodexProvider;
  readonly model: string;
  readonly options: readonly CodexModelOption[];
}

export type ImageCandidate =
  | { readonly kind: "data-url"; readonly dataUrl: string }
  | { readonly kind: "tool-output-image"; readonly resource: Record<string, unknown> }
  | { readonly kind: "attachment"; readonly resource: Record<string, unknown> }
  | { readonly kind: "media-file"; readonly path: string }
  | { readonly kind: "workspace-file"; readonly path: string }
  | { readonly kind: "remote-url"; readonly url: string };

export interface ProjectionTerminalState {
  readonly done: boolean;
  readonly failed: boolean;
  readonly errorMessage: string | null;
  readonly runId: string | null;
}

export interface CommandResultLike {
  readonly _tag?: string;
  readonly cause?: unknown;
  readonly error?: unknown;
  readonly value?: unknown;
}

export interface ThreadCleanupOutcome {
  readonly deleted: boolean;
  readonly archived: boolean;
  readonly attempts: number;
  readonly error: string | null;
}

export interface OrphanedInternalThread {
  readonly environmentId: string;
  readonly threadId: string;
  readonly needsInterrupt: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractModelId(modelEntry: unknown): string {
  if (typeof modelEntry === "string") return modelEntry.trim();
  const obj = asRecord(modelEntry);
  if (obj) {
    const candidate = obj.slug ?? obj.id ?? "";
    return typeof candidate === "string" ? candidate.trim() : "";
  }
  return "";
}

function extractReasoningOptionValues(modelEntry: unknown): string[] | null {
  const obj = asRecord(modelEntry);
  if (!obj) return null;
  const capabilities = asRecord(obj.capabilities);
  const descriptors = capabilities?.optionDescriptors ?? obj.options ?? obj.optionDescriptors;
  if (!Array.isArray(descriptors)) return null;
  const effortDesc = descriptors.find((entry) => {
    const rec = asRecord(entry);
    return rec && (rec.id === "reasoningEffort" || rec.id === "reasoning_effort");
  });
  const effortObj = asRecord(effortDesc);
  if (!effortObj) return null;
  const rawValues = effortObj.values ?? effortObj.options;
  if (!Array.isArray(rawValues)) return null;
  return rawValues
    .map((v) => {
      if (typeof v === "string") return v;
      const rec = asRecord(v);
      return typeof rec?.value === "string" ? rec.value : "";
    })
    .filter(Boolean);
}

/**
 * Normalizes Codex providers from either `environmentPresentations.presentationsWithProvidersAtom`
 * (linked environments + connection state) or a plain `environmentId -> providers[]` map.
 */
export function normalizeCodexProviders(sourceMap: unknown): NormalizedCodexProvider[] {
  if (!sourceMap) return [];
  const entries: Array<[string, unknown]> =
    sourceMap instanceof Map
      ? Array.from(sourceMap.entries()).map(([k, v]) => [String(k), v])
      : Array.isArray(sourceMap)
        ? (sourceMap as Array<[string, unknown]>)
        : typeof sourceMap === "object"
          ? Object.entries(sourceMap as Record<string, unknown>)
          : [];

  const result: NormalizedCodexProvider[] = [];
  for (const [environmentId, rawValue] of entries) {
    if (!environmentId || !rawValue) continue;

    let providerList: unknown[] | null = null;
    let environmentLabel = environmentId;
    let connectionPhase = "connected";

    const rawObj = asRecord(rawValue);
    if (rawObj && ("serverConfig" in rawObj || "connection" in rawObj || "entry" in rawObj)) {
      const entry = asRecord(rawObj.entry);
      if (entry?.enabled === false) continue;
      const connection = asRecord(rawObj.connection);
      connectionPhase = typeof connection?.phase === "string" ? connection.phase : "connected";
      if (connectionPhase !== "connected") continue;
      const target = asRecord(entry?.target);
      if (typeof target?.label === "string" && target.label.trim()) {
        environmentLabel = target.label.trim();
      }
      const serverConfig = asRecord(rawObj.serverConfig);
      providerList = Array.isArray(serverConfig?.providers) ? serverConfig.providers : [];
    } else if (Array.isArray(rawValue)) {
      providerList = rawValue;
    }

    if (!Array.isArray(providerList)) continue;

    for (const rawProvider of providerList) {
      const p = asRecord(rawProvider);
      if (!p) continue;
      const isCodex = p.driver === "codex" || p.driverKind === "codex";
      if (!isCodex) continue;
      if (p.enabled === false) continue;
      if (p.availability === "unavailable") continue;
      if (p.status === "error" || p.status === "disabled") continue;

      const instanceId =
        typeof p.instanceId === "string" && p.instanceId.trim() ? p.instanceId.trim() : "codex";
      const rawModels = Array.isArray(p.models) ? p.models : [];
      const models: string[] = [];
      const modelReasoningValues: Record<string, string[]> = {};
      const seenModels = new Set<string>();
      for (const entry of rawModels) {
        const id = extractModelId(entry);
        if (!id || seenModels.has(id)) continue;
        seenModels.add(id);
        models.push(id);
        const effValues = extractReasoningOptionValues(entry);
        if (effValues && effValues.length > 0) {
          modelReasoningValues[id] = effValues;
        }
      }

      const displayName =
        (typeof p.displayName === "string" && p.displayName.trim()) ||
        (typeof p.label === "string" && p.label.trim()) ||
        instanceId ||
        "Codex";

      result.push({
        environmentId,
        environmentLabel,
        connectionPhase,
        instanceId,
        targetKey: `${environmentId}::${instanceId}`,
        displayName,
        status: typeof p.status === "string" && p.status ? p.status : "ready",
        models,
        modelReasoningValues,
      });
    }
  }
  return result;
}

function resolveModelForProvider(
  provider: NormalizedCodexProvider,
  modelOverride: string | null | undefined,
): string {
  const trimmedModel = typeof modelOverride === "string" ? modelOverride.trim() : "";
  if (trimmedModel && trimmedModel.toLowerCase() !== "auto") {
    return trimmedModel;
  }
  return (
    CODEX_PREFERRED_MODELS.find((m) => provider.models.includes(m)) ??
    provider.models[0] ??
    "gpt-5.4"
  );
}

/**
 * Picks minimal/low `reasoningEffort` for icon generation so Codex overrides user-level
 * high/ultra reasoning defaults in `~/.codex/config.toml` and calls `image_gen` promptly.
 */
export function resolveCodexModelOptions(
  provider: NormalizedCodexProvider | null | undefined,
  model: string,
): CodexModelOption[] {
  const supported = provider?.modelReasoningValues?.[model];
  if (Array.isArray(supported) && supported.length > 0) {
    const preferred =
      supported.find((v) => v === "low") ??
      FAST_REASONING_EFFORT_ORDER.find((v) => supported.includes(v)) ??
      supported[0]!;
    return [{ id: "reasoningEffort", value: preferred }];
  }
  return [{ id: "reasoningEffort", value: "low" }];
}

/**
 * Ranks available Codex providers into an ordered candidate list for cross-environment failover.
 * In `auto` mode, prioritizes the local primary environment first, then the project's
 * environment, then remaining linked ready environments.
 */
export function rankCodexCandidates(
  providers: readonly NormalizedCodexProvider[],
  options: {
    readonly preferredEnvironmentId?: string | null;
    readonly primaryEnvironmentId?: string | null;
    readonly codexInstanceId?: string | null;
    readonly modelOverride?: string | null;
  } = {},
): RankedCodexCandidate[] {
  if (!Array.isArray(providers) || providers.length === 0) return [];

  const {
    preferredEnvironmentId = null,
    primaryEnvironmentId = null,
    codexInstanceId = "auto",
    modelOverride = "auto",
  } = options;

  const envPriority = (envId: string) => {
    if (primaryEnvironmentId && envId === primaryEnvironmentId) return 0;
    if (preferredEnvironmentId && envId === preferredEnvironmentId) return 1;
    return 2;
  };

  const trimmedInstance = typeof codexInstanceId === "string" ? codexInstanceId.trim() : "";
  const isExplicit = Boolean(trimmedInstance && trimmedInstance.toLowerCase() !== "auto");

  const matchRank = (provider: NormalizedCodexProvider) => {
    if (!isExplicit) return 0;
    if (provider.targetKey === trimmedInstance) return 0;
    if (provider.instanceId === trimmedInstance) return 1;
    return 2;
  };

  const sorted = [...providers].sort((a, b) => {
    const aMatch = matchRank(a);
    const bMatch = matchRank(b);
    if (aMatch !== bMatch) return aMatch - bMatch;

    const aReady = a.status === "ready" ? 0 : 1;
    const bReady = b.status === "ready" ? 0 : 1;
    if (aReady !== bReady) return aReady - bReady;

    return envPriority(a.environmentId) - envPriority(b.environmentId);
  });

  return sorted.map((provider) => {
    const model = resolveModelForProvider(provider, modelOverride);
    return {
      provider,
      model,
      options: resolveCodexModelOptions(provider, model),
    };
  });
}

export function selectCodexProviderAndModel(
  providers: readonly NormalizedCodexProvider[],
  options: Parameters<typeof rankCodexCandidates>[1] = {},
): RankedCodexCandidate | null {
  return rankCodexCandidates(providers, options)[0] ?? null;
}

/**
 * Determines whether a Codex failure indicates a provider/environment-level block (quota,
 * auth, offline, missing tool) that warrants failing over to another linked environment,
 * rather than a transient timeout/generation miss better retried on the primary environment.
 */
export function isHardProviderFailoverError(errorMessage: unknown): boolean {
  const msg = String(errorMessage ?? "").toLowerCase();
  if (!msg) return false;
  return (
    /quota|rate.?limit|usage.?limit|limit.?reached|exceeded|insufficient|429/.test(msg) ||
    /unauth|sign in|login|not authenticated|forbidden|401|403/.test(msg) ||
    /not connected|disconnected|offline|unavailable|disabled|no active project|cannot read host files/.test(
      msg,
    )
  );
}

export function buildCodexIconPrompt(renderedBrief: string): string {
  return [
    'Generate one 1:1 square app icon by calling your built-in OpenAI image generation tool (`exec` calling `tools.image_gen__imagegen({ prompt: "..." })`, or `image_generation`) directly in one step.',
    "Strict rules:",
    "- NEVER call `delegate_task`, `cua_repl`, `computer-use`, or any MCP / subagent / shell tool.",
    "- Do NOT write preamble text before calling the image generation tool.",
    "- Call the image generation tool ONCE; do NOT output SVG/ASCII code.",
    "- Purely abstract/symbolic icon with NO text, letters, or numbers unless explicitly requested below.",
    "- Do NOT read, inspect, create, or modify any workspace files.",
    "- After the image is generated, reply immediately with ONLY `![icon](<absolute_image_path>)`.",
    "",
    `Icon brief: ${renderedBrief}`,
  ].join("\n");
}

function fileUriToPath(uri: string): string {
  try {
    const parsed = new URL(uri);
    let p = decodeURIComponent(parsed.pathname);
    if (/^\/[a-zA-Z]:\//.test(p)) {
      p = p.slice(1);
    }
    return p;
  } catch {
    return uri.replace(/^file:\/\//i, "");
  }
}

function collectStringsFromValue(value: unknown, out: string[], depth = 0): void {
  if (depth > 4 || value == null) return;
  if (typeof value === "string") {
    if (value.trim()) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStringsFromValue(item, out, depth + 1);
    return;
  }
  const obj = asRecord(value);
  if (obj) {
    for (const v of Object.values(obj)) {
      collectStringsFromValue(v, out, depth + 1);
    }
  }
}

function pushImageUrlString(rawUrl: unknown, pushCandidate: (c: ImageCandidate) => void): void {
  if (typeof rawUrl !== "string") return;
  const trimmed = rawUrl.trim();
  if (!trimmed) return;
  if (trimmed.startsWith("data:image/")) {
    pushCandidate({ kind: "data-url", dataUrl: trimmed });
  } else if (/^file:\/\//i.test(trimmed)) {
    pushCandidate({ kind: "media-file", path: fileUriToPath(trimmed) });
  } else if (/^https?:\/\//i.test(trimmed)) {
    pushCandidate({ kind: "remote-url", url: trimmed });
  } else if (/^(?:\/|[a-zA-Z]:[\\/])/.test(trimmed)) {
    pushCandidate({ kind: "media-file", path: trimmed });
  }
}

function extractInlineImagesFromStructuredValue(
  value: unknown,
  pushCandidate: (c: ImageCandidate) => void,
  depth = 0,
): void {
  if (depth > 6 || value == null) return;

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        extractInlineImagesFromStructuredValue(JSON.parse(trimmed), pushCandidate, depth + 1);
      } catch {
        // Ignore non-JSON strings.
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      extractInlineImagesFromStructuredValue(entry, pushCandidate, depth + 1);
    }
    return;
  }

  const obj = asRecord(value);
  if (!obj) return;

  if (obj.type === "image") {
    const source = asRecord(obj.source);
    const mimeType =
      (source?.type === "base64" ? source.media_type : (obj.mimeType ?? obj.mime_type)) ||
      "image/png";
    const data = source?.type === "base64" ? source.data : obj.data;
    if (typeof data === "string" && data.trim() && /^image\//i.test(String(mimeType))) {
      const clean = data.trim().replace(/^data:[^;]+;base64,/i, "");
      pushCandidate({
        kind: "data-url",
        dataUrl: `data:${String(mimeType).toLowerCase()};base64,${clean}`,
      });
    }
  }

  if (obj.type === "input_image" || obj.type === "image_url" || "image_url" in obj) {
    const imgUrlObj = asRecord(obj.image_url);
    const imgUrl = typeof obj.image_url === "string" ? obj.image_url : imgUrlObj?.url;
    pushImageUrlString(imgUrl, pushCandidate);
  }

  for (const key of ["image_base64", "b64_json", "imageBase64"] as const) {
    const raw = obj[key];
    if (typeof raw === "string" && raw.trim().length > 16) {
      const clean = raw.trim().replace(/^data:[^;]+;base64,/i, "");
      pushCandidate({ kind: "data-url", dataUrl: `data:image/png;base64,${clean}` });
    }
  }

  if (typeof obj.dataUrl === "string" && obj.dataUrl.trim().startsWith("data:image/")) {
    pushCandidate({ kind: "data-url", dataUrl: obj.dataUrl.trim() });
  }

  for (const nested of Object.values(obj)) {
    if (nested && typeof nested === "object") {
      extractInlineImagesFromStructuredValue(nested, pushCandidate, depth + 1);
    }
  }
}

function extractFromText(text: string, pushCandidate: (c: ImageCandidate) => void): void {
  if (!text.trim()) return;

  for (const m of text.matchAll(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g)) {
    pushCandidate({ kind: "data-url", dataUrl: m[0] });
  }

  for (const m of text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = (m[1] ?? "").trim().replace(/^<|>$/g, "");
    if (!target) continue;
    if (target.startsWith("data:image/")) {
      pushCandidate({ kind: "data-url", dataUrl: target });
    } else if (/^file:\/\//i.test(target)) {
      pushCandidate({ kind: "media-file", path: fileUriToPath(target) });
    } else if (/^https?:\/\//i.test(target)) {
      pushCandidate({ kind: "remote-url", url: target });
    } else if (/^(?:\/|[a-zA-Z]:[\\/])/.test(target)) {
      pushCandidate({ kind: "media-file", path: target });
    } else if (/\.(?:png|webp|jpe?g)(?:[?#][^\s)]*)?$/i.test(target)) {
      const cleaned = target.replace(/^[./\\]+/, "").split(/[?#]/)[0];
      if (cleaned) {
        pushCandidate({ kind: "workspace-file", path: cleaned });
      }
    }
  }

  for (const m of text.matchAll(/file:\/\/[^\s"'<>)]+\.(?:png|webp|jpe?g)(?:[?#][^\s"'<>)]*)?/gi)) {
    pushCandidate({ kind: "media-file", path: fileUriToPath(m[0]) });
  }

  for (const m of text.matchAll(
    /(?:^|[\s`"'(\[])((?:\/|[a-zA-Z]:[\\/])[^\s`"'()<>[\]]+\.(?:png|webp|jpe?g))/gim,
  )) {
    if (m[1]) pushCandidate({ kind: "media-file", path: m[1] });
  }

  for (const m of text.matchAll(/https?:\/\/[^\s"'<>)]+/gi)) {
    pushCandidate({ kind: "remote-url", url: m[0] });
  }
}

function collectUnifiedTurnItems(
  projection: unknown,
  hydratedItems: readonly unknown[] = [],
  options: { readonly runId?: string | null | undefined } = {},
): Record<string, unknown>[] {
  const proj = asRecord(projection);
  const byId = new Map<string, Record<string, unknown>>();
  const anonymous: Record<string, unknown>[] = [];
  const runId = options.runId ?? null;

  const pushEntry = (raw: unknown, override = false) => {
    const rawObj = asRecord(raw);
    const item =
      rawObj && rawObj.item && typeof rawObj.item === "object" ? asRecord(rawObj.item) : rawObj;
    if (!item) return;
    if (runId && item.runId != null && item.runId !== runId) return;
    if (typeof item.id === "string" && item.id) {
      if (override || !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    } else {
      anonymous.push(item);
    }
  };

  if (Array.isArray(proj?.turnItems)) {
    for (const item of proj.turnItems) pushEntry(item, false);
  }
  if (Array.isArray(proj?.visibleTurnItems)) {
    for (const entry of proj.visibleTurnItems) pushEntry(entry, false);
  }
  for (const hydrated of hydratedItems) {
    pushEntry(hydrated, true);
  }

  return [...byId.values(), ...anonymous];
}

/**
 * Detects whether the model has produced any non-user activity (reasoning, tool call,
 * assistant message, error, etc.) in the current run. Used by the first-activity stall
 * watchdog to abort silent upstream SSE streams promptly without interrupting active `image_gen` calls.
 */
export function hasModelActivityInRun(
  projection: unknown,
  options: {
    readonly runId?: string | null;
    readonly previousRunIds?: ReadonlySet<string> | null;
    readonly excludeMessageIds?: ReadonlySet<string> | null;
  } = {},
): boolean {
  const proj = asRecord(projection);
  if (!proj) return false;
  const { runId = null, previousRunIds = null, excludeMessageIds = null } = options;
  const hasPrevRuns = Boolean(previousRunIds && previousRunIds.size > 0);
  if (hasPrevRuns && !runId) return false;

  const items = collectUnifiedTurnItems(proj, [], { runId });
  for (const item of items) {
    if (hasPrevRuns && typeof item.runId === "string" && previousRunIds?.has(item.runId)) continue;
    if (typeof item.type === "string" && item.type && item.type !== "user_message") {
      return true;
    }
  }

  const messages = Array.isArray(proj.messages) ? proj.messages : [];
  for (const rawMsg of messages) {
    const msg = asRecord(rawMsg);
    if (!msg || msg.role !== "assistant") continue;
    if (runId && msg.runId != null && msg.runId !== runId) continue;
    if (hasPrevRuns && typeof msg.runId === "string" && previousRunIds?.has(msg.runId)) continue;
    if (excludeMessageIds && typeof msg.id === "string" && excludeMessageIds.has(msg.id)) continue;
    return true;
  }

  return false;
}

/**
 * Detects completed tool items in the current run that likely already carry a generated image,
 * allowing early image harvesting even if Codex's post-tool LLM round-trip hangs on large PNGs.
 */
export function hasCompletedImageToolItem(
  projection: unknown,
  options: {
    readonly runId?: string | null | undefined;
    readonly extractToolOutputImages?: (item: unknown) => readonly unknown[];
  } = {},
): boolean {
  if (!asRecord(projection)) return false;
  const items = collectUnifiedTurnItems(projection, [], { runId: options.runId });
  for (const item of items) {
    if (item.type === "dynamic_tool" && item.status === "completed") {
      if (item.outputOmitted === true) return true;
      if (typeof item.viewedImagePath === "string" && item.viewedImagePath.trim()) return true;
      if (typeof options.extractToolOutputImages === "function") {
        try {
          const imgs = options.extractToolOutputImages(item);
          if (Array.isArray(imgs) && imgs.length > 0) return true;
        } catch {
          // Ignore malformed output.
        }
      }
      const found: ImageCandidate[] = [];
      if (item.output !== undefined) {
        extractInlineImagesFromStructuredValue(item.output, (c) => found.push(c));
      }
      if (found.length > 0) return true;
    }
  }
  return false;
}

export function findOmittedToolItemIds(
  projection: unknown,
  options: { readonly runId?: string | null | undefined } = {},
): string[] {
  if (!asRecord(projection)) return [];
  const items = collectUnifiedTurnItems(projection, [], { runId: options.runId });
  const ids: string[] = [];
  for (const item of items) {
    if (item.type !== "dynamic_tool" || typeof item.id !== "string" || !item.id) continue;
    if (item.outputOmitted === true || (item.output == null && !item.viewedImagePath)) {
      ids.push(item.id);
    }
  }
  return Array.from(new Set(ids));
}

function pushAttachments(attachments: unknown, pushCandidate: (c: ImageCandidate) => void): void {
  if (!Array.isArray(attachments)) return;
  for (const rawAtt of attachments) {
    const att = asRecord(rawAtt);
    if (!att) continue;
    if (typeof att.dataUrl === "string" && att.dataUrl.trim().startsWith("data:image/")) {
      pushCandidate({ kind: "data-url", dataUrl: att.dataUrl.trim() });
    }
    const attachmentId = att.attachmentId ?? att.id;
    const mimeType = typeof att.mimeType === "string" ? att.mimeType.trim() : "";
    if (
      typeof attachmentId === "string" &&
      attachmentId &&
      (att.type === "image" || /^image\//i.test(mimeType))
    ) {
      pushCandidate({
        kind: "attachment",
        resource: {
          _tag: "attachment",
          attachmentId,
          ...(typeof att.fileName === "string" && att.fileName ? { fileName: att.fileName } : {}),
          ...(mimeType ? { mimeType } : {}),
        },
      });
    }
  }
}

export function extractImageCandidatesFromProjection(
  projection: unknown,
  options: {
    readonly extractToolOutputImages?: (item: unknown) => readonly unknown[];
    readonly hydratedItems?: readonly unknown[];
    readonly runId?: string | null;
    readonly excludeMessageIds?: ReadonlySet<string> | null;
  } = {},
): ImageCandidate[] {
  const proj = asRecord(projection);
  if (!proj) return [];

  const {
    extractToolOutputImages,
    hydratedItems = [],
    runId = null,
    excludeMessageIds = null,
  } = options;

  const candidates: ImageCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (candidate: ImageCandidate) => {
    let dedupeKey = "";
    if (candidate.kind === "tool-output-image") {
      dedupeKey = `tool:${String(candidate.resource.itemId)}:${String(candidate.resource.index)}`;
    } else if (candidate.kind === "attachment") {
      dedupeKey = `att:${String(candidate.resource.attachmentId)}`;
    } else if (candidate.kind === "media-file") {
      if (!candidate.path) return;
      dedupeKey = `file:${candidate.path}`;
    } else if (candidate.kind === "workspace-file") {
      if (!candidate.path) return;
      dedupeKey = `ws:${candidate.path}`;
    } else if (candidate.kind === "data-url") {
      if (!candidate.dataUrl) return;
      dedupeKey = `data:${candidate.dataUrl.slice(0, 80)}:${candidate.dataUrl.length}`;
    } else if (candidate.kind === "remote-url") {
      if (!candidate.url) return;
      dedupeKey = `url:${candidate.url}`;
    }
    if (!dedupeKey || seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    candidates.push(candidate);
  };

  const turnItems = collectUnifiedTurnItems(proj, hydratedItems, { runId });
  for (let i = turnItems.length - 1; i >= 0; i -= 1) {
    const item = turnItems[i]!;

    if (item.type === "dynamic_tool") {
      if (typeof extractToolOutputImages === "function") {
        try {
          const resources = extractToolOutputImages(item);
          if (Array.isArray(resources)) {
            for (const resource of resources) {
              const rec = asRecord(resource);
              if (rec) pushCandidate({ kind: "tool-output-image", resource: rec });
            }
          }
        } catch {
          // Ignore malformed tool output items.
        }
      }

      if (item.output !== undefined) {
        extractInlineImagesFromStructuredValue(item.output, pushCandidate);
      }

      const isImageTool = /image|exec/i.test(String(item.toolName || ""));
      if ((item.outputOmitted === true || isImageTool) && item.threadId && item.id) {
        pushCandidate({
          kind: "tool-output-image",
          resource: {
            _tag: "tool-output-image",
            threadId: item.threadId,
            itemId: item.id,
            index: 0,
          },
        });
      }
    }

    if (typeof item.viewedImagePath === "string" && item.viewedImagePath.trim()) {
      pushCandidate({ kind: "media-file", path: item.viewedImagePath.trim() });
    }

    if (item.type === "assistant_message" && Array.isArray(item.attachments)) {
      pushAttachments(item.attachments, pushCandidate);
    }

    if (item.type === "dynamic_tool" || item.type === "command_execution") {
      const strings: string[] = [];
      collectStringsFromValue(item.output, strings);
      for (const s of strings) extractFromText(s, pushCandidate);
    }

    if (typeof item.text === "string") {
      extractFromText(item.text, pushCandidate);
    }
  }

  const messages = Array.isArray(proj.messages) ? proj.messages : [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = asRecord(messages[i]);
    if (!msg || msg.role !== "assistant") continue;
    if (runId && msg.runId != null && msg.runId !== runId) continue;
    if (excludeMessageIds && typeof msg.id === "string" && excludeMessageIds.has(msg.id)) continue;
    if (Array.isArray(msg.attachments)) {
      pushAttachments(msg.attachments, pushCandidate);
    }
    if (typeof msg.text === "string") {
      extractFromText(msg.text, pushCandidate);
    }
  }

  return candidates;
}

/**
 * Checks whether the target run (or latest run for single-turn threads) has reached a
 * terminal status. Supports multi-turn reused worker threads via `expectedUserMessageId`
 * and `previousRunIds` so Turn N never mistakenly reads Turn N-1's completed state.
 */
export function isProjectionTerminal(
  projection: unknown,
  options: {
    readonly expectedUserMessageId?: string | null;
    readonly previousRunIds?: ReadonlySet<string> | null;
    readonly excludeMessageIds?: ReadonlySet<string> | null;
  } = {},
): ProjectionTerminalState {
  const proj = asRecord(projection);
  if (!proj) {
    return { done: false, failed: false, errorMessage: null, runId: null };
  }

  const { expectedUserMessageId = null, previousRunIds = null, excludeMessageIds = null } = options;

  const runs = Array.isArray(proj.runs)
    ? proj.runs.map(asRecord).filter((r): r is Record<string, unknown> => r !== null)
    : [];
  const hasPrevRuns = Boolean(previousRunIds && previousRunIds.size > 0);
  const thread = asRecord(proj.thread);

  let targetRun: Record<string, unknown> | null = null;
  if (hasPrevRuns) {
    if (expectedUserMessageId) {
      targetRun = runs.find((r) => r.userMessageId === expectedUserMessageId) ?? null;
    }
    if (!targetRun) {
      for (let i = runs.length - 1; i >= 0; i -= 1) {
        const candidate = runs[i]!;
        if (typeof candidate.id === "string" && !previousRunIds?.has(candidate.id)) {
          targetRun = candidate;
          break;
        }
      }
    }
    if (!targetRun) {
      return { done: false, failed: false, errorMessage: null, runId: null };
    }
  } else {
    targetRun =
      (expectedUserMessageId
        ? runs.find((r) => r.userMessageId === expectedUserMessageId)
        : null) ?? (runs.length > 0 ? runs[runs.length - 1]! : asRecord(thread?.latestRun));
  }

  const targetRunId = typeof targetRun?.id === "string" ? targetRun.id : null;

  let errorMessage: string | null = null;
  const turnItems = Array.isArray(proj.turnItems) ? proj.turnItems : [];
  for (let i = turnItems.length - 1; i >= 0; i -= 1) {
    const item = asRecord(turnItems[i]);
    if (!item) continue;
    if (targetRunId && item.runId != null && item.runId !== targetRunId) continue;
    if (item.type === "error") {
      const failure = asRecord(item.failure);
      const candidate =
        (typeof failure?.message === "string" ? failure.message : null) ||
        (typeof item.message === "string" ? item.message : null) ||
        (typeof item.failure === "string" ? item.failure : null);
      if (candidate) {
        errorMessage = candidate;
        break;
      }
    }
  }

  if (targetRun && typeof targetRun.status === "string") {
    const status = targetRun.status;
    if (TERMINAL_RUN_STATUSES.has(status)) {
      const failed = status !== "completed";
      const runErr = typeof targetRun.error === "string" ? targetRun.error : null;
      return {
        done: true,
        failed,
        errorMessage: failed ? errorMessage || runErr || `Run ${status}` : null,
        runId: targetRunId,
      };
    }
    return { done: false, failed: false, errorMessage: null, runId: targetRunId };
  }

  const threadStatus = thread?.status;
  if (typeof threadStatus === "string" && ACTIVE_THREAD_STATUSES.has(threadStatus)) {
    return { done: false, failed: false, errorMessage: null, runId: null };
  }

  if (runs.length === 0) {
    const messages = Array.isArray(proj.messages) ? proj.messages : [];
    const completedAssistant = messages.some((rawMsg) => {
      const m = asRecord(rawMsg);
      return Boolean(
        m &&
        m.role === "assistant" &&
        m.streaming === false &&
        (!excludeMessageIds || typeof m.id !== "string" || !excludeMessageIds.has(m.id)),
      );
    });
    if (completedAssistant) {
      return { done: true, failed: Boolean(errorMessage), errorMessage, runId: null };
    }
  }

  return { done: false, failed: false, errorMessage: null, runId: targetRunId };
}

function isNotFoundFailure(cause: unknown): boolean {
  if (!cause) return false;
  const obj = asRecord(cause);
  const errObj = asRecord(obj?.error);
  const defectObj = asRecord(obj?.defect);
  const msg = String(
    errObj?.message ?? defectObj?.message ?? obj?.message ?? obj?.error ?? cause,
  ).toLowerCase();
  return (
    msg.includes("not found") || msg.includes("does not exist") || msg.includes("already deleted")
  );
}

function extractFailureDetail(res: CommandResultLike | null | undefined): string {
  const cause = res?.cause ?? res?.error;
  if (!cause) return "Thread command failed";
  if (typeof cause === "string") return cause;
  const obj = asRecord(cause);
  const errObj = asRecord(obj?.error);
  const defectObj = asRecord(obj?.defect);
  const detail =
    errObj?.message ??
    defectObj?.message ??
    obj?.message ??
    (typeof obj?.error === "string" ? obj.error : null);
  return typeof detail === "string" && detail.trim() ? detail.trim() : "Thread command failed";
}

/**
 * Deletes a temporary icon-generation thread using T3 Code's native cleanup order
 * (`interruptTurn` / `forceStopThread` if needed -> `stopSession` -> `deleteThread` with retries),
 * falling back to `archiveThread` only if deletion still fails.
 */
export async function runThreadCleanupWithRetry(
  options: {
    readonly interrupt?: boolean;
    readonly interruptTurn?: () => Promise<unknown>;
    readonly forceStopThread?: () => Promise<unknown>;
    readonly stopSession?: () => Promise<unknown>;
    readonly deleteThread?: () => Promise<CommandResultLike | null | undefined>;
    readonly archiveThread?: () => Promise<CommandResultLike | null | undefined>;
    readonly sleep?: (ms: number) => Promise<void>;
    readonly retryDelaysMs?: readonly number[];
  } = {},
): Promise<ThreadCleanupOutcome> {
  const {
    interrupt = false,
    interruptTurn,
    forceStopThread,
    stopSession,
    deleteThread,
    archiveThread,
    sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
    retryDelaysMs = [400, 1000, 2000],
  } = options;

  if (interrupt) {
    try {
      await interruptTurn?.();
    } catch {
      // Best-effort interrupt.
    }
    try {
      await forceStopThread?.();
    } catch {
      // Best-effort force stop.
    }
  }

  let lastError: string | null = null;
  const totalAttempts = retryDelaysMs.length + 1;

  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    try {
      await stopSession?.();
    } catch {
      // Best-effort session detach before delete.
    }

    try {
      const res = await deleteThread?.();
      if (res?._tag === "Success") {
        return { deleted: true, archived: false, attempts: attempt + 1, error: null };
      }
      if (res?._tag === "Failure" && isNotFoundFailure(res.cause)) {
        return { deleted: true, archived: false, attempts: attempt + 1, error: null };
      }
      lastError = extractFailureDetail(res);
    } catch (err) {
      if (isNotFoundFailure(err)) {
        return { deleted: true, archived: false, attempts: attempt + 1, error: null };
      }
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt < retryDelaysMs.length) {
      await sleep(retryDelaysMs[attempt]!);
    }
  }

  let archived = false;
  try {
    const archRes = await archiveThread?.();
    archived = archRes?._tag === "Success";
  } catch {
    archived = false;
  }

  return {
    deleted: false,
    archived,
    attempts: totalAttempts,
    error: lastError ?? "Failed to delete thread",
  };
}

/**
 * Finds orphaned internal icon-generation threads in `threadShellsAtom`
 * that can be safely swept and deleted.
 */
export function findOrphanedInternalThreads(
  threadShells: readonly unknown[],
  options: {
    readonly prefix: string;
    readonly isActiveThreadId?: (id: string) => boolean;
    readonly now?: number;
    readonly staleRunningMs?: number;
  },
): OrphanedInternalThread[] {
  const {
    prefix,
    isActiveThreadId = () => false,
    now = Date.now(),
    staleRunningMs = 180_000,
  } = options;
  if (!Array.isArray(threadShells) || !prefix) return [];
  const orphans: OrphanedInternalThread[] = [];

  for (const rawShell of threadShells) {
    const shell = asRecord(rawShell);
    if (!shell) continue;
    if (shell.deletedAt != null) continue;
    if (typeof shell.title !== "string" || !shell.title.startsWith(prefix)) continue;
    if (typeof shell.environmentId !== "string" || !shell.environmentId) continue;
    if (typeof shell.id !== "string" || !shell.id) continue;
    if (isActiveThreadId(shell.id)) continue;

    const latestRun = asRecord(shell.latestRun);
    const runtime = asRecord(shell.runtime);
    const runStatus =
      (typeof latestRun?.status === "string" ? latestRun.status : null) ??
      (typeof shell.status === "string" ? shell.status : null);
    const isActiveRun =
      (typeof runStatus === "string" && ACTIVE_THREAD_STATUSES.has(runStatus)) ||
      runtime?.activeRunId != null;

    if (!isActiveRun) {
      orphans.push({
        environmentId: shell.environmentId,
        threadId: shell.id,
        needsInterrupt: false,
      });
      continue;
    }

    const updated = shell.updatedAt ?? shell.createdAt ?? "";
    const ts = Date.parse(String(updated));
    const ageMs = Number.isFinite(ts) ? now - ts : 0;
    if (ageMs >= staleRunningMs) {
      orphans.push({
        environmentId: shell.environmentId,
        threadId: shell.id,
        needsInterrupt: true,
      });
    }
  }

  return orphans;
}
