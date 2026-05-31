// ---------------------------------------------------------------------------
// Dry run: fetch matching emails, run AI extraction, and PRINT the result.
// Touches nothing — no Google Sheets, no writes, no archiving.
//
// Use it to sanity-check the Gmail search + account/amount/date parsing before
// trusting the daily cron. Run: `bun run extract:test`
// ---------------------------------------------------------------------------

import { getConfig } from "../src/config";
import { extractTransactions } from "../src/extract";
import { fetchEmails } from "../src/gmail";

const config = getConfig();

if (!config.gmail) {
  console.error("Gmail isn't authorized yet. Run `bun run authorize` first.");
  process.exit(1);
}

console.log(`Gmail search: ${config.gmail.searchQuery}\n`);
const emails = await fetchEmails(config.gmail);
console.log(`Found ${emails.length} email(s).\n`);

if (emails.length === 0) {
  console.log("Nothing to extract. Widen GMAIL_LOOKBACK_DAYS or check forwarding.");
  process.exit(0);
}

const txns = await extractTransactions(emails, config.openaiApiKey);

console.log(`\n--- Extracted ${txns.length} transaction(s) ---`);
for (const t of txns) {
  console.log(
    `  ${t.date}  ${t.amount.toFixed(2).padStart(10)}  ${t.account.padEnd(18)}  ${t.description}`
  );
}
console.log("\n(dry run — nothing was written to Google Sheets)");
