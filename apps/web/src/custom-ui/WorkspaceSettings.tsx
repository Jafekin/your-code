import { SettingsSection, SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { defaults, useWorkspaceText, useWorkspacePreferences } from "./preferences";

export function WorkspaceSettings() {
  const [prefs, set] = useWorkspacePreferences();
  const copy = useWorkspaceText();
  const labels = {
    enabled: copy.enabled,
    limits: copy.limits,
    limitsBar: copy.limitsBar,
    inlineBar: copy.inlineBar,
    averageLimits: copy.averageLimits,
    context: copy.context,
    sideChats: copy.sideChats,
    agents: copy.agents,
  };
  const restore = window.desktopBridge?.isCustomFrontend?.()
    ? window.desktopBridge.restoreBundledFrontend
    : undefined;
  return (
    <SettingsSection
      id="workspace-enhancements"
      title={copy.heading}
      description={copy.description}
      headerAction={
        <Button size="xs" variant="ghost" onClick={() => set(defaults)}>
          {copy.reset}
        </Button>
      }
    >
      {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
        <SettingsRow
          key={key}
          devicePreference
          title={labels[key]}
          description={
            key === "averageLimits"
              ? copy.averageHint
              : key === "limitsBar"
                ? copy.barHint
                : key === "inlineBar"
                  ? copy.inlineHint
                  : key === "sideChats"
                    ? copy.taskHint
                    : undefined
          }
          control={
            <Switch
              aria-label={labels[key]}
              checked={prefs[key]}
              disabled={
                (key !== "enabled" && !prefs.enabled) ||
                (key === "inlineBar" && !prefs.limitsBar) ||
                (key === "averageLimits" && !prefs.limits && !prefs.limitsBar)
              }
              onCheckedChange={(checked) => set((prev) => ({ ...prev, [key]: checked }))}
            />
          }
        />
      ))}
      {restore && (
        <SettingsRow
          devicePreference
          title={copy.restore}
          description={copy.warning}
          control={
            <Button size="sm" variant="outline" onClick={() => void restore()}>
              {copy.reload}
            </Button>
          }
        />
      )}
    </SettingsSection>
  );
}
