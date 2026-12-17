import type { LimitAccount, LimitPool } from "@t3tools/shared/usageLimits";
import { ChevronUp, RefreshCw, Gauge } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { useWorkspaceText } from "./preferences";

export interface Reading {
  id: string;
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

export function averageReadings(pool: LimitPool): Reading[] {
  return pool.windows.map((w) => {
    // Match the native groups, but average raw reports without plan weights or weekly cap masking.
    const sum = w.members.reduce((total, { account, window }) => {
      const raw = account.limits.windows.find(
        (item) => item.id === window.id && item.kind === window.kind,
      )!;
      return total + raw.usedPercent;
    }, 0);
    return {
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

export function UsageBar({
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
  const [slots, setSlots] = useState(inline ? 2 : 3);
  const [showRefresh, setShowRefresh] = useState(!inline);
  const observe = (node: HTMLDivElement | null) => {
    if (!node) return;
    return observeResize(node, ([entry]) => {
      if (!entry) return;
      const rem = parseFloat(getComputedStyle(node.ownerDocument.documentElement).fontSize);
      const width = entry.contentRect.width / rem;
      if (inline) {
        const refreshFits = width >= 5.25;
        setShowRefresh(refreshFits);
        setSlots(
          width <= 0
            ? 2
            : width < 3.25
              ? 0
              : Math.max(1, Math.floor((width - (refreshFits ? 1.25 : 0) - 0.25) / 3.65)) * 2,
        );
        return;
      }
      setShowRefresh(true);
      const capacity = Math.floor((width - 3.5) / 3.75);
      setSlots(Math.max(1, capacity < chips.length ? Math.floor((width - 5) / 3.75) : capacity));
    });
  };
  const unit = showUsed ? copy.barUsed : copy.barLeft;
  const visible = chips.slice(0, inline && chips.length > slots ? Math.max(0, slots - 1) : slots);
  return (
    <div
      ref={observe}
      data-workspace-usage-bar=""
      data-inline={inline}
      className={cn(
        "flex min-w-0 items-center text-2xs text-muted-foreground tabular-nums",
        inline
          ? "h-8 justify-center"
          : "h-6 shrink-0 border-t border-sidebar-border bg-sidebar px-2",
      )}
    >
      <Popover open={opened} onOpenChange={setOpened}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className={cn(
                "min-w-0 cursor-pointer items-center overflow-hidden rounded-sm hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset",
                inline
                  ? "grid max-h-8 grid-flow-col auto-cols-max gap-x-1 px-0.5 leading-4"
                  : "flex h-5 gap-2 px-1",
                inline && chips.length > 1 && slots > 0 && "grid-rows-2",
              )}
            />
          }
        >
          <span className="sr-only">{copy.barDetails}</span>
          {inline ? (
            <span className="sr-only">{unit}</span>
          ) : (
            <span className="shrink-0">{chips.length ? unit : copy.barEmpty}</span>
          )}
          {inline && (!chips.length || !slots) && <Gauge className="size-4" />}
          {visible.map((chip) => {
            const peak = chip.readings.reduce<Reading | null>(
              (a, b) => (!a || b.used > a.used ? b : a),
              null,
            );
            const text = peak
              ? displayReading(peak.used, showUsed, chip.averaged === true) + "%"
              : "--";
            const hint = [chip.name, peak?.label, peak ? unit + " " + text : copy.unavailable]
              .filter(Boolean)
              .join(" · ");
            return (
              <SharedTooltipTrigger
                key={chip.key}
                label={hint}
                render={
                  <span
                    aria-label={hint}
                    className="inline-flex shrink-0 items-center gap-1 text-sidebar-foreground"
                  />
                }
              >
                <ProviderInstanceIcon
                  driverKind={chip.driver}
                  displayName={chip.name}
                  className="size-3.5"
                  iconClassName="size-3.5"
                />
                {text}
              </SharedTooltipTrigger>
            );
          })}
          {slots > 0 && chips.length > visible.length && (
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
