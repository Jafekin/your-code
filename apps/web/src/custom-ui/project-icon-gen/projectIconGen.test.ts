import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import {
  extractImageCandidatesFromProjection,
  findOmittedToolItemIds,
  findOrphanedInternalThreads,
  hasCompletedImageToolItem,
  hasModelActivityInRun,
  isHardProviderFailoverError,
  isProjectionTerminal,
  normalizeCodexProviders,
  rankCodexCandidates,
  resolveCodexModelOptions,
  runThreadCleanupWithRetry,
  selectCodexProviderAndModel,
} from "./codexExtract";
import {
  DEFAULT_CONFIG,
  PROTOCOL_PRESETS,
  applyProtocolPreset,
  getConfig,
  hasUsableConfig,
  renderPromptTemplate,
  resetConfigForTests,
  updateConfig,
} from "./config";
import {
  generateMissingProjectIcons,
  generateProjectIcon,
  handleProjectsSnapshot,
  registerCodexImageGenerator,
  registerCodexStatusReader,
  resetGeneratorForTests,
} from "./generator";
import { generateIconImage, type FetchLike } from "./imageProviders";
import {
  INTERNAL_THREAD_TITLE_PREFIX,
  buildProjectIconKey,
  getStoreSnapshot,
  isInternalIconGenThread,
  lookupProjectIcon,
  lookupProjectStatus,
  markProjectCreated,
  registerInternalThreadId,
  resetStoreForTests,
  saveProjectIcon,
  setProjectStatus,
  unregisterInternalThreadId,
} from "./store";

const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

beforeEach(() => {
  resetConfigForTests();
  resetStoreForTests();
  resetGeneratorForTests();
});

afterEach(() => {
  resetGeneratorForTests();
  resetStoreForTests();
  resetConfigForTests();
});

describe("project-icon-gen config", () => {
  it("defaults to zero-key codex-openai and swaps protocol presets cleanly", () => {
    expect(getConfig().protocol).toBe("codex-openai");
    expect(hasUsableConfig(DEFAULT_CONFIG, { codexAvailable: false })).toBe(false);
    expect(hasUsableConfig(DEFAULT_CONFIG, { codexAvailable: true })).toBe(true);

    const openAi = applyProtocolPreset(getConfig(), "openai-images");
    expect(openAi.protocol).toBe("openai-images");
    expect(openAi.baseUrl).toBe(PROTOCOL_PRESETS["openai-images"].baseUrl);
    expect(openAi.model).toBe("gpt-image-1");

    const customProxy = updateConfig({
      ...openAi,
      baseUrl: "https://proxy.example.invalid/v1",
      apiKey: "sk-test",
    });
    const chat = applyProtocolPreset(customProxy, "openai-chat");
    expect(chat.baseUrl).toBe("https://proxy.example.invalid/v1");
    expect(hasUsableConfig(chat)).toBe(true);

    const rendered = renderPromptTemplate('Icon for "{{name}}" ({{folder}})', {
      name: "My App",
      workspaceRoot: "/Users/dev/my-app/",
    });
    expect(rendered).toBe('Icon for "My App" (my-app)');
  });
});

describe("project-icon-gen store", () => {
  it("normalizes project keys and identifies internal threads by id or title prefix", () => {
    expect(buildProjectIconKey({ environmentId: "local", workspaceRoot: "/tmp/demo///" })).toBe(
      "local:/tmp/demo",
    );
    expect(buildProjectIconKey({ environmentId: "win", workspaceRoot: "C:\\" })).toBe("win:C:\\");

    expect(isInternalIconGenThread({ id: "t-1", title: "Normal chat" })).toBe(false);
    expect(
      isInternalIconGenThread({ id: "t-2", title: `${INTERNAL_THREAD_TITLE_PREFIX}worker` }),
    ).toBe(true);

    registerInternalThreadId("t-3");
    expect(isInternalIconGenThread({ id: "t-3", title: "Loading" })).toBe(true);
    unregisterInternalThreadId("t-3");
    expect(isInternalIconGenThread({ id: "t-3", title: "Loading" })).toBe(false);
  });

  it("emits a new immutable store snapshot reference on status and icon updates", async () => {
    const project = { environmentId: "local", workspaceRoot: "/work/snap", title: "Snap" };
    const snap0 = getStoreSnapshot();
    expect(lookupProjectIcon(project, [], snap0)).toBeNull();
    expect(lookupProjectStatus(project, [], snap0)).toBeNull();

    setProjectStatus(project, { state: "generating" });
    const snap1 = getStoreSnapshot();
    expect(snap1).not.toBe(snap0);
    expect(lookupProjectStatus(project, [], snap1)?.state).toBe("generating");

    await saveProjectIcon(project, {
      dataUrl: `data:image/png;base64,${TINY_PNG_B64}`,
      source: "manual",
    });
    const snap2 = getStoreSnapshot();
    expect(snap2).not.toBe(snap1);
    expect(lookupProjectStatus(project, [], snap2)).toBeNull();
    expect(lookupProjectIcon(project, [], snap2)?.dataUrl).toContain(TINY_PNG_B64);
    expect(snap2.allIcons).toHaveLength(1);
  });
});

describe("project-icon-gen imageProviders", () => {
  it("supports Gemini Native with 400 imageConfig fallback, OpenAI Images, and OpenAI Chat", async () => {
    let geminiCalls = 0;
    const geminiFetch: FetchLike = async (_url, init) => {
      geminiCalls += 1;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (geminiCalls === 1 && body.generationConfig?.imageConfig) {
        return new Response(JSON.stringify({ error: { message: "Unknown name imageConfig" } }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: "image/png", data: TINY_PNG_B64 } }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const geminiRes = await generateIconImage({
      config: {
        ...DEFAULT_CONFIG,
        protocol: "gemini-native",
        baseUrl: PROTOCOL_PRESETS["gemini-native"].baseUrl,
        model: "gemini-2.5-flash-image",
        apiKey: "AIza-test",
      },
      prompt: "minimal geometric icon",
      fetchImpl: geminiFetch,
    });
    expect(geminiCalls).toBe(2);
    expect(geminiRes.dataUrl).toBe(`data:image/png;base64,${TINY_PNG_B64}`);

    let openAiBody: Record<string, unknown> = {};
    const openAiFetch: FetchLike = async (_url, init) => {
      openAiBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({ data: [{ b64_json: TINY_PNG_B64 }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const openAiRes = await generateIconImage({
      config: {
        ...DEFAULT_CONFIG,
        protocol: "openai-images",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-image-1",
        apiKey: "sk-test",
      },
      prompt: "minimal geometric icon",
      fetchImpl: openAiFetch,
    });
    expect(openAiBody.response_format).toBeUndefined();
    expect(openAiRes.dataUrl).toContain(TINY_PNG_B64);

    let chatCalls = 0;
    const chatFetch: FetchLike = async (_url, init) => {
      chatCalls += 1;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (chatCalls === 1 && body.modalities) {
        return new Response(
          JSON.stringify({ error: { message: "Unsupported parameter: modalities" } }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                images: [{ image_url: { url: `data:image/png;base64,${TINY_PNG_B64}` } }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const chatRes = await generateIconImage({
      config: {
        ...DEFAULT_CONFIG,
        protocol: "openai-chat",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-image-1",
        apiKey: "sk-test",
      },
      prompt: "minimal geometric icon",
      fetchImpl: chatFetch,
    });
    expect(chatCalls).toBe(2);
    expect(chatRes.dataUrl).toContain(TINY_PNG_B64);
  });
});

describe("project-icon-gen codexExtract", () => {
  it("filters disconnected environments, prioritizes local primary environment, and sets low reasoning effort", () => {
    const presentations = new Map([
      [
        "remote-offline",
        {
          entry: { enabled: true, target: { label: "Offline Box" } },
          connection: { phase: "offline" },
          serverConfig: {
            providers: [
              { driver: "codex", instanceId: "codex", status: "ready", models: ["gpt-5.4"] },
            ],
          },
        },
      ],
      [
        "remote-ssh",
        {
          entry: { enabled: true, target: { label: "Remote SSH" } },
          connection: { phase: "connected" },
          serverConfig: {
            providers: [
              { driver: "codex", instanceId: "codex", status: "ready", models: ["gpt-5.4"] },
            ],
          },
        },
      ],
      [
        "local-mac",
        {
          entry: { enabled: true, target: { label: "Local Mac" } },
          connection: { phase: "connected" },
          serverConfig: {
            providers: [
              {
                driver: "codex",
                instanceId: "codex",
                status: "ready",
                models: [
                  {
                    slug: "gpt-6.3-astra",
                    capabilities: {
                      optionDescriptors: [
                        { id: "reasoningEffort", values: ["low", "medium", "ultra"] },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
    ]);

    const providers = normalizeCodexProviders(presentations);
    expect(providers.map((p) => p.environmentId)).toEqual(["remote-ssh", "local-mac"]);

    const ranked = rankCodexCandidates(providers, {
      preferredEnvironmentId: "remote-ssh",
      primaryEnvironmentId: "local-mac",
    });
    expect(ranked[0]?.provider.environmentId).toBe("local-mac");
    expect(ranked[0]?.model).toBe("gpt-6.3-astra");
    expect(ranked[0]?.options).toEqual([{ id: "reasoningEffort", value: "low" }]);
    expect(resolveCodexModelOptions(ranked[0]!.provider, "gpt-6.3-astra")).toEqual([
      { id: "reasoningEffort", value: "low" },
    ]);

    const explicit = selectCodexProviderAndModel(providers, {
      primaryEnvironmentId: "local-mac",
      codexInstanceId: "remote-ssh::codex",
    });
    expect(explicit?.provider.environmentId).toBe("remote-ssh");
  });

  it("isolates multi-turn runs, detects model activity and completed image tools, and extracts candidates", () => {
    const prevRunIds = new Set(["run-1"]);
    const prevMsgIds = new Set(["msg-1"]);
    const stalledProj = {
      runs: [
        { id: "run-1", userMessageId: "u-1", status: "completed" },
        { id: "run-2", userMessageId: "u-2", status: "running" },
      ],
      turnItems: [
        {
          id: "item-1",
          runId: "run-1",
          type: "dynamic_tool",
          status: "completed",
          outputOmitted: true,
        },
        { id: "item-2", runId: "run-2", type: "user_message" },
      ],
      messages: [{ id: "msg-1", runId: "run-1", role: "assistant", text: "old" }],
    };

    expect(
      isProjectionTerminal(stalledProj, {
        expectedUserMessageId: "u-2",
        previousRunIds: prevRunIds,
        excludeMessageIds: prevMsgIds,
      }).done,
    ).toBe(false);
    expect(
      hasModelActivityInRun(stalledProj, {
        runId: "run-2",
        previousRunIds: prevRunIds,
        excludeMessageIds: prevMsgIds,
      }),
    ).toBe(false);
    expect(hasCompletedImageToolItem(stalledProj, { runId: "run-2" })).toBe(false);

    const activeProj = {
      ...stalledProj,
      turnItems: [
        ...stalledProj.turnItems,
        {
          id: "tool-2",
          runId: "run-2",
          threadId: "thread-w",
          type: "dynamic_tool",
          toolName: "exec",
          status: "completed",
          output: [{ type: "input_image", image_url: `data:image/png;base64,${TINY_PNG_B64}` }],
        },
      ],
    };
    expect(
      hasModelActivityInRun(activeProj, {
        runId: "run-2",
        previousRunIds: prevRunIds,
        excludeMessageIds: prevMsgIds,
      }),
    ).toBe(true);
    expect(hasCompletedImageToolItem(activeProj, { runId: "run-2" })).toBe(true);
    expect(findOmittedToolItemIds(stalledProj, { runId: "run-1" })).toEqual(["item-1"]);

    const candidates = extractImageCandidatesFromProjection(activeProj, {
      runId: "run-2",
      excludeMessageIds: prevMsgIds,
    });
    expect(candidates.some((c) => c.kind === "data-url" && c.dataUrl.includes(TINY_PNG_B64))).toBe(
      true,
    );
    expect(isHardProviderFailoverError("rate_limit exceeded (429)")).toBe(true);
    expect(isHardProviderFailoverError("Codex stream stalled before first response (40s)")).toBe(
      false,
    );
  });

  it("retries cleanup in stopSession -> delete order and sweeps orphaned internal threads", async () => {
    const calls: string[] = [];
    let deleteCount = 0;
    const outcome = await runThreadCleanupWithRetry({
      interrupt: true,
      interruptTurn: async () => {
        calls.push("interrupt");
      },
      forceStopThread: async () => {
        calls.push("forceStop");
      },
      stopSession: async () => {
        calls.push("stopSession");
      },
      deleteThread: async () => {
        calls.push("delete");
        deleteCount += 1;
        return deleteCount === 1
          ? { _tag: "Failure", cause: { message: "busy" } }
          : { _tag: "Success" };
      },
      sleep: async () => {},
      retryDelaysMs: [1, 1],
    });
    expect(outcome).toEqual({ deleted: true, archived: false, attempts: 2, error: null });
    expect(calls).toEqual([
      "interrupt",
      "forceStop",
      "stopSession",
      "delete",
      "stopSession",
      "delete",
    ]);

    const orphans = findOrphanedInternalThreads(
      [
        {
          id: "active-worker",
          environmentId: "local",
          title: `${INTERNAL_THREAD_TITLE_PREFIX}worker`,
          status: "completed",
        },
        {
          id: "orphan-idle",
          environmentId: "local",
          title: `${INTERNAL_THREAD_TITLE_PREFIX}worker`,
          status: "completed",
        },
        {
          id: "orphan-stale",
          environmentId: "local",
          title: `${INTERNAL_THREAD_TITLE_PREFIX}worker`,
          status: "running",
          updatedAt: new Date(1000).toISOString(),
        },
        {
          id: "normal-thread",
          environmentId: "local",
          title: "Regular thread",
          status: "completed",
        },
      ],
      {
        prefix: INTERNAL_THREAD_TITLE_PREFIX,
        isActiveThreadId: (id) => id === "active-worker",
        now: 500_000,
        staleRunningMs: 180_000,
      },
    );
    expect(orphans).toEqual([
      { environmentId: "local", threadId: "orphan-idle", needsInterrupt: false },
      { environmentId: "local", threadId: "orphan-stale", needsInterrupt: true },
    ]);
  });
});

describe("project-icon-gen generator", () => {
  it("auto-generates only for newly created projects and runs Codex requests serially", async () => {
    let active = 0;
    let peakActive = 0;
    registerCodexStatusReader(() => ({
      available: true,
      providers: [],
      selected: null,
    }));
    registerCodexImageGenerator(async () => {
      active += 1;
      peakActive = Math.max(peakActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return {
        dataUrl: `data:image/png;base64,${TINY_PNG_B64}`,
        mimeType: "image/png",
        model: "gpt-6.3-astra",
      };
    });

    const oldProject = {
      id: "p-old",
      environmentId: "local",
      workspaceRoot: "/work/old",
      title: "Old",
      createdAt: "2025-01-01T00:00:00.000Z",
    };
    const newProject = {
      id: "p-new",
      environmentId: "local",
      workspaceRoot: "/work/new",
      title: "New",
      createdAt: new Date().toISOString(),
    };
    const first = { ...newProject, id: "p-first", workspaceRoot: "/work/first" };
    markProjectCreated({
      projectId: first.id,
      workspaceRoot: first.workspaceRoot,
      title: first.title,
    });
    expect(await handleProjectsSnapshot([first], { repoFaviconDelayMs: 0 })).toEqual([]);
    expect(peakActive).toBe(0);
    expect((await generateProjectIcon(first, { source: "manual", silent: true })).ok).toBe(true);

    updateConfig({ autoGenerateOnCreate: true });
    markProjectCreated({ projectId: "p-new", workspaceRoot: "/work/new", title: "New" });

    const results = await handleProjectsSnapshot([oldProject, newProject], {
      repoFaviconDelayMs: 0,
    });
    expect(results).toHaveLength(1);
    expect(results[0]?.ok).toBe(true);
    expect(lookupProjectIcon(oldProject)).toBeNull();
    expect(lookupProjectIcon(newProject)?.dataUrl).toContain(TINY_PNG_B64);

    // Batch generation over multiple missing projects serializes Codex calls (concurrency = 1).
    const batch = await generateMissingProjectIcons([
      oldProject,
      {
        id: "p-extra",
        environmentId: "local",
        workspaceRoot: "/work/extra",
        title: "Extra",
      },
      newProject,
    ]);
    expect(batch.total).toBe(2);
    expect(batch.succeeded).toBe(2);
    expect(peakActive).toBe(1);

    // Manual generation skips projects without credentials when switched to API key protocol.
    updateConfig({ protocol: "openai-images", apiKey: "" });
    const missingKey = await generateProjectIcon(oldProject, { silent: true });
    expect(missingKey).toEqual({ ok: false, reason: "missing-config" });
  });
});
