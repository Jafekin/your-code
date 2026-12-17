import { UsageEnvironmentMenu } from "./UsageSourceSettings";
import { byAgentOrder, selectUsageEnvironments } from "./usageSelection";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useAtomValue } from "@effect/atom-react";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import type { EnvironmentId, ScopedThreadRef, ServerProviderUsageWindow } from "@t3tools/contracts";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitAccount,
  providersWithLimits,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useMessages } from "gt-react";
import { ArrowUpRight, ChevronRight, RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { Button } from "~/components/ui/button";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
} from "~/components/usage/usagePagePreferences";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { environmentPresentations } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { useWorkspaceText, useWorkspacePreferences } from "./preferences";
import {
  UsageBar,
  averageReadings,
  displayReading,
  quotaPercent,
  type LimitChip,
} from "./UsageBar";

type LimitsProps = {
  current: ScopedThreadRef | null;
  fallbackEnvironmentId: EnvironmentId | null;
  children: (usageBar: ReactNode) => ReactNode;
};
export function AccountLimits({ current, fallbackEnvironmentId, children }: LimitsProps) {
  const [prefs] = useWorkspacePreferences();
  if (!prefs.enabled || !(prefs.limits || prefs.limitsBar)) return children(null);
  return (
    <LimitsPanel current={current} fallbackEnvironmentId={fallbackEnvironmentId} prefs={prefs}>
      {children}
    </LimitsPanel>
  );
}

function LimitsPanel({
  current,
  fallbackEnvironmentId,
  prefs,
  children,
}: LimitsProps & { prefs: ReturnType<typeof useWorkspacePreferences>[0] }) {
  const { averageLimits: average, limits: panel, limitsBar: bar, inlineBar: inline } = prefs;
  const [popup, setPopup] = useState(false);
  const copy = useWorkspaceText();
  const m = useMessages();
  const all = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const presentations = selectUsageEnvironments(
    all,
    current?.environmentId ?? fallbackEnvironmentId,
    prefs,
  );
  const shell = useQuietThreadShell(current);
  const showUsed = useClientSettings((s) => s.usageLimitsShowUsed);
  const now = Date.parse(useNowMinute() + ":00Z");
  const navigate = useNavigate();
  const [open, setOpen] = useLocalStorage("local:workspace-ui:limits-open", true, Schema.Boolean);
  const visible = bar || (panel && open);
  const refresh = useAtomCommand(serverEnvironment.refreshProviders);
  const quietRefresh = useAtomCommand(serverEnvironment.refreshProviders, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const connected = [...presentations].filter(
    ([, p]) => p.connection.phase === "connected" && p.serverConfig,
  );
  const refreshAll = async () => {
    setBusy(true);
    try {
      await Promise.allSettled(
        connected.map(([environmentId]) =>
          refreshUsageLimits(environmentId, () =>
            refresh({ environmentId, input: { limitsOnly: true, fresh: true } }),
          ),
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  // Share the Usage page's five-minute cooldown in this window.
  const connectedKey = environmentIdsKey(connected.map(([id]) => id));
  const refreshVisible = useEffectEvent(() => {
    if (document.visibilityState !== "visible" || busy) return;
    for (const [environmentId] of connected) {
      void refreshUsageLimits(
        environmentId,
        () => quietRefresh({ environmentId, input: { limitsOnly: true, fresh: false } }),
        true,
      ).catch(() => {
        /* Keep the last server snapshot while disconnected. */
      });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh visible provider quotas through the same throttled calls as the Usage page
  useEffect(() => {
    if (!visible || !connectedKey) return;
    refreshVisible();
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [connectedKey, visible]);
  const showDetails = () => {
    setPopup(false);
    saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
    void navigate({ to: "/usage" });
  };
  const activeKey = shell ? shell.environmentId + ":" + shell.providerInstanceId : null;
  // Prefer the selected environment's instance metadata when several hosts share a login.
  const ordered = new Map(
    [...presentations].sort(
      ([a], [b]) => Number(b === current?.environmentId) - Number(a === current?.environmentId),
    ),
  );
  const rank = byAgentOrder(prefs.usageOrder);
  const accounts = collectLimitAccounts(ordered);
  const byDriver = new Map<string, number[]>();
  const indices = accounts.map((a, i) => {
    const group = byDriver.get(a.driver) ?? [];
    byDriver.set(a.driver, group);
    return group.push(i);
  });
  const missing = [...ordered].flatMap(([id, p]) =>
    providersWithLimits(p.serverConfig?.providers ?? []).flatMap((provider) => {
      const limits = provider.usageLimits;
      if (!limits) return [];
      const notice = limitsNotice(limits, m);
      return notice && (limits.needsUsageAccess || limits.unavailable?.reason === "probeFailed")
        ? [
            {
              key: id + ":" + provider.instanceId,
              driver: provider.driver,
              label:
                provider.displayName ||
                providerClients.get(provider.driver)?.label ||
                provider.driver,
              notice,
              access: limits.needsUsageAccess,
            },
          ]
        : [];
    }),
  );
  const summary = showUsed ? copy.used : copy.left;
  const refreshLabel = copy.refresh;
  const detailsLabel = copy.details;
  const windowRow = (w: ServerProviderUsageWindow) => {
    const n = usageLimitDisplayPercent(remainingPercent(w), showUsed);
    const reset = formatResetsIn(w, now, m, "refill");
    return (
      <LimitMeter
        key={w.id}
        label={w.label}
        value={n}
        used={w.usedPercent}
        alerts={prefs.quotaAlerts}
        note={reset}
      />
    );
  };
  const accountRow = (account: LimitAccount, i: number) => {
    const provider = providerClients.get(account.driver)?.label ?? String(account.driver);
    const alias =
      account.displayName && account.displayName.toLowerCase() !== provider.toLowerCase()
        ? account.displayName
        : null;
    const identity =
      alias && !alias.includes("@")
        ? alias
        : account.email
          ? account.email.slice(0, 2) + "•••"
          : null;
    const name =
      provider + ((byDriver.get(account.driver)?.length ?? 0) > 1 ? " #" + indices[i] : "");
    const source = account.sourceLabel || account.environments.map((e) => e.label).join(", ");
    const currentAccount = activeKey === account.key;
    const hint = [
      name,
      identity,
      account.plan,
      source,
      new Date(account.limits.checkedAt).toLocaleString(),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <SharedTooltipTrigger
        side="right"
        key={account.key}
        label={
          <div className="grid gap-1">
            <span>{hint}</span>
            {account.limits.windows.map((w) => (
              <span key={w.id}>
                {w.label} ·{" "}
                {quotaPercent(
                  w.usedPercent,
                  usageLimitDisplayPercent(remainingPercent(w), showUsed),
                  prefs.quotaAlerts,
                )}{" "}
                {w.resetsAt && new Date(w.resetsAt).toLocaleString()}
              </span>
            ))}
          </div>
        }
        render={
          <button
            type="button"
            onClick={showDetails}
            data-account-index={i}
            className="block w-full cursor-pointer rounded-md px-2 py-1.5 text-start hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset"
          />
        }
      >
        <span className="mb-0.5 flex items-center gap-1.5 text-xs">
          <ProviderInstanceIcon
            driverKind={account.driver}
            displayName={provider}
            className="size-3.5"
            iconClassName="size-3.5"
          />
          <span className="shrink-0 font-medium">{name}</span>
          <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
            {[identity, account.plan].filter(Boolean).join(" · ")}
          </span>
          {currentAccount && (
            <span className="rounded bg-sidebar-foreground/10 px-1 text-3xs">{copy.current}</span>
          )}
        </span>
        {account.limits.windows.map(windowRow)}
      </SharedTooltipTrigger>
    );
  };

  const pools = average ? collectLimitPools(accounts, now) : [];
  const grouped = new Map(
    pools
      .filter((pool) => pool.accounts.length > 1)
      .map((pool) => [
        pool.driver,
        {
          key: pool.driver,
          averaged: true,
          driver: pool.driver,
          name: providerClients.get(pool.driver)?.label ?? String(pool.driver),
          readings: averageReadings(pool, now),
        },
      ]),
  );
  const chips: LimitChip[] = [];
  const rows: ReactNode[] = [];
  accounts.forEach((account, i) => {
    const group = grouped.get(account.driver);
    if (group) {
      if (indices[i] !== 1) return;
      const members = byDriver.get(account.driver)!;
      chips.push(group);
      rows.push(
        <AverageLimits
          key={group.key}
          group={group}
          count={members.length}
          showUsed={showUsed}
          alerts={prefs.quotaAlerts}
        >
          {members.map((j) => accountRow(accounts[j]!, j))}
        </AverageLimits>,
      );
      return;
    }
    const driver = account.driver;
    const provider = providerClients.get(driver)?.label ?? String(driver);
    const name = provider + ((byDriver.get(driver)?.length ?? 0) > 1 ? " #" + indices[i] : "");
    chips.push({
      key: account.key,
      driver,
      name,
      readings: account.limits.windows.map((w) => ({
        id: w.id,
        kind: w.kind,
        resetsAt: w.resetsAt,
        duration: w.windowDurationMins,
        label: w.label,
        used: w.usedPercent,
        count: 1,
      })),
    });
    rows.push(accountRow(account, i));
  });
  for (const a of missing) {
    chips.push({ key: a.key, driver: a.driver, name: a.label, readings: [] });
    rows.push(
      <SharedTooltipTrigger
        key={a.key}
        label={a.notice}
        side="right"
        render={
          <button
            type="button"
            onClick={showDetails}
            className="flex w-full items-center justify-between gap-1 rounded-md px-2 py-1.5 text-2xs hover:bg-accent"
          />
        }
      >
        <span className="truncate">{a.label}</span>
        <span className="shrink-0 text-muted-foreground">
          {a.access ? copy.access : copy.unavailable}
        </span>
      </SharedTooltipTrigger>,
    );
  }
  const entries = chips
    .map((chip, i) => ({ chip, row: rows[i] }))
    .sort((a, b) => rank(a.chip.driver, b.chip.driver));
  const list = (
    <>
      {entries.map((entry) => entry.row)}
      {!accounts.length && !missing.length && (
        <Button size="xs" variant="ghost" className="w-full justify-start" onClick={showDetails}>
          {copy.noData}
        </Button>
      )}
    </>
  );
  const detailsLink = (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={detailsLabel}
      title={detailsLabel}
      onClick={showDetails}
    >
      <ArrowUpRight className="size-3.5" />
    </Button>
  );
  const usageBar = bar ? (
    <UsageBar
      now={now}
      inline={inline}
      chips={entries.map((entry) => entry.chip)}
      showUsed={showUsed}
      opened={popup}
      setOpened={setPopup}
      busy={busy}
      disabled={!connected.length}
      refresh={() => void refreshAll()}
    >
      <div className="mb-1 flex items-center justify-between border-b border-border pb-1 ps-2 text-xs font-medium">
        <span className="shrink-0">{summary}</span>
        <UsageEnvironmentMenu compact />
        {inline && (
          <Button
            size="icon-xs"
            variant="ghost"
            className="ms-auto"
            aria-label={refreshLabel}
            disabled={busy || !connected.length}
            onClick={() => void refreshAll()}
          >
            <RefreshCw className={cn("size-3", busy && "animate-spin")} />
          </Button>
        )}
        {detailsLink}
      </div>
      <div
        data-workspace-limit-details=""
        className="max-h-[55vh] overflow-y-auto overscroll-contain text-xs"
      >
        {list}
      </div>
    </UsageBar>
  ) : null;
  return (
    <>
      {panel && (
        <section
          aria-label={summary}
          data-workspace-limits=""
          className="mx-2 shrink-0 border-t border-sidebar-border pt-1 text-xs text-sidebar-foreground"
        >
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="xs"
              className="min-w-0 flex-1 justify-start"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <ChevronRight className={cn("size-3", open && "rotate-90")} />
              {summary}
              <span className="text-muted-foreground">{accounts.length || null}</span>
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={refreshLabel}
              title={refreshLabel}
              disabled={busy || !connected.length}
              onClick={() => void refreshAll()}
            >
              <RefreshCw className={cn("size-3", busy && "animate-spin")} />
            </Button>
            {detailsLink}
          </div>
          {open && (
            <div className="max-h-[29vh] overflow-y-auto overscroll-contain py-0.5">{list}</div>
          )}
        </section>
      )}
      {!inline && prefs.barSide === "above" && usageBar}
      {children(inline ? usageBar : null)}
      {!inline && prefs.barSide === "below" && usageBar}
    </>
  );
}

function LimitMeter({
  label,
  value,
  used,
  alerts,
  note,
}: {
  label: string;
  value: number;
  used: number;
  alerts: boolean;
  note: string | null;
}) {
  return (
    <span className="flex items-center gap-1.5 text-2xs leading-4 text-muted-foreground tabular-nums">
      <span className="min-w-9 flex-1 truncate">{label}</span>
      {note && (
        <span className="min-w-0 truncate">
          {note.replace(/\s+(?=[天小时分])|(?<=[天时分])\s+/gu, "")}
        </span>
      )}
      <span
        className="h-1 w-[18%] shrink-0 overflow-hidden rounded-full bg-sidebar-foreground/10"
        aria-hidden
      >
        <span
          className="block h-full rounded-full bg-sidebar-foreground/65"
          style={{ width: value + "%" }}
        />
      </span>
      <span className="min-w-8 shrink-0 text-end font-medium text-sidebar-foreground">
        {quotaPercent(used, value, alerts)}
      </span>
    </span>
  );
}

function AverageLimits({
  group,
  count,
  alerts,
  showUsed,
  children,
}: {
  group: LimitChip;
  count: number;
  alerts: boolean;
  showUsed: boolean;
  children: ReactNode;
}) {
  const copy = useWorkspaceText();
  const name = group.name;
  return (
    <details className="group/average" data-workspace-average={group.driver}>
      <summary className="block w-full cursor-pointer list-none rounded-md px-2 py-1.5 hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset">
        <span className="mb-0.5 flex items-center gap-1.5 text-xs">
          <ProviderInstanceIcon
            driverKind={group.driver}
            displayName={name}
            className="size-3.5"
            iconClassName="size-3.5"
          />
          <span className="truncate font-medium">{name}</span>
          <span className="text-2xs text-muted-foreground">
            {copy.average} · {count}
          </span>
          <ChevronRight className="ms-auto size-3 shrink-0 text-muted-foreground group-open/average:rotate-90" />
        </span>
        {group.readings.map((w) => (
          <LimitMeter
            key={w.id}
            label={w.label}
            used={w.used}
            alerts={alerts}
            value={displayReading(w.used, showUsed, true)}
            note={w.count === count ? null : w.count + "/" + count}
          />
        ))}
      </summary>
      <div className="ms-2 border-s border-sidebar-border ps-1">{children}</div>
    </details>
  );
}
