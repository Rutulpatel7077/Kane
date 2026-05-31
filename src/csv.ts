import { parse } from "csv-parse/sync";
import { readdir } from "fs/promises";
import { join } from "path";
import type { Transaction } from "./config";

const INPUT_DIR = join(import.meta.dir, "..", "input");

interface RawRow {
  date: string;
  description: string;
  amount: string;
  account: string;
}

function normalizeTransaction(row: RawRow): Transaction {
  const amount = parseFloat(row.amount);
  if (isNaN(amount)) {
    throw new Error(
      `Invalid amount "${row.amount}" for transaction: ${row.description}`
    );
  }

  // Validate date format
  const dateMatch = row.date.match(/^\d{4}-\d{2}-\d{2}$/);
  if (!dateMatch) {
    throw new Error(
      `Invalid date format "${row.date}". Expected YYYY-MM-DD for transaction: ${row.description}`
    );
  }

  return {
    date: row.date,
    description: row.description.trim(),
    amount,
    account: row.account.trim().toLowerCase(),
    source: "", // CSV rows have no per-row id; deduped on composite key
  };
}

export async function readAllCSVs(): Promise<{
  transactions: Transaction[];
  files: string[];
}> {
  const entries = await readdir(INPUT_DIR);
  const csvFiles = entries.filter((f) => f.endsWith(".csv"));

  if (csvFiles.length === 0) {
    console.log("No CSV files found in ./input/");
    return { transactions: [], files: [] };
  }

  const transactions: Transaction[] = [];

  for (const file of csvFiles) {
    const filePath = join(INPUT_DIR, file);
    const content = await Bun.file(filePath).text();

    const rows: RawRow[] = parse(content, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    console.log(`  ${file}: ${rows.length} transactions`);

    for (const row of rows) {
      transactions.push(normalizeTransaction(row));
    }
  }

  // Sort by date
  transactions.sort((a, b) => a.date.localeCompare(b.date));

  return { transactions, files: csvFiles };
}
