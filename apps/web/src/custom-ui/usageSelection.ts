import type { EnvironmentId } from "@t3tools/contracts";
import type { defaults } from "./preferences";

export function selectUsageEnvironments<T>(
  all: ReadonlyMap<EnvironmentId, T>,
  current: EnvironmentId | null,
  prefs: Pick<typeof defaults, "usageScope" | "usageEnvironments">,
) {
  if (prefs.usageScope === "all") return all;
  const selected = new Set(prefs.usageEnvironments);
  return new Map(
    [...all].filter(([id]) => (prefs.usageScope === "current" ? id === current : selected.has(id))),
  );
}

// Unranked agents keep discovery order. Store driver ids, never logins or account keys.
export function byAgentOrder(order: readonly string[]) {
  const ranks = new Map(order.map((driver, index) => [driver, index]));
  return (a: string, b: string) => (ranks.get(a) ?? order.length) - (ranks.get(b) ?? order.length);
}
