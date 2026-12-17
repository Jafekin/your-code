import type { LimitAccount, LimitPool } from "@t3tools/shared/usageLimits";
import { ChevronUp, RefreshCw, Gauge } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { useWorkspaceText, useWorkspacePreferences } from "./preferences";

export interface Reading {
  id: string;
  kind: "session" | "weekly" | "monthly" | "other";
  resetsAt?: string | undefined;
  duration?: number | undefined;
  label: string;
  used: number;
  count: number;
}

export interface LimitChip {
  key: string;
  driver: LimitAccount["driver"];
  name: string;
  averaged?: boolean;
  readings: readonly Reading[];
}

export function averageReadings(pool: LimitPool, now: number): Reading[] {
  return pool.windows.map((w) => {
    // Match the native groups, but average raw reports without plan weights or weekly cap masking.
    const sum = w.members.reduce((total, { account, window }) => {
      const raw = account.limits.windows.find(
        (item) => item.id === window.id && item.kind === window.kind,
      )!;
      return total + raw.usedPercent;
    }, 0);
    const resets = w.members
      .flatMap(({ account, window }) => {
        const at = account.limits.windows.find(
          (r) => r.id === window.id && r.kind === window.kind,
        )?.resetsAt;
        return at && Date.parse(at) > now ? [at] : [];
      })
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return {
      kind: w.kind,
      duration: w.members[0]?.window.windowDurationMins,
      resetsAt: resets[0],
      id: w.kind + ":" + w.id,
      label: w.label,
      used: sum / w.members.length,
      count: w.members.length,
    };
  });
}

export function displayReading(used: number, showUsed: boolean, averaged: boolean) {
  if (!averaged) {
    const left = Math.round(100 - used);
    return showUsed ? 100 - left : left;
  }
  return Math.round((showUsed ? used : 100 - used) * 10) / 10;
}

function countdown(at: string | undefined, now: number) {
  if (!at || !Number.isFinite(Date.parse(at))) return "--";
  const minutes = Math.max(0, Math.ceil((Date.parse(at) - now) / 60000));
  if (minutes >= 1440)
    return Math.floor(minutes / 1440) + "d " + Math.floor((minutes % 1440) / 60) + "h";
  if (minutes >= 60)
    return Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m";
  return minutes + "m";
}
function peak(readings: readonly Reading[]) {
  return readings.reduce<Reading | null>((a, b) => (!a || b.used > a.used ? b : a), null);
}
export function UsageBar({
  now,
  chips,
  inline,
  showUsed,
  refresh,
  busy,
  disabled,
  children,
  opened,
  setOpened,
}: {
  now: number;
  inline: boolean;
  chips: readonly LimitChip[];
  showUsed: boolean;
  refresh: () => void;
  busy: boolean;
  disabled: boolean;
  children: ReactNode;
  opened: boolean;
  setOpened: (open: boolean) => void;
}) {
  const copy = useWorkspaceText();

  const [prefs] = useWorkspacePreferences();
  const [width, setWidth] = useState(0);
  const observe = (node: HTMLDivElement | null) => {
    if (!node) return;
    return observeResize(node, ([entry]) => {
      if (entry)
        setWidth(
          entry.contentRect.width /
            parseFloat(getComputedStyle(node.ownerDocument.documentElement).fontSize),
        );
    });
  };
  const unit = showUsed ? copy.barUsed : copy.barLeft;

  const wanted = prefs.usageLayout;
  const advanced = wanted === "monitor" || wanted === "windows";
  const available = width > 0 ? width : 15;

  const minimum = wanted === "monitor" ? 5.95 : wanted === "windows" ? 4.7 : 3.6;
  const columns = Math.max(1, chips.length);
  const keepDetails =
    advanced && available < minimum * columns + 1.65 && available >= minimum * columns;
  const showRefresh = !inline || (wanted !== "minimal" && !keepDetails && available >= 5.5);
  const showUnit =
    (!inline || wanted === "horizontal") && !advanced && wanted !== "minimal" && available >= 6.5;
  const space = available - (showRefresh ? 1.25 : 0) - (showUnit ? 2.25 : 0) - 0.25;
  const layout =
    wanted === "auto" ? (chips.length * 3.75 <= space ? "horizontal" : "stack") : wanted;
  const dense = layout === "monitor" && space < 7.75 * columns;
  const column = layout === "monitor" && !dense ? 7.75 : minimum;
  const compact = advanced && space < column;
  const stacked = layout === "stack" || compact;
  const slots = stacked ? Math.floor(space / 3.55) * 2 : Math.floor(space / column);
  const capacity = space < 2.85 ? 0 : Math.max(1, compact && layout === "monitor" ? 1 : slots);
  const overflow = chips.length > capacity;
  const visibleCount =
    overflow && capacity > 1 && (stacked || space - capacity * column < 1.5)
      ? capacity - 1
      : capacity;
  const visible = chips.slice(0, visibleCount);
  const value = (chip: LimitChip, r: Reading | null) =>
    r ? displayReading(r.used, showUsed, chip.averaged === true) + "%" : "--";
  const short = (r: Reading) => {
    if (r.kind === "session") {
      if (r.duration && r.duration % 60 === 0) return r.duration / 60 + "h";
      return /5\s*(h|小时)/i.test(r.label) ? "5h" : copy.session;
    }
    if (r.kind === "weekly") return dense && copy.week === "Week" ? "7d" : copy.week;
    if (r.kind === "monthly") return copy.month;
    return r.label;
  };
  const renderChip = (chip: LimitChip) => {
    const highest = peak(chip.readings);
    const session = peak(chip.readings.filter((r) => r.kind === "session"));
    const weekly = peak(chip.readings.filter((r) => r.kind === "weekly"));
    const selected = [session, weekly].filter((r): r is Reading => r !== null);
    if (!selected.length && highest) selected.push(highest);
    const hint = (
      <div className="grid gap-1">
        <strong>
          {chip.name} · {unit}
        </strong>
        {chip.readings.length === 0
          ? copy.unavailable
          : chip.readings.map((r) => (
              <span key={r.id}>
                {r.label} · {value(chip, r)}{" "}
                {r.resetsAt && copy.nextReset + " " + countdown(r.resetsAt, now)}
              </span>
            ))}
      </div>
    );
    return (
      <SharedTooltipTrigger
        key={chip.key}
        label={hint}
        render={
          <span
            aria-label={[chip.name, highest?.label, unit, value(chip, highest)]
              .filter(Boolean)
              .join(" · ")}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 text-sidebar-foreground",
              dense && "gap-0.5",
            )}
          />
        }
      >
        <ProviderInstanceIcon
          driverKind={chip.driver}
          displayName={chip.name}
          className={dense ? "size-3" : "size-3.5"}
          iconClassName={dense ? "size-3" : "size-3.5"}
        />
        {advanced && !compact && selected.length ? (
          <span
            className={cn(
              "grid items-center gap-x-1.5 text-start text-3xs leading-3.5",
              layout === "monitor" && "grid-flow-col",
              dense && "gap-x-0.5",
            )}
          >
            {selected.map((r) => (
              <span
                key={r.id}
                className={cn("block max-w-16 truncate whitespace-nowrap", dense && "max-w-10")}
              >
                <span className="text-muted-foreground">{short(r)} </span>
                {dense ? Math.round(showUsed ? r.used : 100 - r.used) + "%" : value(chip, r)}
                {layout === "monitor" && (
                  <span className="block text-muted-foreground">
                    {countdown(r.resetsAt, now).replace(" ", "")}
                  </span>
                )}
              </span>
            ))}
          </span>
        ) : compact && highest && layout === "monitor" ? (
          <span className="grid text-start text-3xs leading-3.5">
            <span>{value(chip, highest)}</span>
            <span className="text-muted-foreground">
              {countdown(highest.resetsAt, now).replace(" ", "")}
            </span>
          </span>
        ) : (
          value(chip, highest)
        )}
      </SharedTooltipTrigger>
    );
  };
  return (
    <div
      ref={observe}
      data-workspace-usage-bar=""
      data-inline={inline}
      data-usage-layout={layout}
      data-visible-count={visible.length}
      className={cn(
        "flex min-w-0 items-center text-2xs text-muted-foreground tabular-nums",
        inline
          ? "h-8 justify-center"
          : cn(
              "shrink-0 border-t border-sidebar-border bg-sidebar px-2",
              advanced || stacked ? "h-9" : "h-6",
            ),
      )}
    >
      <Popover open={opened} onOpenChange={setOpened}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className={cn(
                "min-w-0 cursor-pointer items-center overflow-hidden rounded-sm hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset",
                stacked
                  ? "grid max-h-8 grid-flow-col auto-cols-max gap-x-1 px-0.5 leading-4"
                  : "flex max-h-8 items-center gap-1.5 px-0.5 whitespace-nowrap",
                stacked && capacity > 1 && visible.length + (overflow ? 1 : 0) > 1 && "grid-rows-2",
              )}
            />
          }
        >
          <span className="sr-only">{copy.barDetails}</span>
          {showUnit && !stacked ? (
            <span>{chips.length ? unit : copy.barEmpty}</span>
          ) : (
            <span className="sr-only">{unit}</span>
          )}
          {!visible.length && <Gauge className="size-4" />}
          {visible.map(renderChip)}
          {overflow && visible.length > 0 && capacity > 1 && (
            <span>+{chips.length - visible.length}</span>
          )}
          {!inline && !chips.length && <ChevronUp className="size-3" />}
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="md" padding="compact">
          <PopoverTitle className="sr-only">{copy.barDetails}</PopoverTitle>
          {children}
        </PopoverPopup>
      </Popover>
      {showRefresh && (
        <Button
          size="icon-micro"
          variant="ghost"
          aria-label={copy.refresh}
          disabled={disabled || busy}
          onClick={refresh}
        >
          <RefreshCw className={cn("size-3", busy && "animate-spin")} />
        </Button>
      )}
    </div>
  );
}
