import type { ServerConfig } from "@t3tools/contracts/server";
import { hubRoutes, instanceHubs } from "@t3tools/shared/usageLimits";
import {
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
  type ThreadStructure,
} from "@t3tools/client-runtime/state/shell";
import { deriveThreadPendingBackgroundTasks } from "@t3tools/client-runtime/state/thread-execution";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import {
  latestProviderTurnTokenUsage,
  keptProviderTurns,
} from "@t3tools/client-runtime/state/context-window";
import * as DateTime from "effect/DateTime";
import { compactWindow } from "./contextPolicy";
import type { defaults } from "./preferences";

// Kept in memory only. A gateway can rotate accounts without exposing that to T3.
export function accountSignature(
  shell: EnvironmentThreadShell,
  config: ServerConfig | undefined | null,
) {
  const provider = config?.providers.find((p) => p.instanceId === shell.providerInstanceId);
  if (
    !provider ||
    provider.driver !== "codex" ||
    !provider.enabled ||
    !provider.installed ||
    provider.status === "error" ||
    provider.status === "disabled" ||
    provider.auth.status === "unauthenticated" ||
    provider.auth.endpointUnknown ||
    !provider.slashCommands.some((c) => c.name === "compact")
  )
    return null;
  const hubs = instanceHubs(provider, config?.usageLimitSources ?? []);
  const routes = hubRoutes(hubs, provider.driver, shell.modelSelection.model);
  const accounts = hubs.flatMap((h) => h.accounts.filter(routes).map((a) => [h.id, a.id])).sort();
  const auth = provider.auth;
  return JSON.stringify([
    provider.instanceId,
    shell.modelSelection.model,
    auth.status,
    auth.type,
    auth.endpoint,
    auth.email,
    auth.profileId,
    auth.workspaceId,
    provider.usageLimits?.credentialFingerprint,
    accounts,
  ]);
}

export function idleMainThread(shell: EnvironmentThreadShell) {
  return (
    shell.latestRun?.status === "completed" &&
    !threadRuntimeIsActive(shell.runtime) &&
    !shell.runtime?.activeRunId &&
    !shell.remoteWorking &&
    !shell.blockedOnThreadWait &&
    !shell.pendingBackgroundTasks.length &&
    !shell.runningSubagentCount &&
    !shell.hasPendingApprovals &&
    !shell.hasPendingUserInput &&
    !shell.pendingGuestMessageCount &&
    !shell.pendingSubagentRequest &&
    !shell.archivedAt &&
    !shell.deletedAt &&
    !shell.settledAt &&
    shell.settledOverride !== "settled" &&
    !shell.snoozedUntil &&
    !shell.handoff &&
    !shell.workflowRun &&
    !shell.delegatedFrom &&
    isListedThreadLineage(shell.lineage)
  );
}

export function eligibleCompaction(
  shell: EnvironmentThreadShell,
  detail: ThreadStructure,
  prefs: typeof defaults,
) {
  if (!prefs.enabled || !prefs.idleCompact || !idleMainThread(shell)) return null;
  const run = detail.runs.find((r) => r.id === shell.latestRun?.runId);
  const provider = detail.providerThreads.find(
    (p) => p.id === detail.thread.activeProviderThreadId,
  );
  if (
    !run ||
    run.status !== "completed" ||
    !run.completedAt ||
    !run.startedAt ||
    !provider ||
    provider.driver !== "codex" ||
    provider.id !== run.providerThreadId ||
    shell.activeProviderThreadId !== provider.id ||
    provider.providerInstanceId !== shell.providerInstanceId ||
    run.providerInstanceId !== shell.providerInstanceId ||
    run.modelSelection.model !== shell.modelSelection.model ||
    detail.thread.modelSelection.model !== shell.modelSelection.model ||
    detail.thread.providerInstanceId !== shell.providerInstanceId ||
    detail.runs.some(
      (r) =>
        r.ordinal > run.ordinal ||
        (!r.completedAt &&
          ["preparing", "queued", "starting", "running", "waiting"].includes(r.status)),
    ) ||
    detail.runtimeRequests.some((r) => r.status === "pending") ||
    detail.contextTransfers.some((t) => t.status === "pending" && t.targetThreadId === shell.id) ||
    detail.turnItems.some((item) => item.type === "compaction" && item.runId === run.id) ||
    deriveThreadPendingBackgroundTasks(detail).length
  )
    return null;
  const item = detail.turnItems.find(
    (m) => m.type === "user_message" && m.messageId === run.userMessageId,
  );
  const message =
    detail.messages.find((m) => m.id === run.userMessageId) ??
    (item?.type === "user_message" ? item : null);
  if (
    !message ||
    message.createdBy === "agent" ||
    message.idleCompaction ||
    message.scheduledTaskId ||
    message.text.trim().toLowerCase().startsWith("/compact")
  )
    return null;
  const usage = latestProviderTurnTokenUsage(keptProviderTurns(detail), detail, provider);
  if (!usage || Date.parse(usage.updatedAt) < DateTime.toEpochMillis(run.startedAt)) return null;
  const timing = compactWindow(
    DateTime.toEpochMillis(run.completedAt),
    Date.parse(usage.updatedAt),
    usage.usedTokens,
    prefs,
  );
  return timing && { ...timing, tokens: usage.usedTokens, runId: run.id };
}
