import { compareSemverVersions } from "@t3tools/shared/semver";
import type { parseRelease } from "./releaseCheck";

type Release = ReturnType<typeof parseRelease>;
const stableVersion =
  /^v?((?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8}))(?:\+[\w.-]+)?$/;

function version(input: string | undefined) {
  const value = input?.trim().match(stableVersion)?.[1];
  return value === "0.0.0" ? undefined : value;
}

export function compatibility(
  current: string,
  base: string,
  server: string | undefined,
  latest: Release,
) {
  const target = version(base);
  const backend = version(server);
  if (!target || !backend) return { status: "versionUnknown", alert: false } as const;

  const installed = latest.compatibility?.find((r) => r.frontend === current);
  const newer =
    latest.zip && version(latest.tag) && compareSemverVersions(latest.tag, current) > 0
      ? latest.compatibility?.find((r) => r.frontend === latest.tag)
      : undefined;
  const blocked = installed?.incompatible.includes(backend);
  const available = newer?.tested.includes(backend) ? latest.tag : undefined;
  const updateBlocked = newer?.incompatible.includes(backend) === true;
  const status = blocked
    ? "versionIncompatible"
    : backend === target
      ? "versionMatch"
      : installed?.tested.includes(backend)
        ? "versionTested"
        : compareSemverVersions(backend, target) < 0
          ? "versionOlder"
          : "versionUnverified";
  const alert = status === "versionIncompatible" || status === "versionUnverified";
  return { status, alert, recommendation: alert ? available : undefined, updateBlocked } as const;
}
