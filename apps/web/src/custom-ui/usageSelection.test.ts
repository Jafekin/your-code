import { EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { byAgentOrder, selectUsageEnvironments } from "./usageSelection";
it("limits usage to the selected machines, never falling back to all on disconnect", () => {
  const home = EnvironmentId.make("home");
  const lab = EnvironmentId.make("lab");
  const other = EnvironmentId.make("other");
  const sources = new Map([
    [home, 1],
    [lab, 2],
    [other, 3],
  ]);
  const selected = { usageScope: "selected", usageEnvironments: [home, lab] } as const;
  expect([...selectUsageEnvironments(sources, other, selected).keys()]).toEqual([home, lab]);
  expect(selectUsageEnvironments(new Map([[other, 3]]), other, selected).size).toBe(0);
  expect([
    ...selectUsageEnvironments(sources, other, { ...selected, usageScope: "current" }).keys(),
  ]).toEqual([other]);
  expect(selectUsageEnvironments(sources, null, { ...selected, usageScope: "all" })).toBe(sources);
});
it("keeps each agent's accounts in order and leaves newly discovered agents after ranked ones", () => {
  const accounts = ["new", "claude", "codex", "other", "codex"];
  expect(accounts.sort(byAgentOrder(["codex", "claude"]))).toEqual([
    "codex",
    "codex",
    "claude",
    "new",
    "other",
  ]);
});
