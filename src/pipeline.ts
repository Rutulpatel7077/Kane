// ---------------------------------------------------------------------------
// The whole ingestion flow, readable top to bottom.
//
//   Gmail (+ optional CSV)  ->  extract  ->  categorize  ->  dedupe
//     ->  write to month tabs  ->  roll the current month forward
//     ->  recalc Summary tab
//
// The "roll the current month forward" + Summary refresh run on EVERY pass,
// even on a day with no new transactions. That way the daily cron sets up a new
// month tab + budget row automatically the moment we cross into a new month,
// and the widget's days_left counts down each day.
// ---------------------------------------------------------------------------

import { rename } from "fs/promises";
import { join } from "path";
import { categorizeTransactions } from "./categorize";
import {
  getConfig,
  getCurrentMonthSheetName,
  getMonthSheetName,
  type CategorizedTransaction,
  type Transaction,
} from "./config";
import { readAllCSVs } from "./csv";
import { deduplicate } from "./deduplicate";
import { extractTransactions } from "./extract";
import { fetchEmails } from "./gmail";
import {
  appendTransactions,
  ensureMonthSheets,
  ensureMonthlyBudget,
  getCurrentMonthTransactions,
  getExistingTransactions,
  initSheets,
  updateSummarySheet,
} from "./sheets";

const INPUT_DIR = join(import.meta.dir, "..", "input");
const PROCESSED_DIR = join(import.meta.dir, "..", "processed");

export async function runPipeline() {
  console.log("Kane — Personal Finance Pipeline\n");
  const config = getConfig();
  const currentMonth = getCurrentMonthSheetName();

  // --- 1. Gather raw transactions from all sources --------------------------
  let fromGmail: Transaction[] = [];
  if (config.gmail) {
    console.log("Reading Gmail...");
    const emails = await fetchEmails(config.gmail);
    console.log(`  Found ${emails.length} email(s) matching "${config.gmail.searchQuery}"`);
    fromGmail = await extractTransactions(emails, config.openaiApiKey);
  } else {
    console.log("Gmail not configured yet (run `bun run authorize`) — skipping email source.");
  }

  console.log("Reading CSVs from ./input/...");
  const { transactions: fromCsv, files } = await readAllCSVs();

  const transactions: Transaction[] = [...fromGmail, ...fromCsv];
  transactions.sort((a, b) => a.date.localeCompare(b.date));
  console.log(
    `  ${transactions.length} transaction(s) total (${fromGmail.length} email, ${fromCsv.length} csv)\n`
  );

  // --- 2. Categorize (skip the API call if there's nothing new) -------------
  let categorized: CategorizedTransaction[] = [];
  if (transactions.length > 0) {
    console.log("Categorizing...");
    const categories = await categorizeTransactions(transactions, config.openaiApiKey);
    categorized = transactions.map((t, i) => ({ ...t, category: categories[i]! }));
    console.log();
  }

  // --- 3. Connect to Google Sheets ------------------------------------------
  console.log("Connecting to Google Sheets...");
  await initSheets(config.serviceAccountKeyPath);

  // Always make sure the current month's tab exists (auto new-month setup),
  // plus any month a transaction landed in.
  const byMonth = groupByMonth(categorized);
  const monthsToEnsure = new Set<string>([currentMonth, ...byMonth.keys()]);
  await ensureMonthSheets(config.sheetId, [...monthsToEnsure]);

  // --- 4. Dedupe + append per month -----------------------------------------
  let totalNew = 0;
  for (const [month, txns] of byMonth) {
    const existing = await getExistingTransactions(config.sheetId, month);
    const newTxns = deduplicate(txns, existing);
    totalNew += newTxns.length;

    if (newTxns.length > 0) {
      await appendTransactions(config.sheetId, month, newTxns);
      console.log(
        `  ${month}: +${newTxns.length} new (${txns.length - newTxns.length} duplicates skipped)`
      );
    } else {
      console.log(`  ${month}: all ${txns.length} already exist`);
    }
  }
  if (categorized.length > 0) console.log(`  Total new: ${totalNew}\n`);

  // --- 5. Roll the current month forward + recalc Summary -------------------
  // Runs every time, so crossing into a new month auto-creates its tab/budget
  // and the Summary (what the widget reads) always reflects the current month.
  console.log(`Updating summary for ${currentMonth}...`);
  const budget = await ensureMonthlyBudget(config.sheetId, currentMonth);
  const currentMonthTxns = await getCurrentMonthTransactions(config.sheetId);
  await updateSummarySheet(config.sheetId, currentMonthTxns, budget);
  const spent = Math.abs(
    currentMonthTxns.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0)
  );
  console.log(`  Budget: $${budget} | Spent this month: $${spent.toFixed(2)}\n`);

  // --- 6. Archive any processed CSV files -----------------------------------
  if (files.length > 0) {
    console.log("Archiving CSVs...");
    for (const file of files) {
      await rename(join(INPUT_DIR, file), join(PROCESSED_DIR, `${Date.now()}-${file}`));
      console.log(`  ${file} -> processed/`);
    }
  }

  console.log("Done!");
}

function groupByMonth(txns: CategorizedTransaction[]): Map<string, CategorizedTransaction[]> {
  const byMonth = new Map<string, CategorizedTransaction[]>();
  for (const txn of txns) {
    const month = getMonthSheetName(txn.date);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month)!.push(txn);
  }
  return byMonth;
}
