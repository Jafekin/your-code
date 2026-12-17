/**
 * Inline AI icon action buttons rendered in Settings -> Projects.
 */

import { useLocale } from "gt-react";
import { useSyncExternalStore } from "react";
import { Button } from "~/components/ui/button";
import { useWorkspacePreferences } from "../preferences";
import { getConfig, subscribeConfig } from "./config";
import { generateProjectIcon } from "./generator";
import { getIconGenCopy } from "./i18n";
import {
  collectProjectTargets,
  deleteProjectIcon,
  getStoreVersion,
  lookupProjectIcon,
  lookupProjectStatus,
  subscribeStore,
  type ProjectLike,
} from "./store";

export function ProjectAiIconActions({
  projectGroup,
  disabled,
  onClearBuiltInIcon,
}: {
  readonly projectGroup: ProjectLike | null | undefined;
  readonly disabled?: boolean;
  readonly onClearBuiltInIcon?: () => Promise<void> | void;
}) {
  useSyncExternalStore(subscribeStore, getStoreVersion, getStoreVersion);
  useSyncExternalStore(subscribeConfig, getConfig, getConfig);
  const [enhancements] = useWorkspacePreferences();
  const locale = useLocale();

  if (!enhancements.enabled || !projectGroup) {
    return null;
  }

  const copy = getIconGenCopy(locale);
  const record = lookupProjectIcon(projectGroup);
  const status = lookupProjectStatus(projectGroup);
  const isGenerating = status?.state === "generating";

  const handleGenerate = async () => {
    const result = await generateProjectIcon(projectGroup, {
      source: "manual",
      locale,
    });
    if (result.ok && projectGroup.projectIcon) {
      await onClearBuiltInIcon?.();
    }
  };

  const handleDelete = async () => {
    const targets = collectProjectTargets(projectGroup);
    await deleteProjectIcon(targets);
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        type="button"
        disabled={Boolean(disabled) || isGenerating}
        onClick={() => {
          void handleGenerate();
        }}
      >
        {isGenerating
          ? copy.generatingButton
          : record
            ? copy.regenerateButton
            : copy.generateButton}
      </Button>
      {record ? (
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={Boolean(disabled) || isGenerating}
          onClick={() => {
            void handleDelete();
          }}
        >
          {copy.clearAiIconButton}
        </Button>
      ) : null}
    </>
  );
}
