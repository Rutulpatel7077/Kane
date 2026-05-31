// ---------------------------------------------------------------------------
// Extraction: turn a forwarded bank email into structured transactions.
//
// Bank alert emails come in every shape ("You spent $24.50 at METRO on Apr 3"),
// so instead of brittle regex-per-bank we ask the LLM to pull out the fields.
// Each email usually yields exactly one transaction, but we accept 0..n so the
// same code also handles statement-style emails later.
// ---------------------------------------------------------------------------

import OpenAI from "openai";
import { matchSender, type Transaction } from "./config";
import type { EmailMessage } from "./gmail";

interface ExtractedTxn {
  date: string;
  description: string;
  amount: number;
  account: string;
}

const SYSTEM_PROMPT = `You read a single bank/credit-card notification email and extract every money transaction it reports.

Respond with ONLY a JSON object: { "transactions": [ ... ] }.
Each transaction has:
- "date": the transaction date as YYYY-MM-DD. If the email gives no date, use the provided fallback date.
- "description": the merchant or payee, cleaned up (e.g. "WAL-MART #1050", "NETFLIX").
- "amount": a number. Spending/purchases are NEGATIVE. Refunds, deposits, incoming money are POSITIVE.
- "account": the account this came from, lowercase, formatted "<bank>-<type>-<last4>".
    * <bank>: use the provided bank prefix.
    * <type>: infer from the email wording — "credit" for a credit card account,
      "chequing" for chequing/debit/deposit accounts, "savings" for savings,
      "visa"/"mastercard" if that's all that's named. If type is unclear, omit it.
    * <last4>: the last 4 visible digits of the account/card (e.g. "************7919" -> "7919"). Omit if none shown.
    Examples: "RBC Royal Bank credit card account ************7919" -> "rbc-credit-7919".
    If neither type nor last4 is shown, use just the bank prefix.

Rules:
- If the email is not about a transaction (promo, statement-ready notice, security alert, OTP), return { "transactions": [] }.
- Never invent transactions. Only extract what is clearly stated.`;

export async function extractTransactions(
  emails: EmailMessage[],
  apiKey: string
): Promise<Transaction[]> {
  const client = new OpenAI({ apiKey });
  const all: Transaction[] = [];

  for (const email of emails) {
    // The configured bank sender gives us the bank prefix for the account label.
    const bank = matchSender(email.from)?.bank || "unknown";
    const txns = await extractFromEmail(client, email, bank);
    for (const t of txns) {
      const account = (t.account || "").trim().toLowerCase();
      all.push({
        date: t.date,
        description: t.description.trim(),
        amount: t.amount,
        // Fall back to the bank prefix if the AI couldn't build a fuller label.
        account: !account || account === "unknown" ? bank : account,
        source: email.id, // Gmail message id — stable dedup key
      });
    }
    console.log(
      `  ${email.subject.slice(0, 50) || "(no subject)"} -> ${txns.length} txn`
    );
  }

  return all;
}

async function extractFromEmail(
  client: OpenAI,
  email: EmailMessage,
  bank: string
): Promise<ExtractedTxn[]> {
  const userContent = [
    `Fallback date (use if the email has none): ${email.receivedDate}`,
    `Bank prefix (use as <bank> in the account label): ${bank}`,
    `From: ${email.from}`,
    `Subject: ${email.subject}`,
    `Body:`,
    email.body.slice(0, 4000),
  ].join("\n");

  const response = await client.chat.completions.create({
    model: "gpt-4o-mini",
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
  });

  const content = response.choices[0]?.message.content?.trim() || "{}";
  let parsed: { transactions?: ExtractedTxn[] };
  try {
    parsed = JSON.parse(content);
  } catch {
    console.warn(`  ! Could not parse extraction for "${email.subject}"`);
    return [];
  }

  return (parsed.transactions || []).filter(isValid);
}

function isValid(t: ExtractedTxn): boolean {
  return (
    typeof t.amount === "number" &&
    !isNaN(t.amount) &&
    typeof t.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(t.date) &&
    typeof t.description === "string" &&
    t.description.length > 0
  );
}
