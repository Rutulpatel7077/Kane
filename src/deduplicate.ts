// ---------------------------------------------------------------------------
// Deduplication: never write the same transaction twice.
//
// Because the cron re-runs the same Gmail search every day (newer_than:2d),
// it will see the same emails on consecutive days. Each Gmail row carries a
// unique `source` (the Gmail message id), so we dedupe those on source alone —
// this is bulletproof AND never wrongly merges two real charges that happen to
// look identical (same merchant/amount/day come from different emails).
//
// CSV rows have no per-row id (source is empty), so for those we fall back to a
// composite key of date+description+amount+account.
// ---------------------------------------------------------------------------

import type { CategorizedTransaction } from "./config";

// Sheet row layout: [date, description, amount, account, category, source]
const COL = { date: 0, description: 1, amount: 2, account: 3, category: 4, source: 5 };

function compositeKey(
  date: string,
  description: string,
  amount: string | number,
  account: string
): string {
  const amt = Number(amount).toFixed(2); // normalize "-85.3" vs "-85.30"
  return `${date}|${description.trim().toLowerCase()}|${amt}|${account.trim().toLowerCase()}`;
}

export function deduplicate(
  incoming: CategorizedTransaction[],
  existing: string[][]
): CategorizedTransaction[] {
  const seenSources = new Set<string>();
  const seenComposite = new Set<string>();

  for (const row of existing) {
    const source = row[COL.source];
    if (source) {
      seenSources.add(source);
    } else {
      seenComposite.add(
        compositeKey(row[COL.date]!, row[COL.description]!, row[COL.amount]!, row[COL.account]!)
      );
    }
  }

  const result: CategorizedTransaction[] = [];
  for (const txn of incoming) {
    const isDup = txn.source
      ? seenSources.has(txn.source)
      : seenComposite.has(compositeKey(txn.date, txn.description, txn.amount, txn.account));
    if (isDup) continue;

    result.push(txn);
    // Guard against duplicates within this same incoming batch too.
    if (txn.source) {
      seenSources.add(txn.source);
    } else {
      seenComposite.add(compositeKey(txn.date, txn.description, txn.amount, txn.account));
    }
  }

  return result;
}
