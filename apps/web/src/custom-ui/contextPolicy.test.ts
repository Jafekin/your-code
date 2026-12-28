import { expect, it } from "vite-plus/test";
import { cacheRisk, compactWindow, canStartCountdown, lastExchange, minute } from "./contextPolicy";

const thresholds = { cacheTokens: 200, cacheMinutes: 15 } as const;
const usage = {
  usedTokens: 200000,
  updatedAt: "2026-12-28T00:00:00Z",
  inputTokens: 199000,
  cachedInputTokens: 0,
};
const start = Date.parse(usage.updatedAt);
it("uses both thresholds, preserves a measured zero and never treats unknown as a cache hit", () => {
  expect(cacheRisk(usage, thresholds, start + 15 * minute - 1).warn).toBe(false);
  expect(cacheRisk(usage, thresholds, start + 15 * minute)).toMatchObject({
    warn: true,
    hit: "0.0",
    level: "cacheMaybe",
  });
  expect(cacheRisk(usage, thresholds, start + 60 * minute).level).toBe("cacheRisk");
  expect(cacheRisk({ ...usage, usedTokens: 199999 }, thresholds, start + 60 * minute).warn).toBe(
    false,
  );
  expect(cacheRisk({ ...usage, cachedInputTokens: null }, thresholds, start)).toMatchObject({
    level: "cacheUnknown",
    hit: null,
  });
  expect(cacheRisk({ ...usage, updatedAt: "" }, thresholds, start)).toMatchObject({
    level: "cacheUnknown",
    warn: false,
  });
});
it("includes countdown in idle duration and abandons late or stale contexts", () => {
  const prefs = { compactTokens: 250, compactMinutes: 5, compactCountdown: 60 } as const;
  const timing = compactWindow(start, start, 250000, prefs)!;
  expect(timing.start).toBe(start + 4 * minute);
  expect(timing.due).toBe(start + 5 * minute);
  expect(timing.expires).toBeLessThanOrEqual(start + 10 * minute);
  expect(canStartCountdown(timing, timing.start)).toBe(true);
  expect(canStartCountdown(timing, timing.start - 1)).toBe(false);
  expect(canStartCountdown(timing, timing.start + 10001)).toBe(false);
  expect(canStartCountdown(timing, start + 11 * minute)).toBe(false);
  expect(compactWindow(start, start - 6 * minute, 250000, prefs)).toBeNull();
  expect(compactWindow(start, start, 249999, prefs)).toBeNull();
});
it("supports custom minute thresholds without catching up after a missed timer", () => {
  const warning = { ...thresholds, cacheMinutes: 37 };
  expect(cacheRisk(usage, warning, start + 37 * minute - 1).warn).toBe(false);
  expect(cacheRisk(usage, warning, start + 37 * minute).warn).toBe(true);
  const prefs = { compactTokens: 250, compactMinutes: 23, compactCountdown: 90 } as const;
  const due = start + 23 * minute;
  const timing = compactWindow(start, start, 250000, prefs)!;
  expect(timing).toEqual({ start: due - 90000, due, expires: due + 10000 });
  expect(canStartCountdown(timing, due - 90000)).toBe(true);
  expect(canStartCountdown(timing, due - 79000)).toBe(false);
  expect(compactWindow(start, start - 6 * minute, 250000, prefs)).toBeNull();
  expect(compactWindow(start, start, 250000, { ...prefs, compactMinutes: 1 })?.start).toBe(start);
});
it("does not turn an incomplete exchange into a new prompt", () => {
  const copy = { carryHint: "quoted", lastAnswer: "A", lastQuestion: "Q" };
  expect(
    lastExchange([{ role: "user", text: "question", runId: null, streaming: false }], copy),
  ).toBeNull();
  expect(lastExchange([], copy)).toBeNull();
});
