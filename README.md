# Kane — Personal Finance Tracker

Reads forwarded bank-alert emails from Gmail, extracts and categorizes the
transactions with an LLM, writes them to a Google Sheet, and shows a monthly
spend summary in an iOS widget. Runs daily via a launchd cron.

```
Gmail (forwarded alerts) → extract → categorize → dedupe → Google Sheet → iOS widget
```

## Quick start
```bash
bun install
bun run authorize     # one-time Gmail OAuth
bun run ingest        # run the pipeline
bun run setup-cron    # install the daily 07:00 job
```

**Full setup (Gmail API, OAuth client, cron, widget):** see [SETUP.md](./SETUP.md).

Design notes and architecture: see [plan.md](./plan.md).
