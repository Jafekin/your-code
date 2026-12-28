import { createContext, useContext, useState } from "react";
import * as Schema from "effect/Schema";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useThreadVisibleTurnItems } from "~/state/entities";
import { Button } from "~/components/ui/button";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowAfterDeadlines } from "~/hooks/useDeadline";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cacheRisk, lastExchange } from "./contextPolicy";
import { useWorkspacePreferences, useWorkspaceText } from "./preferences";

export const lockKey = (key: string) => "local:yc:compact-lock:" + key;
export const skipKey = (key: string) => "local:yc:compact-skip:" + key;
export const CodexControls = createContext<{
  threadKey: string;
  onNew?: ((prompt?: string) => void) | undefined;
  onCompact?: (() => void) | undefined;
} | null>(null);

export function useCacheInfo(usage: ContextWindowSnapshot | null) {
  const actions = useContext(CodexControls);
  const [prefs] = useWorkspacePreferences();
  const minute = Date.parse(useNowMinute() + ":00Z");
  const updated = Date.parse(usage?.updatedAt ?? "");
  const now = Math.max(
    minute,
    useNowAfterDeadlines(
      actions && prefs.enabled && prefs.cacheWarning
        ? [updated, updated + prefs.cacheMinutes * 60000, updated + 3600000]
        : [],
    ),
  );
  const copy = useWorkspaceText();
  if (!actions || !prefs.enabled || !prefs.cacheWarning || !usage) return null;
  const info = cacheRisk(
    usage.lastInputTokens == null
      ? usage
      : {
          ...usage,
          inputTokens: usage.lastInputTokens,
          cachedInputTokens: usage.lastCachedInputTokens ?? null,
        },
    prefs,
    now,
  );
  const elapsed =
    info.minutes == null
      ? ""
      : info.minutes < 60
        ? info.minutes + " " + copy.mins
        : Math.floor(info.minutes / 60) +
          " " +
          copy.hrs +
          " " +
          (info.minutes % 60) +
          " " +
          copy.mins;
  return { ...info, elapsed, label: copy[info.level] };
}

export function CompactLock({ threadKey }: { threadKey: string }) {
  const [locked, set] = useLocalStorage(lockKey(threadKey), false, Schema.Boolean);
  const copy = useWorkspaceText();
  return (
    <Button type="button" size="xs" variant="ghost" onClick={() => set(!locked)}>
      {locked ? copy.compactUnlock : copy.compactLock}
    </Button>
  );
}

export function ContextActions() {
  const actions = useContext(CodexControls);
  const copy = useWorkspaceText();
  const [prefs] = useWorkspacePreferences();
  if (!actions) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {actions.onNew && (
        <Button type="button" size="xs" variant="outline" onClick={() => actions.onNew?.()}>
          {copy.freshChat}
        </Button>
      )}
      {actions.onCompact && (
        <Button
          type="button"
          size="xs"
          variant="outline"
          title={copy.compactManual}
          onClick={actions.onCompact}
        >
          {copy.compactNow}
        </Button>
      )}
      {prefs.idleCompact && <CompactLock threadKey={actions.threadKey} />}
    </div>
  );
}

export function CacheWarning({
  usage,
  threadRef,
}: {
  usage: ContextWindowSnapshot;
  threadRef: ScopedThreadRef;
}) {
  const actions = useContext(CodexControls);
  const info = useCacheInfo(usage);
  const copy = useWorkspaceText();
  const [dismissed, setDismissed] = useState("");
  const rows = useThreadVisibleTurnItems(
    actions?.onNew && info?.warn && dismissed !== usage.updatedAt ? threadRef : null,
  );
  if (!actions || !info?.warn || dismissed === usage.updatedAt) return null;
  const messages = rows.flatMap(({ item }) => {
    if (item.type !== "user_message" && item.type !== "assistant_message") return [];
    return [
      {
        role: item.type === "user_message" ? ("user" as const) : ("assistant" as const),
        text: item.text,
        runId: item.runId,
        streaming: item.type === "assistant_message" && item.streaming,
      },
    ];
  });
  const prompt = actions.onNew && lastExchange(messages, copy);
  return (
    <div
      role="status"
      className="mb-1.5 rounded-xl border border-warning/30 bg-warning-surface px-3 py-2 text-xs"
    >
      <div className={info.level === "cacheRisk" ? "text-destructive" : "text-warning-foreground"}>
        {copy.cacheContext} {Math.round(usage.usedTokens / 1000)}K · {copy.cacheIdle} {info.elapsed}{" "}
        · {info.label}
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        {actions.onNew && (
          <Button type="button" variant="outline" size="xs" onClick={() => actions.onNew?.()}>
            {copy.freshChat}
          </Button>
        )}
        {prompt && (
          <Button type="button" variant="outline" size="xs" onClick={() => actions.onNew?.(prompt)}>
            {copy.carryLast}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setDismissed(usage.updatedAt)}
        >
          {copy.stayHere}
        </Button>
      </div>
    </div>
  );
}
