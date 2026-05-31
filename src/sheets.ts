import { google, type sheets_v4 } from "googleapis";
import {
  CATEGORIES,
  getCurrentMonthSheetName,
  type CategorizedTransaction,
} from "./config";

let sheetsApi: sheets_v4.Sheets;

export async function initSheets(serviceAccountKeyPath: string) {
  const keyFile = await Bun.file(serviceAccountKeyPath).json();
  const auth = new google.auth.GoogleAuth({
    credentials: keyFile,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  sheetsApi = google.sheets({ version: "v4", auth });
}

async function getExistingSheetNames(
  sheetId: string
): Promise<Set<string>> {
  const resp = await sheetsApi.spreadsheets.get({ spreadsheetId: sheetId });
  const names = new Set<string>();
  for (const sheet of resp.data.sheets || []) {
    if (sheet.properties?.title) {
      names.add(sheet.properties.title);
    }
  }
  return names;
}

async function createMonthSheet(
  sheetId: string,
  sheetName: string
): Promise<void> {
  await sheetsApi.spreadsheets.batchUpdate({
    spreadsheetId: sheetId,
    requestBody: {
      requests: [{ addSheet: { properties: { title: sheetName } } }],
    },
  });

  // Add header row
  await sheetsApi.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: `'${sheetName}'!A1:F1`,
    valueInputOption: "RAW",
    requestBody: {
      values: [["date", "description", "amount", "account", "category", "source"]],
    },
  });
}

export async function ensureMonthSheets(
  sheetId: string,
  monthNames: string[]
): Promise<void> {
  const existing = await getExistingSheetNames(sheetId);
  for (const name of monthNames) {
    if (!existing.has(name)) {
      console.log(`  Creating sheet: ${name}`);
      await createMonthSheet(sheetId, name);
    }
  }
}

export async function getExistingTransactions(
  sheetId: string,
  sheetName: string
): Promise<string[][]> {
  try {
    const resp = await sheetsApi.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: `'${sheetName}'!A2:F`,
    });
    return (resp.data.values as string[][]) || [];
  } catch {
    return [];
  }
}

export async function appendTransactions(
  sheetId: string,
  sheetName: string,
  transactions: CategorizedTransaction[]
): Promise<void> {
  if (transactions.length === 0) return;

  const rows = transactions.map((t) => [
    t.date,
    t.description,
    t.amount,
    t.account,
    t.category,
    t.source,
  ]);

  await sheetsApi.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: `'${sheetName}'!A:F`,
    valueInputOption: "RAW",
    requestBody: { values: rows },
  });
}

export async function updateSummarySheet(
  sheetId: string,
  transactions: CategorizedTransaction[],
  budget: number
): Promise<void> {
  const existing = await getExistingSheetNames(sheetId);
  if (!existing.has("Summary")) {
    await sheetsApi.spreadsheets.batchUpdate({
      spreadsheetId: sheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: "Summary" } } }],
      },
    });
  }

  // Calculate totals
  const totalSpent = Math.abs(
    transactions
      .filter((t) => t.amount < 0)
      .reduce((sum, t) => sum + t.amount, 0)
  );

  const categoryTotals: Record<string, number> = {};
  for (const cat of CATEGORIES) {
    categoryTotals[cat] = Math.abs(
      transactions
        .filter((t) => t.category === cat && t.amount < 0)
        .reduce((sum, t) => sum + t.amount, 0)
    );
  }

  const now = new Date();
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = lastDay - now.getDate();

  const currentMonth = getCurrentMonthSheetName();

  const rows = [
    ["field", "value"],
    ["current_month", currentMonth],
    ["total_spent", totalSpent.toFixed(2)],
    ["budget", budget.toFixed(2)],
    ["remaining", (budget - totalSpent).toFixed(2)],
    ["days_left", daysLeft.toString()],
    ...CATEGORIES.map((cat) => [
      cat.toLowerCase(),
      (categoryTotals[cat] || 0).toFixed(2),
    ]),
  ];

  await sheetsApi.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: `'Summary'!A1:B${rows.length}`,
    valueInputOption: "RAW",
    requestBody: { values: rows },
  });
}

const DEFAULT_BUDGET = 5000;

/**
 * Make sure the Budget tab exists and has a row for `month`, then return that
 * month's budget. New months are seeded from the "default" row so each month
 * gets its own editable budget line automatically.
 */
export async function ensureMonthlyBudget(
  sheetId: string,
  month: string
): Promise<number> {
  const existing = await getExistingSheetNames(sheetId);
  if (!existing.has("Budget")) {
    await sheetsApi.spreadsheets.batchUpdate({
      spreadsheetId: sheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: "Budget" } } }],
      },
    });
    await sheetsApi.spreadsheets.values.update({
      spreadsheetId: sheetId,
      range: "'Budget'!A1:B2",
      valueInputOption: "RAW",
      requestBody: {
        values: [
          ["month", "budget"],
          ["default", String(DEFAULT_BUDGET)],
        ],
      },
    });
  }

  const resp = await sheetsApi.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range: "'Budget'!A2:B",
  });
  const rows = (resp.data.values as string[][]) || [];

  const defaultRow = rows.find((r) => r[0] === "default");
  const defaultBudget = defaultRow ? parseFloat(defaultRow[1]!) || DEFAULT_BUDGET : DEFAULT_BUDGET;

  const monthRow = rows.find((r) => r[0] === month);
  if (monthRow) return parseFloat(monthRow[1]!) || defaultBudget;

  // No row for this month yet — seed one so the user can edit it.
  await sheetsApi.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: "'Budget'!A:B",
    valueInputOption: "RAW",
    requestBody: { values: [[month, String(defaultBudget)]] },
  });
  console.log(`  Seeded Budget row for ${month} ($${defaultBudget})`);
  return defaultBudget;
}

export async function getCurrentMonthTransactions(
  sheetId: string
): Promise<CategorizedTransaction[]> {
  const sheetName = getCurrentMonthSheetName();
  const rows = await getExistingTransactions(sheetId, sheetName);

  return rows.map((r) => ({
    date: r[0]!,
    description: r[1]!,
    amount: parseFloat(r[2]!),
    account: r[3]!,
    category: r[4] as any,
    source: r[5] || "",
  }));
}
