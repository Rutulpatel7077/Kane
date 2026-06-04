# Kane — Setup Guide

Kane reads forwarded bank-alert emails from a Gmail inbox, extracts the
transactions, categorizes them, and writes them to your Google Sheet. The iOS
widget reads the Sheet's `Summary` tab. A daily cron runs the whole thing.

```
Gmail (forwarded alerts)
  → Kane pipeline (extract → categorize → dedupe)
    → Google Sheet (month tabs + Summary)
      → Apps Script web app → iOS Scriptable widget
```

Already done: Google Sheet exists, service account set up, Apps Script endpoint
deployed. **What's left is the Gmail side.**

---

## What you need to set up (one time)

### 1. Pick the Gmail account & start forwarding
Use a Gmail account that receives the bank alerts (a dedicated one is cleanest).
In your bank/credit-card apps, turn on **transaction alert emails** and forward
them to this inbox (or set an auto-forward rule from your main inbox).

> Each alert email = one transaction (e.g. "You spent $24.50 at METRO").

### 2. Enable the Gmail API
Google Cloud Console → your project (the same one that owns the Sheets service
account) → **APIs & Services → Library → Gmail API → Enable**.

### 3. Configure the OAuth consent screen
APIs & Services → **OAuth consent screen**:
- User type: **External**
- Fill app name / your email
- **Add your Gmail address as a Test user** (under "Test users")
- Scopes: you can leave default; Kane requests `gmail.readonly` at auth time.

(You don't need to publish the app — test mode is fine for personal use.)

### 4. Create an OAuth "Desktop app" client
APIs & Services → **Credentials → Create credentials → OAuth client ID** →
Application type: **Desktop app**. Copy the **Client ID** and **Client secret**.

Put them in `.env`:
```
GMAIL_CLIENT_ID=xxxx.apps.googleusercontent.com
GMAIL_CLIENT_SECRET=your-secret
```

### 5. Authorize (once)
```bash
bun install
bun run authorize
```
This prints a URL → open it → approve read-only Gmail access → it saves
`GMAIL_REFRESH_TOKEN` into `.env` automatically. Done forever (no more browser).

> If it says "no refresh token": revoke Kane at
> https://myaccount.google.com/permissions and run `bun run authorize` again.

### 6. Tell Kane which banks send the alerts
Kane only reads emails from the senders listed in **`src/config.ts` →
`BANK_SENDERS`**. RBC is already there:
```ts
export const BANK_SENDERS: BankSender[] = [
  { email: "rbcroyalbankalerts@alerts.rbc.com", bank: "rbc" },
  // { email: "no-reply@americanexpress.com", bank: "amex" },
];
```
Add a line per new bank. `bank` is just a short prefix — the AI reads each email
and builds the full account label as `<bank>-<type>-<last4>`, so the same RBC
sender produces `rbc-credit-7919` for a credit card and `rbc-chequing-1234` for
a debit/chequing account.

Kane builds the Gmail search automatically: `from:(...) newer_than:2d`. Change
the window with `GMAIL_LOOKBACK_DAYS` in `.env`, or fully override it with
`GMAIL_SEARCH_QUERY` ([Gmail search syntax](https://support.google.com/mail/answer/7190)).

---

## Run it

Manually:
```bash
bun run ingest
```

Install the cron (runs at login + every 6h via launchd):
```bash
bun run setup-cron
```
- Logs: `logs/ingest.log`
- Run once immediately: `launchctl start com.kane.ingest`
- Remove it: `launchctl unload ~/Library/LaunchAgents/com.kane.ingest.plist && rm ~/Library/LaunchAgents/com.kane.ingest.plist`
- Change the cadence: edit `StartInterval` in `scripts/com.kane.ingest.plist`, re-run `bun run setup-cron`.

> **Why an interval instead of a fixed time?** On a laptop that sleeps on
> battery, fixed `StartCalendarInterval` times get silently skipped. The pipeline
> is idempotent (`GMAIL_LOOKBACK_DAYS` window + dedup), so it instead runs on
> load and every 6h, and a `StartInterval` missed during sleep fires once on the
> next wake — so it always catches up while the Mac is awake.

> **Optional — guarantee a daily run even if the laptop stays closed.** Schedule
> a daily wake so the interval reliably fires right after:
> ```bash
> sudo pmset repeat wakeorpoweron MTWRFSU 07:55:00   # verify: pmset -g sched
> ```
> (`pmset` supports one repeating wake; cancel with `sudo pmset repeat cancel`.)

---

## How it avoids double-counting
The cron re-reads the same 2-day window daily, so it sees each email more than
once. Every transaction stores its **Gmail message id** in the Sheet's `source`
column, and Kane skips any message id it has already written — so duplicates are
impossible, and two real charges that happen to look identical are both kept.

---

## The iOS widget (unchanged)
```bash
bun run build:widget          # injects APPS_SCRIPT_URL into the widget
```
Copy `widget/kane-widget.built.js` into the Scriptable app, add a medium widget,
select the script. It reads the `Summary` tab through your Apps Script endpoint.

---

## Commands reference
| Command | What it does |
|---|---|
| `bun run authorize` | One-time Gmail OAuth → saves refresh token |
| `bun run ingest` | Run the pipeline now (Gmail + any CSVs in `./input/`) |
| `bun run setup-cron` | Install the daily launchd job |
| `bun run build:widget` | Build the Scriptable widget file |
| `bun test` | Run tests |

## Project layout
```
src/
  index.ts        entry point
  pipeline.ts     the whole flow, top to bottom
  config.ts       env vars, types, categories
  gmail.ts        Gmail OAuth + fetch emails as text
  extract.ts      email text → transactions (LLM)
  categorize.ts   transaction → category (LLM)
  deduplicate.ts  skip already-seen transactions
  sheets.ts       Google Sheets read/write
  csv.ts          optional fallback: read CSVs from ./input/
scripts/
  authorize-gmail.ts   one-time OAuth
  setup-cron.sh        install launchd job
  com.kane.ingest.plist launchd template
  build-widget.ts      build the widget
widget/
  kane-widget.js   Scriptable widget source
  apps-script.js   Google Apps Script web app (serves Summary as JSON)
```
