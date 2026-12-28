import { it, expect } from "vite-plus/test";
import { compatibility } from "./compatibility";

const current = "v0.5.4";
const release = { tag: "v0.5.5", zip: true };
function check(
  version: string | undefined,
  metadata: Partial<Parameters<typeof compatibility>[3]> = {},
) {
  return compatibility(current, "0.1.18", version, { ...release, ...metadata });
}

it("compares the T3 base, not the Your Code release number", () => {
  expect(check("v0.1.18+build.2")).toMatchObject({ status: "versionMatch", alert: false });
  expect(check("0.1.9")).toMatchObject({ status: "versionOlder", alert: false });
  expect(check("0.1.100")).toMatchObject({
    status: "versionUnverified",
    alert: true,
    recommendation: undefined,
  });
  for (const value of [undefined, "", "test", "0.0.0", "0.1.19-nightly.1", "0.1"]) {
    expect(check(value)).toEqual({ status: "versionUnknown", alert: false });
  }
});
it("uses explicit verification and never recommends a release without an uploaded ZIP", () => {
  const tested = { frontend: release.tag, tested: ["0.1.19"], incompatible: [] };
  expect(check("0.1.19", { compatibility: [{ ...tested, frontend: current }] })).toMatchObject({
    status: "versionTested",
    alert: false,
  });
  expect(check("0.1.19", { compatibility: [tested] }).recommendation).toBe(release.tag);
  expect(check("0.1.19", { zip: false, compatibility: [tested] }).recommendation).toBeUndefined();
  expect(check("0.1.20", { compatibility: [tested] }).recommendation).toBeUndefined();
});
it("distinguishes a known issue in the installed version from one in an update", () => {
  const issue = { frontend: current, tested: [], incompatible: ["0.1.18"] };
  expect(check("0.1.18", { compatibility: [issue] })).toMatchObject({
    status: "versionIncompatible",
    alert: true,
  });
  expect(check("0.1.18", { compatibility: [{ ...issue, frontend: release.tag }] })).toMatchObject({
    status: "versionMatch",
    updateBlocked: true,
  });
});
