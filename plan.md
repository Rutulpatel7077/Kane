# Kane — Personal Finance Tracker

## Overview
A local ingestion pipeline + Google Sheets backend + iOS Scriptable widget for real-time personal finance tracking. Two users (husband and wife) combine all account transactions into one unified expense view with auto-categorization and budget tracking.

---

## Architecture

```
CSV files (standardized)
  → Local TypeScript/Bun pipeline
    → OpenAI categorization
      → Google Sheets (database)
        → iOS Scriptable widget (read-only)
```

---

## Components

### 1. Standardized CSV Format

The user will convert bank exports (2 credit cards + 4 chequing accounts) into this standard format before running the pipeline.

**Schema: `input.csv`**
| Column | Type | Description |
|--------|------|-------------|
| `date` | `YYYY-MM-DD` | Transaction date |
| `description` | string | Raw transaction description from bank |
| `amount` | number | Negative = expense, Positive = income/refund |
| `account` | string | Account identifier (e.g., "td-chequing", "amex-cc") |

- Input folder: `./input/` — user drops CSVs here
- After processing, files are moved to `./processed/`

### 2. Ingestion Pipeline (TypeScript + Bun)

**Entry point:** `src/index.ts`

**Pipeline steps:**

1. **Read** — Scan `./input/` for all `.csv` files. Parse each using a CSV parser.
2. **Normalize** — Parse dates, normalize amounts (ensure expenses are negative), trim descriptions.
3. **Categorize** — Send transaction descriptions to OpenAI API (`gpt-4o-mini` is cheap and sufficient) in batches. Map each transaction to one of the predefined categories.
4. **Deduplicate** — Before writing, fetch existing transactions from the target month's sheet. Compare on `date + description + amount + account` to detect duplicates. Skip any transaction that already exists.
5. **Write** — Append new transactions to the appropriate month sheet in Google Sheets. Create the month sheet if it doesn't exist.
6. **Update Summary** — Recalculate the summary sheet with current month totals.
7. **Archive** — Move processed CSVs from `./input/` to `./processed/`.

**Key files:**
```
src/
  index.ts          — entry point, orchestrates pipeline
  csv.ts            — CSV parsing and normalization
  categorize.ts     — OpenAI batch categorization
  sheets.ts         — Google Sheets read/write operations
  deduplicate.ts    — deduplication logic
  config.ts         — categories, sheet IDs, settings
```

**Dependencies:**
- `googleapis` — Google Sheets API client
- `openai` — OpenAI API client
- `csv-parse` — CSV parsing

**Config:**
- `GOOGLE_SERVICE_ACCOUNT_KEY` — path to service account JSON
- `GOOGLE_SHEET_ID` — the spreadsheet ID
- `OPENAI_API_KEY` — OpenAI key
- Stored in `.env` file, loaded via `Bun.env`

### 3. Google Sheet Structure

**One Google Spreadsheet file.** Separate bottom tabs (sheets) per month.

#### Month Sheet (e.g., "April - 2026")

| date | description | amount | account | category |
|------|-------------|--------|---------|----------|
| 2026-04-01 | METRO GROCERY #412 | -85.30 | td-chequing | Groceries |
| 2026-04-01 | NETFLIX | -22.99 | amex-cc | Subscriptions |
| ... | ... | ... | ... | ... |

- Sorted by date ascending
- All expenses are negative, refunds/income are positive

#### Budget Sheet

| month | budget |
|-------|--------|
| April - 2026 | 5000 |
| May - 2026 | 5000 |

- Single overall monthly budget number
- User edits this directly in Google Sheets

#### Summary Sheet

Auto-updated by the pipeline after each run.

| field | value |
|-------|-------|
| current_month | April - 2026 |
| total_spent | 2340.50 |
| budget | 5000 |
| remaining | 2659.50 |
| days_left | 26 |
| groceries | 450.00 |
| dining | 220.00 |
| transport | 180.00 |
| housing | 0.00 |
| utilities | 130.00 |
| subscriptions | 85.00 |
| shopping | 340.00 |
| health | 0.00 |
| entertainment | 135.50 |
| other | 800.00 |

- Simple key-value layout so the Scriptable widget can read it easily
- Pipeline recalculates this every run

### 4. Spending Categories

Fixed set of 10:
1. Groceries
2. Dining
3. Transport
4. Housing (rent, mortgage)
5. Utilities (hydro, internet, phone)
6. Subscriptions (streaming, software)
7. Shopping (clothing, electronics, general retail)
8. Health (pharmacy, dental, medical)
9. Entertainment (movies, events, hobbies)
10. Other

The OpenAI prompt will map every transaction description to exactly one of these. If uncertain, default to "Other".

### 5. iOS Scriptable Widget

**Medium-size widget** showing:
- Total spent vs budget (e.g., "$2,340 / $5,000")
- Remaining amount
- Top 4-5 category breakdown with amounts
- Visual progress bar (spent vs budget)

**How it works:**
- Scriptable app (free, from App Store) runs a JavaScript script
- Script authenticates to Google Sheets API using a service account key embedded/configured in the script
- Reads the Summary sheet
- Renders the widget UI

**File:** `widget/kane-widget.js`

Both users install Scriptable, add this script, and add the widget to their home screen.

---

## Implementation Order

### Phase 1: Pipeline Foundation
1. Project setup — `bun init`, install dependencies, `.env` config
2. `config.ts` — categories list, env var loading, sheet config
3. `csv.ts` — parse standardized CSVs from `./input/`
4. `sheets.ts` — Google Sheets auth + read/write helpers (create month sheet, append rows, read existing rows, update summary)
5. `categorize.ts` — OpenAI batch categorization (send descriptions, get categories back)
6. `deduplicate.ts` — compare incoming vs existing transactions, return only new ones
7. `index.ts` — wire it all together: read → normalize → categorize → deduplicate → write → update summary → archive

### Phase 2: Google Sheet Setup
8. Create the Google Sheet with Budget and Summary tabs
9. Test pipeline end-to-end with sample data

### Phase 3: Scriptable Widget
10. `kane-widget.js` — read Summary sheet, render medium widget with spent/budget/categories

---

## Running the Pipeline

```bash
# Drop CSVs into ./input/ then:
bun run src/index.ts
```

No cron, no server. Manual run after downloading statements.

---

## Constraints & Decisions

- **No paid services** except OpenAI API (minimal cost — ~$0.01 per run with gpt-4o-mini)
- **No database** — Google Sheets is the single source of truth
- **No app** — Scriptable widget + Google Sheets is the entire UI
- **No real-time sync** — pipeline runs on-demand when user downloads statements
- **No e-transfer filtering** — user will handle separately
- **No PDF parsing** — user will convert to standardized CSV format
- **Deduplication is critical** — same CSV run twice must not create duplicate rows
- **Month tab format** — "MonthName - Year" (e.g., "April - 2026") for all tabs
