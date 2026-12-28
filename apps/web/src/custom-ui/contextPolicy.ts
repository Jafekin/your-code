import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { defaults } from "./preferences";
import type { ChatMessage } from "~/types";

type Policy = typeof defaults;
export const minute = 60_000;
// Allow the requested wait even for long timers, but reject usage that was
// already stale when the reply completed.
export function maxIdle(compactMinutes: number) {
  return Math.max(10, compactMinutes + 5) * minute;
}

export function cacheRisk(
  usage: Pick<
    ContextWindowSnapshot,
    "updatedAt" | "usedTokens" | "inputTokens" | "cachedInputTokens"
  >,
  prefs: Pick<Policy, "cacheTokens" | "cacheMinutes">,
  now: number,
) {
  const age = now - Date.parse(usage.updatedAt);
  const minutes = age >= 0 ? Math.floor(age / minute) : null;
  const { inputTokens, cachedInputTokens } = usage;
  const hit =
    inputTokens != null &&
    inputTokens > 0 &&
    cachedInputTokens != null &&
    cachedInputTokens >= 0 &&
    cachedInputTokens <= inputTokens
      ? ((100 * cachedInputTokens) / inputTokens).toFixed(1)
      : null;
  const large = usage.usedTokens >= prefs.cacheTokens * 1000;
  const warn = large && minutes !== null && minutes >= prefs.cacheMinutes;
  const level =
    minutes === null
      ? "cacheUnknown"
      : warn && minutes >= 60
        ? "cacheRisk"
        : minutes >= prefs.cacheMinutes
          ? "cacheMaybe"
          : hit === null
            ? "cacheUnknown"
            : cachedInputTokens === 0 && large
              ? "cacheMaybe"
              : "cacheRecent";
  return { minutes, hit, warn, level } as const;
}

// Carry text only. Never stage attachments, tool output or a command as the first line.
export function lastExchange(
  messages: readonly Pick<ChatMessage, "text" | "role" | "streaming" | "runId">[],
  copy: { carryHint: string; lastQuestion: string; lastAnswer: string },
) {
  const last = messages.findLast((m) => m.role === "assistant" || m.role === "user");
  if (!last?.runId || last.role !== "assistant" || last.streaming || !last.text.trim()) return null;
  const question = messages.findLast((m) => m.role === "user" && m.runId === last.runId);
  if (!question || question.text.trim().startsWith("/")) return null;
  return [
    copy.carryHint,
    copy.lastQuestion + "\n" + question.text.trim(),
    copy.lastAnswer + "\n" + last.text.trim(),
    "",
  ].join("\n\n");
}

export function compactWindow(
  completed: number,
  updated: number,
  tokens: number,
  prefs: Pick<Policy, "compactTokens" | "compactMinutes" | "compactCountdown">,
) {
  if (
    !Number.isFinite(completed) ||
    !Number.isFinite(updated) ||
    !Number.isFinite(tokens) ||
    tokens < prefs.compactTokens * 1000
  )
    return null;
  const due = completed + prefs.compactMinutes * minute;
  // Never start a late countdown on resume. The last provider request may predate
  // completion by minutes if a long tool or background task finished the run.
  const expires = Math.min(updated + maxIdle(prefs.compactMinutes), due + 10_000);
  if (expires <= due) return null;
  return { start: Math.max(completed, due - prefs.compactCountdown * 1000), due, expires };
}

export function canStartCountdown(
  window: NonNullable<ReturnType<typeof compactWindow>>,
  now: number,
) {
  return now >= window.start && now < window.due && now < window.start + 10_000;
}
