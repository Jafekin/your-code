import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Schema from "effect/Schema";
import {
  readLocalStorageValue,
  writeLocalStorageValue,
  useLocalStorage,
} from "~/hooks/useLocalStorage";

const repo = "iccsPr1nce/your-code";
export const releasesUrl = `https://github.com/${repo}/releases`;
const api = `https://api.github.com/repos/${repo}/releases/latest`;
const stable = /^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const cacheKey = "local:your-code:release:v1";
const Compatibility = Schema.Array(
  Schema.Struct({
    frontend: Schema.String,
    tested: Schema.Array(Schema.String),
    incompatible: Schema.Array(Schema.String),
  }),
);
const Release = Schema.Struct({
  tag: Schema.String,
  zip: Schema.Boolean,
  checked: Schema.Number,
  compatibility: Schema.optionalKey(Compatibility),
});
const empty: typeof Release.Type = { tag: "", zip: false, checked: 0 };
const GitHubRelease = Schema.Struct({
  tag_name: Schema.String,
  body: Schema.optional(Schema.NullOr(Schema.String)),
  prerelease: Schema.Boolean,
  draft: Schema.Boolean,
  assets: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      state: Schema.String,
      digest: Schema.optional(Schema.NullOr(Schema.String)),
      size: Schema.optional(Schema.Number),
    }),
  ),
});

const decodeRelease = Schema.decodeUnknownSync(GitHubRelease);
const decodeCompatibility = Schema.decodeSync(Schema.fromJsonString(Compatibility));

// Optional metadata in the latest release notes. Editing it can confirm a
// newly tested backend without shipping a new ZIP or making another request.
function readCompatibility(body: string | null | undefined) {
  const json = body?.match(/<!--\s*your-code-compat\s+(\[[^<>]{1,16384}\])\s*-->/)?.[1];
  if (!json) return undefined;
  try {
    const rows = decodeCompatibility(json);
    if (
      rows.length > 100 ||
      new Set(rows.map((row) => row.frontend)).size !== rows.length ||
      rows.some(
        (row) =>
          !stable.test(row.frontend) ||
          [...row.tested, ...row.incompatible].some((v) => !stable.test("v" + v)) ||
          row.tested.some((v) => row.incompatible.includes(v)),
      )
    )
      return undefined;
    return rows;
  } catch {
    return undefined;
  }
}

export function parseRelease(input: unknown) {
  const data = decodeRelease(input);
  const tag = data.tag_name;
  if (!stable.test(tag) || data.draft || data.prerelease) throw new Error("Invalid stable release");
  const zip = data.assets.some((a) => a.state === "uploaded" && a.name === `Your-Code-${tag}.zip`);
  const compatibility = readCompatibility(data.body);
  return { tag, zip, ...(compatibility ? { compatibility } : {}) };
}

export function releaseLinks(
  current: string,
  release: ReturnType<typeof parseRelease>,
  releaseOnly: boolean,
) {
  const { tag, zip } = release;
  if (!stable.test(tag)) return null;
  const newer = compareSemverVersions(tag, current) > 0;
  return {
    newer,
    notes: `${releasesUrl}/tag/${tag}`,
    download:
      newer && zip && !releaseOnly ? `${releasesUrl}/download/${tag}/Your-Code-${tag}.zip` : null,
  };
}

export function useLatestRelease() {
  return useLocalStorage(cacheKey, empty, Release)[0];
}

async function fetchRelease() {
  const response = await fetch(api, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-cache",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("GitHub " + response.status);
  return decodeRelease(await response.json());
}

// Never authorize an install from local storage or a URL supplied by a release.
export async function verifiedAsset(
  current: string,
  expected: string,
  backends: readonly string[] = [],
) {
  const data = await fetchRelease();
  const release = parseRelease(data);
  const url = releaseLinks(current, release, false)?.download;
  const asset = data.assets.find(
    (a) => a.name === `Your-Code-${expected}.zip` && a.state === "uploaded",
  );
  if (
    !url ||
    release.tag !== expected ||
    release.compatibility?.some(
      (row) => row.frontend === expected && row.incompatible.some((v) => backends.includes(v)),
    ) ||
    !asset?.digest ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
    !asset.size ||
    !Number.isSafeInteger(asset.size) ||
    asset.size < 1 ||
    asset.size > 256 * 1024 * 1024
  )
    throw new Error("Unverified release");
  return { url, digest: asset.digest, size: asset.size };
}

async function requestRelease() {
  const release = parseRelease(await fetchRelease());
  writeLocalStorageValue(cacheKey, { ...release, checked: Date.now() }, empty, Release);
  return release;
}

let inFlight: ReturnType<typeof requestRelease> | undefined;
let retryAfter = 0;
export function checkRelease(automatic = false) {
  if (automatic) {
    const { checked } = readLocalStorageValue(cacheKey, empty, Release);
    const now = Date.now();
    if (inFlight || now < retryAfter || (checked <= now && now - checked < 86400000)) return;
  }
  if (!inFlight) {
    retryAfter = Date.now() + 86400000;
    inFlight = requestRelease().finally(() => {
      inFlight = undefined;
    });
  }
  return inFlight;
}
