/**
 * View wrapper for `ProjectFavicon`.
 * Imports ONLY leaf icon-gen modules and `cn` to keep the chunk graph strictly acyclic.
 */

import { useSyncExternalStore, type ComponentType } from "react";
import { cn } from "~/lib/utils";
import { getConfig, subscribeConfig } from "./config";
import {
  getStoreSnapshot,
  hasRepoFavicon,
  lookupProjectIcon,
  lookupProjectStatus,
  registerRepoFaviconChecker,
  subscribeStore,
  type ProjectLike,
} from "./store";

export { registerRepoFaviconChecker };

function hasAnyRepoFavicon(
  project: ProjectLike,
  fallbackProjects?: ReadonlyArray<ProjectLike> | undefined,
): boolean {
  const candidates: ProjectLike[] = [
    project,
    ...(Array.isArray(project.memberProjects) ? project.memberProjects : []),
    ...(Array.isArray(fallbackProjects) ? fallbackProjects : []),
  ];
  return candidates.some((item) => hasRepoFavicon(item));
}

export function AiProjectIcon<
  TProps extends {
    readonly project: ProjectLike;
    readonly className?: string | undefined;
    readonly fallbackProjects?: ReadonlyArray<ProjectLike> | undefined;
  },
>({ Original, props }: { readonly Original: ComponentType<TProps>; readonly props: TProps }) {
  const snapshot = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreSnapshot);
  const config = useSyncExternalStore(subscribeConfig, getConfig, getConfig);

  const project = props.project;
  if (!snapshot.enhancementsEnabled || !config.enabled || project.projectIcon) {
    return <Original {...props} />;
  }

  const record = lookupProjectIcon(project, props.fallbackProjects, snapshot);
  const status = lookupProjectStatus(project, props.fallbackProjects, snapshot);
  const isGenerating = status?.state === "generating";

  if (record?.dataUrl) {
    const canShow =
      record.source === "manual" ||
      config.overwriteRepoFavicon ||
      !hasAnyRepoFavicon(project, props.fallbackProjects);

    if (canShow) {
      return (
        <img
          src={record.dataUrl}
          alt=""
          draggable={false}
          className={cn(
            "size-3.5 shrink-0 rounded-[25%] object-cover",
            props.className,
            isGenerating && "animate-pulse opacity-70",
          )}
        />
      );
    }
  }

  if (isGenerating) {
    return (
      <span className="relative inline-flex shrink-0">
        <Original {...props} className={cn(props.className, "animate-pulse opacity-65")} />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-primary animate-ping"
        />
      </span>
    );
  }

  return <Original {...props} />;
}
