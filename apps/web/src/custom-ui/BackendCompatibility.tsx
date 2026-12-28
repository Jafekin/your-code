import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect } from "react";
import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import { APP_VERSION } from "~/branding";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { toastManager } from "~/components/ui/toast";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { environmentPresentations } from "~/state/presentation";
import { UI_VERSION, useWorkspacePreferences, useWorkspaceText } from "./preferences";
import { compatibility } from "./compatibility";
import { useLatestRelease } from "./releaseCheck";

const noticesKey = "local:your-code:compatibility-notices:v1";
const notices = Schema.Array(Schema.String);

export function useBackendVersions() {
  const environments = useAtomValue(environmentPresentations.presentationsAtom);
  const latest = useLatestRelease();
  return [...environments].map(([id, env]) => {
    const server =
      env.connection.phase === "connected"
        ? env.serverConfig?.environment.serverVersion
        : undefined;
    return {
      id,
      name: env.entry.target.label,
      server,
      ...compatibility(UI_VERSION, APP_VERSION, server, latest),
    };
  });
}

type Row = ReturnType<typeof useBackendVersions>[number];

function statusText(row: Row, copy: ReturnType<typeof useWorkspaceText>) {
  const label = copy[row.status];
  if (row.updateBlocked) return label + " " + copy.versionAvoid;
  return row.recommendation
    ? label + " " + copy.versionUpgrade.replace("{version}", row.recommendation)
    : label;
}

export function BackendVersions({ rows }: { rows: readonly Row[] }) {
  const copy = useWorkspaceText();
  return (
    <SettingsRow
      devicePreference
      title={copy.compatibilityTitle}
      description={
        <span className="flex flex-col gap-1.5">
          <span>
            {copy.versionBase} {APP_VERSION}
          </span>
          {rows.length === 0
            ? copy.versionUnknown
            : rows.map((row) => (
                <span key={row.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <bdi className="font-medium text-foreground">
                    {row.name}
                    {row.server && " · T3 " + row.server}
                  </bdi>
                  {(row.status === "versionMatch" || row.status === "versionTested") &&
                    !row.updateBlocked && (
                      <CircleCheckIcon className="size-3.5 text-success" aria-hidden />
                    )}
                  {(row.alert || row.updateBlocked) && (
                    <TriangleAlertIcon className="size-3.5 text-warning" aria-hidden />
                  )}
                  <span
                    className={
                      row.status === "versionIncompatible" || row.updateBlocked
                        ? "text-destructive"
                        : row.alert
                          ? "text-warning"
                          : undefined
                    }
                  >
                    {statusText(row, copy)}
                  </span>
                </span>
              ))}
        </span>
      }
    />
  );
}

export function BackendCompatibilityWatcher() {
  const [prefs] = useWorkspacePreferences();
  const rows = useBackendVersions();
  const copy = useWorkspaceText();
  const navigate = useNavigate();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- notify once per connected environment and version pair, even after a reconnect
  useEffect(() => {
    if (!prefs.enabled || !prefs.compatibilityAlerts) return;
    const previous = readLocalStorageValue(noticesKey, [], notices);
    const pending = rows
      .filter((row) => row.alert)
      .map((row) => ({
        row,
        key: JSON.stringify([
          row.id,
          UI_VERSION,
          APP_VERSION,
          row.server,
          row.status,
          row.recommendation,
        ]),
      }))
      .filter(({ key }) => !previous.includes(key));
    if (!pending.length) return;
    writeLocalStorageValue(
      noticesKey,
      [...previous, ...pending.map((p) => p.key)].slice(-100),
      [],
      notices,
    );
    const first = pending[0]!.row;
    const id = toastManager.add({
      type: "warning",
      timeout: 12000,
      title:
        copy.compatibilityTitle +
        " · " +
        first.name +
        (pending.length > 1 ? " +" + (pending.length - 1) : ""),
      description:
        copy.versionBase +
        " " +
        APP_VERSION +
        " · " +
        copy.versionBackend +
        " " +
        first.server +
        " · " +
        statusText(first, copy),
      actionProps: {
        children: copy.versionDetails,
        onClick: () => {
          toastManager.close(id);
          void navigate({ to: "/settings/enhancements" });
        },
      },
    });
  }, [prefs.enabled, prefs.compatibilityAlerts, rows, copy, navigate]);
  return null;
}
