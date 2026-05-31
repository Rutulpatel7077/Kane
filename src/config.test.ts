import { expect, test } from "bun:test";
import { buildSearchQuery, getMonthSheetName, matchSender } from "./config";

test("getMonthSheetName formats as 'Month - Year'", () => {
  expect(getMonthSheetName("2026-04-01")).toBe("April - 2026");
  expect(getMonthSheetName("2026-12-31")).toBe("December - 2026");
  expect(getMonthSheetName("2026-01-15")).toBe("January - 2026");
});

test("matchSender finds a configured bank from a full From header", () => {
  const s = matchSender("RBC Royal Bank Alerts <rbcroyalbankalerts@alerts.rbc.com>");
  expect(s?.bank).toBe("rbc");
  expect(matchSender("Someone <random@example.com>")).toBeUndefined();
});

test("buildSearchQuery includes senders and lookback window", () => {
  const q = buildSearchQuery(3);
  expect(q).toContain("rbcroyalbankalerts@alerts.rbc.com");
  expect(q).toContain("newer_than:3d");
  expect(q.startsWith("from:(")).toBe(true);
});
