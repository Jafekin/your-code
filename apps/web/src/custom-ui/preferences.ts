import en from "./en.json";
import zh from "./zh.json";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { useLocale } from "gt-react";
import { createContext } from "react";
import { readLocalStorageValue, useLocalStorage } from "~/hooks/useLocalStorage";

export const UI_VERSION = "v0.5.4";
const contextTrial = import.meta.env.VITE_YC_CONTEXT_TRIAL === "1";
export const tokenOptions = [10, 50, 100, 150, 200, 250, 300, 400, 500] as const;
export const maxContextMinutes = 24 * 60;
export const minCountdownSeconds = 15;
const minutes = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: maxContextMinutes }));
// Keep the stored unit in seconds so existing countdowns survive the UI change.
const countdownSeconds = Schema.Finite.check(
  Schema.isBetween({ minimum: minCountdownSeconds, maximum: maxContextMinutes * 60 }),
);
export const USAGE_LAYOUTS = ["auto", "minimal", "horizontal", "windows", "monitor"] as const;
export const SELECTION_TOOLBAR_POSITIONS = [
  "cursor-right",
  "above",
  "below",
  "cursor",
  "off",
] as const;
const on = Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true)));
const stringList = Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([])));
const stringMap = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.withDecodingDefault(Effect.succeed({} as Readonly<Record<string, string>>)),
);
const Preferences = Schema.Struct({
  usageOrder: stringList,
  usagePinnedWindows: stringMap,
  usageHiddenChips: stringList,
  usageScope: Schema.Literals(["all", "current", "selected"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("all" as const)),
  ),
  usageEnvironments: stringList,
  enabled: Schema.Boolean,
  autoCheckFrontend: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  compatibilityAlerts: on,
  cacheWarning: on,
  cacheTokens: Schema.Literals(tokenOptions).pipe(
    Schema.withDecodingDefault(Effect.succeed(200 as const)),
  ),
  cacheMinutes: minutes.pipe(Schema.withDecodingDefault(Effect.succeed(15))),
  idleCompact: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(contextTrial))),
  compactTokens: Schema.Literals(tokenOptions).pipe(
    Schema.withDecodingDefault(Effect.succeed(250 as const)),
  ),
  compactMinutes: minutes.pipe(Schema.withDecodingDefault(Effect.succeed(5))),
  compactCountdown: countdownSeconds.pipe(Schema.withDecodingDefault(Effect.succeed(60))),
  mouseBackToReading: on,
  notifications: on,
  recentScratch: on,
  notificationOrder: Schema.Literals(["original", "recent"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("original" as const)),
  ),
  autoHideCompletions: on,
  unreadSide: on,
  copySide: on,
  promoteSide: on,
  archivePromotedSide: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  sideQuotes: on,
  reportQuotes: on,
  selectionToolbarPosition: Schema.Literals(SELECTION_TOOLBAR_POSITIONS).pipe(
    Schema.withDecodingDefault(Effect.succeed("cursor-right" as const)),
  ),
  composerInside: on,
  usageLayout: Schema.Literals(USAGE_LAYOUTS).pipe(
    Schema.withDecodingDefault(Effect.succeed("auto" as const)),
  ),
  limits: Schema.Boolean,
  limitsBar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  activeAgentFirst: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  paceAlerts: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  quotaAlerts: on,
  averageLimits: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  context: Schema.Boolean,
  sideChats: Schema.Boolean,
  agents: Schema.Boolean,
  inlineBar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  barSide: Schema.Literals(["above", "below"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("below" as const)),
  ),
  barHeight: Schema.NullOr(Schema.Number).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
});
export const defaults: typeof Preferences.Type = {
  enabled: true,
  usageScope: "all",
  usageOrder: [],
  usagePinnedWindows: {},
  usageHiddenChips: [],
  usageEnvironments: [],
  autoCheckFrontend: false,
  compatibilityAlerts: true,
  cacheWarning: true,
  cacheTokens: 200,
  cacheMinutes: 15,
  idleCompact: contextTrial,
  compactTokens: 250,
  compactMinutes: 5,
  compactCountdown: 60,
  mouseBackToReading: true,
  notifications: true,
  recentScratch: true,
  notificationOrder: "original",
  autoHideCompletions: true,
  unreadSide: true,
  copySide: true,
  promoteSide: true,
  archivePromotedSide: false,
  sideQuotes: true,
  reportQuotes: true,
  selectionToolbarPosition: "cursor-right",
  composerInside: true,
  usageLayout: "auto",
  limits: true,
  limitsBar: true,
  activeAgentFirst: false,
  paceAlerts: true,
  quotaAlerts: true,
  averageLimits: false,
  context: true,
  sideChats: true,
  agents: true,
  inlineBar: true,
  barSide: "below",
  barHeight: null,
};
const storageKey = "local:workspace-ui:v1";
export function readWorkspacePreferences() {
  return readLocalStorageValue(storageKey, defaults, Preferences);
}
export function useWorkspacePreferences() {
  return useLocalStorage(storageKey, defaults, Preferences);
}
export function shouldAutoHideCompletions() {
  const prefs = readLocalStorageValue(storageKey, defaults, Preferences);
  return prefs.enabled && prefs.autoHideCompletions;
}
export const TreeOptions = createContext<typeof Preferences.Type | null>(null);

// Local customization labels stay separate from the generated upstream catalogs.
export function useWorkspaceText(): typeof en {
  return useLocale().startsWith("zh") ? zh : en;
}
