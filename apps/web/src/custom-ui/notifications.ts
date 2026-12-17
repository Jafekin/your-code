import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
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
export function usePriorityThreads(
  pinned: readonly EnvironmentThreadShell[],
  active: readonly EnvironmentThreadShell[],
  working: readonly EnvironmentThreadShell[],
  enabled: boolean,
) {
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const pending: EnvironmentThreadShell[] = [];
  const running: EnvironmentThreadShell[] = [];
  for (const t of [...pinned, ...active, ...working]) {
    if (
      unreadResult(t, visits) ||
      t.hasPendingApprovals ||
      t.hasPendingUserInput ||
      t.pendingSubagentRequest
    )
      pending.push(t);
    else if (
      threadRuntimeIsActive(t.runtime) ||
      (t.runtime?.status === "idle" && t.pendingBackgroundTasks.length > 0) ||
      t.remoteWorking ||
      (t.runningSubagentCount ?? 0) > 0
    )
      running.push(t);
  }
  const when = (t: EnvironmentThreadShell) =>
    Date.parse(resolveThreadActivityTimestamp(t) ?? t.createdAt);
  const newest = (a: EnvironmentThreadShell, b: EnvironmentThreadShell) => when(b) - when(a);
  const threads = enabled ? [...pending.sort(newest), ...running.sort(newest)] : [];
  return { threads, keys: new Set(threads.map(key)), unread: pending.length };
}
