import { useAtomValue } from "@effect/atom-react";
import { collectLimitAccounts, providersWithLimits } from "@t3tools/shared/usageLimits";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuSeparator,
  MenuPopup,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { environmentPresentations } from "~/state/presentation";
import { useWorkspacePreferences, useWorkspaceText } from "./preferences";
import { byAgentOrder } from "./usageSelection";

export function UsageEnvironmentMenu({ compact = false }: { compact?: boolean }) {
  const all = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [prefs, set] = useWorkspacePreferences();
  const copy = useWorkspaceText();
  const choices = new Map<string, string>();
  for (const [id, p] of all) choices.set(id, p.entry.target.label);
  const selected = prefs.usageScope === "selected" ? prefs.usageEnvironments : [];
  for (const id of selected)
    if (!choices.has(id)) choices.set(id, copy.unavailableEnv + " · " + id.slice(-6));
  const label =
    prefs.usageScope === "all"
      ? copy.allEnvs
      : prefs.usageScope === "current"
        ? copy.currentEnv
        : selected.length === 1
          ? choices.get(selected[0]!)
          : copy.selectedEnvs + " · " + selected.length;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant={compact ? "ghost" : "outline"}
            size={compact ? "xs" : "sm"}
            disabled={!prefs.enabled}
            aria-label={copy.source + " · " + label}
            className={compact ? "min-w-0 max-w-36" : "w-full justify-between sm:w-52"}
          />
        }
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3.5 shrink-0" />
      </MenuTrigger>
      <MenuPopup align="end">
        {(["all", "current"] as const).map((scope) => (
          <MenuCheckboxItem
            key={scope}
            checked={prefs.usageScope === scope}
            onCheckedChange={() =>
              set((prev) => ({ ...prev, usageScope: scope, usageEnvironments: [] }))
            }
          >
            {scope === "all" ? copy.allEnvs : copy.currentEnv}
          </MenuCheckboxItem>
        ))}
        {choices.size > 0 && <MenuSeparator />}
        {[...choices].map(([id, name]) => (
          <MenuCheckboxItem
            key={id}
            closeOnClick={false}
            checked={selected.includes(id)}
            disabled={selected.length === 1 && selected[0] === id}
            onCheckedChange={(checked) =>
              set((prev) => {
                const ids = prev.usageScope === "selected" ? prev.usageEnvironments : [];
                const next = checked
                  ? [...new Set([...ids, id])]
                  : ids.filter((value) => value !== id);
                return next.length
                  ? { ...prev, usageScope: "selected", usageEnvironments: next }
                  : prev;
              })
            }
          >
            <span className="max-w-60 truncate">{name}</span>
          </MenuCheckboxItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

export function UsageSourceSettings() {
  const all = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [prefs, set] = useWorkspacePreferences();
  const copy = useWorkspaceText();
  const drivers = new Set(collectLimitAccounts(all).map((account) => account.driver));
  for (const p of all.values()) {
    for (const provider of providersWithLimits(p.serverConfig?.providers ?? [])) {
      const limits = provider.usageLimits;
      if (limits?.needsUsageAccess || limits?.unavailable?.reason === "probeFailed")
        drivers.add(provider.driver);
    }
  }
  const ordered = [...drivers].sort(byAgentOrder(prefs.usageOrder));
  const move = (index: number, delta: number) => {
    const next = ordered.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    // Keep unavailable agents' positions so a reconnect restores their priority.
    const result = [...prefs.usageOrder, ...ordered.filter((id) => !prefs.usageOrder.includes(id))];
    const visible = new Set<string>(ordered);
    let i = 0;
    const usageOrder = result.map((id) => (visible.has(id) ? next[i++]! : id));
    set((prev) => ({ ...prev, usageOrder }));
  };
  return (
    <>
      <SettingsRow
        devicePreference
        title={copy.source}
        description={copy.sourceHint}
        control={<UsageEnvironmentMenu />}
      />
      <SettingsRow
        devicePreference
        title={copy.usageOrder}
        description={copy.orderHint}
        control={
          <Button
            size="xs"
            variant="ghost"
            disabled={!prefs.enabled || !prefs.usageOrder.length}
            onClick={() => set((prev) => ({ ...prev, usageOrder: [] }))}
          >
            {copy.restoreOrder}
          </Button>
        }
      >
        <ol className="my-2 divide-y divide-border/50" data-usage-order="">
          {!ordered.length && (
            <li className="py-1 text-xs text-muted-foreground">{copy.noAgents}</li>
          )}
          {ordered.map((driver, index) => {
            const label = providerClients.get(driver)?.label ?? String(driver);
            return (
              <li key={driver} data-agent-order={driver} className="flex items-center gap-2 py-1.5">
                <span className="w-4 text-center text-xs text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                <ProviderInstanceIcon
                  driverKind={driver}
                  displayName={label}
                  className="size-4"
                  iconClassName="size-4"
                />
                <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
                {([-1, 1] as const).map((delta) => {
                  const Icon = delta < 0 ? ArrowUp : ArrowDown;
                  const hint = (delta < 0 ? copy.earlier : copy.later) + " · " + label;
                  return (
                    <SharedTooltipTrigger
                      key={delta}
                      label={hint}
                      render={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={hint}
                          disabled={
                            !prefs.enabled || index + delta < 0 || index + delta >= ordered.length
                          }
                          onClick={() => move(index, delta)}
                        >
                          <Icon className="size-4" />
                        </Button>
                      }
                    />
                  );
                })}
              </li>
            );
          })}
        </ol>
      </SettingsRow>
    </>
  );
}
