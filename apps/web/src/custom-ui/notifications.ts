import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useState } from "react";
import { resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import { useUiStateStore } from "~/uiStateStore";

function key(t: EnvironmentThreadShell) {
  return scopedThreadKey(scopeThreadRef(t.environmentId, t.id));
}
type Visits = Readonly<Record<string, string | undefined>>;
export function unreadResult(t: EnvironmentThreadShell, visits: Visits) {
  if (
    t.latestRun?.status !== "completed" ||
    !t.latestRun.completedAt ||
    threadRuntimeIsActive(t.runtime)
  )
    return false;
  const lastVisitedAt = resolveThreadLastVisitedAt(t.lastVisitedAt, visits[key(t)]);
  // null is an explicit never-visited watermark. Undefined belongs to legacy environments.
  return t.lastVisitedAt === null || hasUnseenCompletion({ latestRun: t.latestRun, lastVisitedAt });
}
// Resolve activity once per row. Reading a thread does not change its activity.
export function byRecentActivity(threads: readonly EnvironmentThreadShell[]) {
  return threads
    .map((thread) => ({
      thread,
      at: Date.parse(resolveThreadActivityTimestamp(thread) ?? thread.createdAt) || 0,
    }))
    .sort((a, b) => b.at - a.at)
    .map(({ thread }) => thread);
}

export function usePriorityThreads(
  pinned: readonly EnvironmentThreadShell[],
  active: readonly EnvironmentThreadShell[],
  working: readonly EnvironmentThreadShell[],
  enabled: boolean,
  shownKey: string | null,
) {
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  // Hold only a completion that was unread while shown. Opening old history
  // must not promote it, and a new run must use its own status.
  const [held, setHeld] = useState<{ key: string; runId: string } | null>(null);
  let nextHeld: typeof held = null;
  let unread = 0;
  const pending: EnvironmentThreadShell[] = [];
  const running: EnvironmentThreadShell[] = [];
  for (const t of [...pinned, ...active, ...working]) {
    const unreadCompletion = unreadResult(t, visits);
    const needsAttention =
      unreadCompletion ||
      t.hasPendingApprovals ||
      t.hasPendingUserInput ||
      t.pendingSubagentRequest;
    if (needsAttention) unread++;
    const keepShown =
      enabled &&
      shownKey !== null &&
      t.latestRun?.status === "completed" &&
      held?.key === shownKey &&
      held.runId === t.latestRun.runId &&
      !threadRuntimeIsActive(t.runtime) &&
      key(t) === shownKey;
    if (keepShown) nextHeld = held;
    else if (
      enabled &&
      shownKey !== null &&
      unreadCompletion &&
      t.latestRun &&
      key(t) === shownKey
    ) {
      nextHeld = { key: shownKey, runId: t.latestRun.runId };
    }
    if (needsAttention || keepShown) pending.push(t);
    else if (
      threadRuntimeIsActive(t.runtime) ||
      (t.runtime?.status === "idle" && t.pendingBackgroundTasks.length > 0) ||
      t.remoteWorking ||
      (t.runningSubagentCount ?? 0) > 0
    )
      running.push(t);
  }
  if (nextHeld !== held) setHeld(nextHeld);
  const threads = enabled ? [...byRecentActivity(pending), ...byRecentActivity(running)] : [];
  return { threads, keys: new Set(threads.map(key)), unread };
}
