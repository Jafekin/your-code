import type { EnvironmentId } from "@t3tools/contracts";
import type { defaults } from "./preferences";

export interface UsageSelectionReading {
  readonly id: string;
  readonly kind: "session" | "weekly" | "monthly" | "other";
  readonly used: number;
}

export interface UsageSelectionChip<
  TReading extends UsageSelectionReading = UsageSelectionReading,
> {
  readonly key: string;
  readonly driver: string;
  readonly averaged?: boolean;
  readonly pinnedWindowId?: string | undefined;
  readonly readings: readonly TReading[];
}

export type UsageBarSelectionPrefs = Pick<
  typeof defaults,
  "usagePinnedWindows" | "usageHiddenChips"
>;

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

// Hash raw account keys (which may contain emails or credential fingerprints)
// before persisting bottom-bar selections to localStorage.
export function usageChipStorageKey(chip: {
  readonly key: string;
  readonly driver: string;
  readonly averaged?: boolean;
}): string {
  if (chip.averaged) return `avg:${chip.driver}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < chip.key.length; i += 1) {
    const code = chip.key.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
  }
  const hash = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  return `${chip.driver}:${hash}`;
}

export function getPinnedUsageWindowId(
  storageKey: string,
  prefs: UsageBarSelectionPrefs,
): string | null {
  const value = prefs.usagePinnedWindows[storageKey];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function isUsageChipHidden(storageKey: string, prefs: UsageBarSelectionPrefs): boolean {
  return prefs.usageHiddenChips.includes(storageKey);
}

export function hasCustomUsageBarSelection(prefs: UsageBarSelectionPrefs): boolean {
  return Object.keys(prefs.usagePinnedWindows).length > 0 || prefs.usageHiddenChips.length > 0;
}

export function togglePinnedUsageWindow(
  prefs: UsageBarSelectionPrefs,
  storageKey: string,
  windowId: string,
): UsageBarSelectionPrefs {
  if (!storageKey || !windowId) return prefs;
  const nextWindows: Record<string, string> = { ...prefs.usagePinnedWindows };
  let nextHidden = [...prefs.usageHiddenChips];
  if (nextWindows[storageKey] === windowId) {
    delete nextWindows[storageKey];
  } else {
    nextWindows[storageKey] = windowId;
    nextHidden = nextHidden.filter((key) => key !== storageKey);
  }
  return {
    usagePinnedWindows: nextWindows,
    usageHiddenChips: nextHidden,
  };
}

export function toggleHiddenUsageChip(
  prefs: UsageBarSelectionPrefs,
  storageKey: string,
): UsageBarSelectionPrefs {
  if (!storageKey) return prefs;
  const hidden = prefs.usageHiddenChips.includes(storageKey);
  return {
    usagePinnedWindows: prefs.usagePinnedWindows,
    usageHiddenChips: hidden
      ? prefs.usageHiddenChips.filter((key) => key !== storageKey)
      : [...prefs.usageHiddenChips, storageKey],
  };
}

export function applyUsageBarSelection<TChip extends UsageSelectionChip>(
  chips: readonly TChip[],
  prefs: UsageBarSelectionPrefs,
): TChip[] {
  const hidden = new Set(prefs.usageHiddenChips);
  const result: TChip[] = [];
  for (const chip of chips) {
    const storageKey = usageChipStorageKey(chip);
    if (hidden.has(storageKey)) continue;
    const pinnedWindowId = getPinnedUsageWindowId(storageKey, prefs);
    result.push(pinnedWindowId ? { ...chip, pinnedWindowId } : chip);
  }
  return result;
}

function peakReading<TReading extends UsageSelectionReading>(
  readings: readonly TReading[],
): TReading | null {
  return readings.reduce<TReading | null>(
    (highest, current) => (!highest || current.used > highest.used ? current : highest),
    null,
  );
}

export function resolveUsageChipReadings<TChip extends UsageSelectionChip>(
  chip: TChip,
): {
  readonly chip: TChip;
  readonly highest: TChip["readings"][number] | null;
  readonly selected: TChip["readings"][number][];
} {
  type TReading = TChip["readings"][number];
  const readings = chip.readings as readonly TReading[];
  if (chip.pinnedWindowId) {
    const pinned = readings.find((reading) => reading.id === chip.pinnedWindowId) ?? null;
    if (pinned) {
      return { chip, highest: pinned, selected: [pinned] };
    }
  }
  const highest = peakReading(readings);
  const session = peakReading(readings.filter((reading) => reading.kind === "session"));
  const weekly = peakReading(readings.filter((reading) => reading.kind === "weekly"));
  const selected = [session, weekly].filter((reading): reading is TReading => reading !== null);
  if (!selected.length && highest) selected.push(highest);
  return { chip, highest, selected };
}
