import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { secondTick } from "@t3tools/client-runtime/clock";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import * as Schema from "effect/Schema";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useStableCallback } from "~/hooks/useStableCallback";
import {
  getLocalStorageItem,
  useLocalStorage,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";
import { newMessageId } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  useQuietThreadShells,
  useQuietThreadProjection,
  useThreadStatus,
  readThreadShell,
} from "~/state/entities";
import { environmentServerConfigsAtom } from "~/state/server";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { environmentThreadDetails, threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { isInternalIconGenThread } from "./project-icon-gen/store";
import {
  useWorkspacePreferences,
  readWorkspacePreferences,
  useWorkspaceText,
  type defaults,
} from "./preferences";
import { lockKey, skipKey, CompactLock } from "./contextControls";
import { canStartCountdown, maxIdle } from "./contextPolicy";
import { accountSignature, eligibleCompaction, idleMainThread } from "./idlePolicy";

const useSlots = create<ReadonlyMap<string, HTMLDivElement>>(() => new Map());

export function CountdownSlot({ threadKey }: { threadKey: string }) {
  const attach = useStableCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    useSlots.setState((slots) => new Map(slots).set(threadKey, node), true);
    return () =>
      useSlots.setState((slots) => {
        if (slots.get(threadKey) !== node) return slots;
        const next = new Map(slots);
        next.delete(threadKey);
        return next;
      }, true);
  });
  return <div ref={attach} />;
}

export function CodexIdleWatcher() {
  const [prefs] = useWorkspacePreferences();
  return prefs.enabled && prefs.idleCompact && navigator.locks ? (
    <ObservedThreads prefs={prefs} />
  ) : null;
}

type Prefs = typeof defaults;
type Job = { shell: EnvironmentThreadShell; prefs: Prefs; signature: string };
type Ticket = NonNullable<ReturnType<typeof eligibleCompaction>>;

function ObservedThreads({ prefs }: { prefs: Prefs }) {
  const shells = useQuietThreadShells();
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const configs = useAtomValue(environmentServerConfigsAtom);
  const now = Date.parse(useNowMinute() + ":00Z");
  return (
    <div className="pointer-events-none fixed right-3 bottom-3 z-50 flex max-h-[60vh] w-96 max-w-[94vw] flex-col gap-2 overflow-y-auto">
      {shells.map((shell) => {
        const run = shell.latestRun;
        if (
          !run ||
          !live.has(shell.environmentId) ||
          !isListedThreadLineage(shell.lineage) ||
          shell.archivedAt ||
          shell.deletedAt ||
          isInternalIconGenThread(shell) ||
          !(
            run.status === "running" ||
            (run.status === "completed" &&
              run.completedAt &&
              Date.parse(run.completedAt) + maxIdle(prefs.compactMinutes) > now)
          )
        )
          return null;
        const signature = accountSignature(shell, configs.get(shell.environmentId));
        if (!signature) return null;
        return (
          <ObservedRun
            key={JSON.stringify([shell.environmentId, shell.id, run.runId])}
            shell={shell}
            signature={signature}
            prefs={prefs}
          />
        );
      })}
    </div>
  );
}

// A completed row discovered at boot, on reconnect or when the switch is enabled
// must never arm a timer. Changing the provider or account invalidates this run.
function ObservedRun(job: Job) {
  const { shell, signature } = job;
  const [initial, setInitial] = useState(() =>
    shell.latestRun?.status === "running" ? signature : null,
  );
  if (initial && signature !== initial) setInitial(null);
  if (!initial || initial !== signature || !idleMainThread(shell)) return null;
  return <IdleRun {...job} />;
}

function IdleRun(job: Job) {
  const { shell, prefs } = job;
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const key = scopedThreadKey(ref);
  const [locked] = useLocalStorage(lockKey(key), false, Schema.Boolean);
  const [skip] = useLocalStorage(skipKey(key), "", Schema.String);
  const target = locked || skip === shell.latestRun?.runId ? null : ref;
  const detail = useQuietThreadProjection(target)?.projection;
  const status = useThreadStatus(target);
  const draft = useComposerDraftStore((s) => s.getComposerDraft(ref));
  const changed =
    draft?.modelSelectionExplicit &&
    draft.activeProvider &&
    (draft.activeProvider !== shell.providerInstanceId ||
      draft.modelSelectionByProvider[draft.activeProvider]?.model !== shell.modelSelection.model);
  const ticket =
    !changed &&
    !locked &&
    skip !== shell.latestRun?.runId &&
    !composerDraftHasUserContent(draft) &&
    detail &&
    status === "live"
      ? eligibleCompaction(shell, detail, prefs)
      : null;
  const ready = useDeadlinePassed(ticket?.start ?? null);
  if (!ticket || !ready) return null;
  return <Countdown {...job} key={ticket.start} ticket={ticket} threadKey={key} />;
}

function recheck(job: Job, ticket: Ticket) {
  const ref = scopeThreadRef(job.shell.environmentId, job.shell.id);
  const shell = readThreadShell(ref);
  const { environmentId, threadId } = ref;
  const draft = useComposerDraftStore.getState().getComposerDraft(ref);
  const registry = appAtomRegistry;
  if (
    !shell ||
    !registry.get(liveShellEnvironmentIdsAtom).has(environmentId) ||
    registry.get(environmentThreadDetails.statusAtom(ref)) !== "live" ||
    registry.get(threadEnvironment.pendingThreadIdsAtom(environmentId)).has(threadId) ||
    accountSignature(shell, registry.get(environmentServerConfigsAtom).get(environmentId)) !==
      job.signature ||
    composerDraftHasUserContent(draft) ||
    (draft?.modelSelectionExplicit &&
      draft.activeProvider &&
      (draft.activeProvider !== shell.providerInstanceId ||
        draft.modelSelectionByProvider[draft.activeProvider]?.model !== shell.modelSelection.model))
  )
    return false;
  const detail = registry.get(environmentThreadDetails.quietThreadAtom(ref))?.projection;
  const check = detail && eligibleCompaction(shell, detail, readWorkspacePreferences());
  return (
    check &&
    check.runId === ticket.runId &&
    check.start === ticket.start &&
    check.due === ticket.due &&
    Date.now() < check.expires
  );
}

// The marker is durable across windows and written before sending. A lost reply
// must not cause another dispatch, even after the browser releases the lock.
export async function claimCompaction(key: string, runId: string, valid: () => boolean) {
  return navigator.locks.request(skipKey(key), () => {
    if (
      getLocalStorageItem(lockKey(key), Schema.Boolean) ||
      getLocalStorageItem(skipKey(key), Schema.String) === runId ||
      !valid()
    )
      return false;
    writeLocalStorageValue(skipKey(key), runId, "", Schema.String);
    return getLocalStorageItem(skipKey(key), Schema.String) === runId;
  });
}

function Countdown(job: Job & { ticket: Ticket; threadKey: string }) {
  const { threadKey, ticket } = job;
  const slot = useSlots((slots) => slots.get(threadKey));
  const [armed] = useState(() => canStartCountdown(ticket, Date.now()));
  if (!armed) return null;
  return <ActiveCountdown key={threadKey} {...job} slot={slot} />;
}

function ActiveCountdown(
  job: Job & { ticket: Ticket; threadKey: string; slot: HTMLDivElement | undefined },
) {
  const { shell, threadKey, ticket, slot } = job;
  const copy = useWorkspaceText();
  const now = useSyncExternalStore(secondTick.subscribe, secondTick.getSnapshot);
  const due = useDeadlinePassed(ticket.due) || now >= ticket.due;
  const start = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const send = useStableCallback(async () => {
    const failed = () =>
      toastManager.add({ type: "error", title: copy.compactFailed, description: shell.title });
    try {
      if (!(await claimCompaction(threadKey, ticket.runId, () => Boolean(recheck(job, ticket)))))
        return;
      const result = await start({
        environmentId: shell.environmentId,
        input: {
          threadId: shell.id,
          message: { messageId: newMessageId(), role: "user", text: "/compact", attachments: [] },
          modelSelection: shell.modelSelection,
          runtimeMode: shell.runtimeMode,
          interactionMode: shell.interactionMode,
          dispatchMode: "start",
          resendAfterSocketLoss: false,
        },
      });
      if (result._tag === "Failure") failed();
    } catch {
      failed();
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dispatch one live, revalidated timer through the app command API
  useEffect(() => {
    if (due) void send();
  }, [due, send]);
  if (due) return null;
  const banner = (
    <div className="pointer-events-auto mb-1.5 rounded-xl border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
      {!slot && <div className="truncate font-medium">{shell.title}</div>}
      <div className="tabular-nums">
        {copy.cacheContext} {Math.round(ticket.tokens / 1000)}K ·{" "}
        {Math.max(1, Math.ceil((ticket.due - now) / 1000))} {copy.secs} {copy.compactSoon}
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        <Button
          type="button"
          variant="outline"
          size="xs"
          title={copy.compactManual}
          onClick={() => void send()}
        >
          {copy.compactNow}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() =>
            writeLocalStorageValue(skipKey(threadKey), String(ticket.runId), "", Schema.String)
          }
        >
          {copy.compactSkip}
        </Button>
        <CompactLock threadKey={threadKey} />
      </div>
    </div>
  );
  return slot ? createPortal(banner, slot) : banner;
}
