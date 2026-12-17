import en from "./en.json";
import zh from "./zh.json";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { useLocale } from "gt-react";
import { createContext } from "react";
import { useLocalStorage } from "~/hooks/useLocalStorage";

const Preferences = Schema.Struct({
  enabled: Schema.Boolean,
  limits: Schema.Boolean,
  limitsBar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  averageLimits: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  context: Schema.Boolean,
  sideChats: Schema.Boolean,
  agents: Schema.Boolean,
  inlineBar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
});
export const defaults: typeof Preferences.Type = {
  enabled: true,
  limits: true,
  limitsBar: true,
  averageLimits: false,
  context: true,
  sideChats: true,
  agents: true,
  inlineBar: true,
};
export function useWorkspacePreferences() {
  return useLocalStorage("local:workspace-ui:v1", defaults, Preferences);
}
export const TreeOptions = createContext<typeof Preferences.Type | null>(null);

// Local customization labels stay separate from the generated upstream catalogs.
export function useWorkspaceText(): typeof en {
  return useLocale().startsWith("zh") ? zh : en;
}
