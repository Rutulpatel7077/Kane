// ---------------------------------------------------------------------------
// Categories, types, and environment configuration.
// This is the single place that knows about env vars and shared types.
// ---------------------------------------------------------------------------

export const CATEGORIES = [
  "Groceries",
  "Dining",
  "Transport",
  "Housing",
  "Utilities",
  "Subscriptions",
  "Shopping",
  "Health",
  "Entertainment",
  "Other",
] as const;

export type Category = (typeof CATEGORIES)[number];

// ---------------------------------------------------------------------------
// Bank senders. Each forwarded alert keeps its original `From` header, so we
// search Gmail by these addresses and use them to derive a default account
// label. Add new banks/cards here as you start forwarding them.
// ---------------------------------------------------------------------------

export interface BankSender {
  /** The address bank alerts arrive from (matched against the email From). */
  email: string;
  /**
   * Short bank prefix used to build the account label. The AI combines this
   * with the account type and last-4 from the email body, e.g. bank "rbc" +
   * "credit card account ...7919" -> "rbc-credit-7919".
   */
  bank: string;
}

export const BANK_SENDERS: BankSender[] = [
  { email: "rbcroyalbankalerts@alerts.rbc.com", bank: "rbc" },
  // Add more as you forward them, e.g.:
  // { email: "no-reply@americanexpress.com", bank: "amex" },
];

/** Find the configured sender whose address appears in an email's From header. */
export function matchSender(from: string): BankSender | undefined {
  const lower = from.toLowerCase();
  return BANK_SENDERS.find((s) => lower.includes(s.email.toLowerCase()));
}

/** Build a Gmail search query like `from:(a@x OR b@y) newer_than:2d`. */
export function buildSearchQuery(lookbackDays: number): string {
  const from = BANK_SENDERS.map((s) => s.email).join(" OR ");
  return `from:(${from}) newer_than:${lookbackDays}d`;
}

/** A single money movement, before we assign a category. */
export interface Transaction {
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // negative = expense, positive = income/refund
  account: string;
  /**
   * Where this row came from. For Gmail it is the message id (a stable unique
   * key we dedupe on). For CSV it is the file name. Used for deduplication.
   */
  source: string;
}

export interface CategorizedTransaction extends Transaction {
  category: Category;
}

// --- Environment -----------------------------------------------------------

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  /** Gmail search query run each ingestion. Default: last 2 days. */
  searchQuery: string;
}

export interface Config {
  // Google Sheets (the database)
  sheetId: string;
  serviceAccountKeyPath: string;
  // OpenAI (extraction + categorization)
  openaiApiKey: string;
  // Gmail (the source) — OAuth2 on a normal @gmail.com account.
  // null until you've run `bun run authorize`; the pipeline still maintains the
  // Sheet and ingests CSVs without it.
  gmail: GmailConfig | null;
}

function required(name: string): string {
  const value = Bun.env[name];
  if (!value) throw new Error(`${name} is required in .env`);
  return value;
}

export function getConfig(): Config {
  return {
    sheetId: required("GOOGLE_SHEET_ID"),
    serviceAccountKeyPath: required("GOOGLE_SERVICE_ACCOUNT_KEY"),
    openaiApiKey: required("OPENAI_API_KEY"),
    gmail: getGmailConfig(),
  };
}

/** Gmail config, or null if it hasn't been authorized yet. */
function getGmailConfig(): GmailConfig | null {
  const clientId = Bun.env.GMAIL_CLIENT_ID;
  const clientSecret = Bun.env.GMAIL_CLIENT_SECRET;
  const refreshToken = Bun.env.GMAIL_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;

  return {
    clientId,
    clientSecret,
    refreshToken,
    // Use an explicit override if set, otherwise build it from BANK_SENDERS.
    searchQuery:
      Bun.env.GMAIL_SEARCH_QUERY ||
      buildSearchQuery(Number(Bun.env.GMAIL_LOOKBACK_DAYS) || 2),
  };
}

// --- Month helpers ---------------------------------------------------------

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-04-01" -> "April - 2026" (used as the Google Sheet tab name). */
export function getMonthSheetName(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00");
  const month = MONTH_NAMES[date.getMonth()];
  const year = date.getFullYear();
  return `${month} - ${year}`;
}

/** Today's month tab, e.g. "May - 2026". */
export function getCurrentMonthSheetName(): string {
  return getMonthSheetName(new Date().toISOString().split("T")[0]!);
}
