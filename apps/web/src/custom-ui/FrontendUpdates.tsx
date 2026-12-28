import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { toastManager } from "~/components/ui/toast";
import { ensureLocalApi } from "~/localApi";
import { UI_VERSION, useWorkspaceText } from "./preferences";
import { checkRelease, releaseLinks, releasesUrl, useLatestRelease } from "./releaseCheck";
import { installUpdate, supportsHotUpdate, type InstallStep } from "./hotUpdate";
import {
  BackendCompatibilityWatcher,
  BackendVersions,
  useBackendVersions,
} from "./BackendCompatibility";

export function FrontendUpdateWatcher({ enabled }: { enabled: boolean }) {
  const copy = useWorkspaceText();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribe to focus only while this device opts into GitHub checks
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const check = async () => {
      if (document.hidden || !navigator.onLine) return;
      try {
        const release = await checkRelease(true);
        if (!disposed && release && releaseLinks(UI_VERSION, release, true)?.newer) {
          toastManager.add({
            type: "info",
            title: copy.updateAvailable + " " + release.tag,
            description: copy.updatePath,
          });
        }
      } catch {
        // Background failures stay quiet. Manual checks offer the release page.
      }
    };
    void check();
    const timer = window.setInterval(check, 86400000);
    window.addEventListener("focus", check);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [enabled, copy]);
  return <BackendCompatibilityWatcher />;
}

export function FrontendUpdates({
  releaseOnly,
}: {
  releaseOnly?: { title: string; hint: string };
}) {
  const copy = useWorkspaceText();
  const latest = useLatestRelease();
  const rows = useBackendVersions();
  const links = releaseLinks(UI_VERSION, latest, !!releaseOnly);
  const [status, setStatus] = useState<"idle" | "checking" | "failed">("idle");
  const [installing, setInstalling] = useState("");
  const blocked = rows.some((row) => row.updateBlocked);
  const canInstall = !!links?.download && !releaseOnly && !blocked && supportsHotUpdate();
  const install = async () => {
    if (!canInstall || installing) return;
    let stage: InstallStep = "updateFolder";
    try {
      await installUpdate(
        UI_VERSION,
        latest.tag,
        (step, detail) => {
          stage = step;
          setInstalling([copy[step], detail].filter(Boolean).join(" "));
        },
        rows.flatMap((row) =>
          row.server ? [row.server.trim().replace(/^v/, "").split("+")[0]!] : [],
        ),
      );
      // The native watcher normally reloads first.
      window.setTimeout(() => window.location.reload(), 2000);
    } catch (error) {
      setInstalling("");
      if (stage === "updateFolder" && error instanceof DOMException && error.name === "AbortError")
        return;
      toastManager.add({
        type: "error",
        title: copy.updateError,
        description:
          stage === "updateFolder" ? copy.updateFolderError : copy[stage] + " " + copy.updateRetry,
      });
    }
  };
  const check = async () => {
    setStatus("checking");
    try {
      await checkRelease();
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  };
  const failed = () => toastManager.add({ type: "error", title: copy.openFailed });
  const open = (url: string) => void ensureLocalApi().shell.openExternal(url).catch(failed);
  const choose = window.desktopBridge?.chooseCustomFrontend;
  const download = blocked ? null : links?.download;
  const message =
    status === "failed"
      ? copy.checkFailed
      : status === "checking"
        ? copy.checking
        : links
          ? (links.newer ? copy.updateAvailable : copy.noNewRelease) + " " + latest.tag
          : copy.checkHint;
  return (
    <>
      <BackendVersions rows={rows} />
      <SettingsRow
        devicePreference
        title={releaseOnly?.title ?? copy.frontendUpdates}
        description={
          <span aria-live="polite">
            {installing || message}
            {!installing && status === "idle" && (
              <span className="block">
                {releaseOnly?.hint ??
                  (blocked
                    ? copy.versionAvoid
                    : canInstall
                      ? copy.updateHint
                      : download
                        ? copy.installHint
                        : null)}
              </span>
            )}
          </span>
        }
        control={
          <div className="flex flex-wrap items-center justify-end gap-1">
            <Button
              variant="secondary"
              size="xs"
              disabled={status === "checking" || !!installing}
              onClick={() => void check()}
            >
              {copy.checkUpdates}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                open(status === "failed" ? releasesUrl : (links?.notes ?? releasesUrl))
              }
            >
              {copy.releases}
            </Button>
            {status === "idle" && canInstall && (
              <Button size="xs" disabled={!!installing} onClick={() => void install()}>
                {copy.updateNow}
              </Button>
            )}
            {status === "idle" && download && !installing && (
              <Button
                size="xs"
                variant={canInstall ? "ghost" : "default"}
                onClick={() => open(download)}
              >
                {copy.downloadZip}
              </Button>
            )}
            {choose && !installing && !blocked && (
              <Button variant="ghost" size="xs" onClick={() => void choose().catch(failed)}>
                {copy.loadFolder}
              </Button>
            )}
          </div>
        }
      />
    </>
  );
}
