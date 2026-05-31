import { expect, test } from "bun:test";
import type { CategorizedTransaction } from "./config";
import { deduplicate } from "./deduplicate";

function txn(over: Partial<CategorizedTransaction>): CategorizedTransaction {
  return {
    date: "2026-05-01",
    description: "METRO",
    amount: -10,
    account: "amex-cc",
    category: "Groceries",
    source: "",
    ...over,
  };
}

// Sheet rows: [date, description, amount, account, category, source]

test("gmail rows dedupe on message id, even if details match", () => {
  const existing = [["2026-05-01", "METRO", "-10", "amex-cc", "Groceries", "msg-1"]];
  // Same id -> duplicate.
  expect(deduplicate([txn({ source: "msg-1" })], existing)).toHaveLength(0);
  // Different id but identical details -> kept (two real charges).
  expect(deduplicate([txn({ source: "msg-2" })], existing)).toHaveLength(1);
});

test("csv rows dedupe on composite key, ignoring cents formatting", () => {
  const existing = [["2026-05-01", "METRO", "-10.00", "amex-cc", "Groceries", ""]];
  expect(deduplicate([txn({ source: "", amount: -10 })], existing)).toHaveLength(0);
  expect(deduplicate([txn({ source: "", amount: -10.01 })], existing)).toHaveLength(1);
});

test("dedupes within the same incoming batch", () => {
  const batch = [txn({ source: "msg-9" }), txn({ source: "msg-9" })];
  expect(deduplicate(batch, [])).toHaveLength(1);
});
