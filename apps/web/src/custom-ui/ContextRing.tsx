import { ContextUsageTooltip } from "~/components/chat/ThreadDetailsUsage";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { useWorkspaceText, useWorkspacePreferences } from "./preferences";

export function ContextRing({ usage }: { usage: ContextWindowSnapshot | null }) {
  const [prefs] = useWorkspacePreferences();
  const copy = useWorkspaceText();
  const locale = useFormattingLocale();
  if (!prefs.enabled || !prefs.context || !usage) return null;
  const pct =
    usage.usedPercentage == null ? null : Math.min(100, Math.max(0, usage.usedPercentage));
  const percent = pct === null ? usage.usedTokens.toLocaleString(locale) : Math.round(pct) + "%";
  const label = copy.usedContext;
  const total =
    usage.maxTokens && usage.maxTokens > 0 ? " / " + usage.maxTokens.toLocaleString(locale) : "";
  const details = usage.usedTokens.toLocaleString(locale) + total + " tokens";
  return (
    <Tooltip>
      <TooltipTrigger
        data-workspace-context=""
        aria-label={label + " " + percent + " · " + details}
        render={
          <button
            className="inline-flex shrink-0 cursor-default items-center gap-1 rounded-md px-0.5 text-2xs tabular-nums text-muted-foreground hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            type="button"
          />
        }
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          aria-hidden
        >
          <circle cx="10" cy="10" r="8" opacity=".2" />
          {pct !== null && (
            <circle
              cx="10"
              cy="10"
              r="8"
              pathLength="100"
              strokeDasharray={pct + " 100"}
              transform="rotate(-90 10 10)"
              className={cn(
                pct >= 90 ? "text-destructive" : pct >= 80 ? "text-warning" : "text-foreground/80",
              )}
            />
          )}
        </svg>
        <span className="hidden max-w-16 truncate md:inline">{percent}</span>
      </TooltipTrigger>
      <TooltipPopup>
        <div className="flex flex-col gap-0.5">
          <ContextUsageTooltip usage={usage} />
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
