import en from "./en.json";
import zh from "./zh.json";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { useLocale } from "gt-react";
import { createContext } from "react";
import { useLocalStorage } from "~/hooks/useLocalStorage";

export const UI_VERSION = "v0.3.1";
export const USAGE_LAYOUTS = ["auto", "minimal", "horizontal", "windows", "monitor"] as const;
const on = Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true)));
const stringList = Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([])));
const Preferences = Schema.Struct({
  usageOrder: stringList,
  usageScope: Schema.Literals(["all", "current", "selected"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("all" as const)),
  ),
  usageEnvironments: stringList,
  enabled: Schema.Boolean,
  notifications: on,
  unreadSide: on,
  copySide: on,
  sideQuotes: on,
  reportQuotes: on,
  composerInside: on,
  usageLayout: Schema.Literals(USAGE_LAYOUTS).pipe(
    Schema.withDecodingDefault(Effect.succeed("auto" as const)),
  ),
  limits: Schema.Boolean,
  limitsBar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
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
  usageEnvironments: [],
  notifications: true,
  unreadSide: true,
  copySide: true,
  sideQuotes: true,
  reportQuotes: true,
  composerInside: true,
  usageLayout: "auto",
  limits: true,
  limitsBar: true,
  quotaAlerts: true,
  averageLimits: false,
  context: true,
  sideChats: true,
  agents: true,
  inlineBar: true,
  barSide: "below",
  barHeight: null,
};
export function useWorkspacePreferences() {
  return useLocalStorage("local:workspace-ui:v1", defaults, Preferences);
}
export const TreeOptions = createContext<typeof Preferences.Type | null>(null);

// Local customization labels stay separate from the generated upstream catalogs.
export function useWorkspaceText(): typeof en {
  return useLocale().startsWith("zh") ? zh : en;
}
