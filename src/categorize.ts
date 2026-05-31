import OpenAI from "openai";
import { CATEGORIES, type Category, type Transaction } from "./config";

const BATCH_SIZE = 50;

export async function categorizeTransactions(
  transactions: Transaction[],
  apiKey: string
): Promise<Category[]> {
  const client = new OpenAI({ apiKey });
  const categories: Category[] = [];

  for (let i = 0; i < transactions.length; i += BATCH_SIZE) {
    const batch = transactions.slice(i, i + BATCH_SIZE);
    const batchCategories = await categorizeBatch(client, batch);
    categories.push(...batchCategories);
    console.log(
      `  Categorized ${Math.min(i + BATCH_SIZE, transactions.length)}/${transactions.length}`
    );
  }

  return categories;
}

async function categorizeBatch(
  client: OpenAI,
  transactions: Transaction[]
): Promise<Category[]> {
  const descriptions = transactions
    .map((t, i) => `${i + 1}. ${t.description} ($${Math.abs(t.amount)})`)
    .join("\n");

  const response = await client.chat.completions.create({
    model: "gpt-4o-mini",
    temperature: 0,
    messages: [
      {
        role: "system",
        content: `You categorize bank transactions. Respond with ONLY a JSON array of category strings, one per transaction, in the same order.

Valid categories: ${CATEGORIES.join(", ")}

Rules:
- "Groceries" = grocery stores, supermarkets
- "Dining" = restaurants, fast food, coffee shops, bars
- "Transport" = gas, parking, transit, uber, taxi, car maintenance
- "Housing" = rent, mortgage, property tax, home maintenance
- "Utilities" = hydro, electricity, water, internet, phone bills
- "Subscriptions" = streaming services, software, memberships, gym
- "Shopping" = clothing, electronics, general retail, Amazon
- "Health" = pharmacy, dental, medical, optometrist, insurance
- "Entertainment" = movies, events, hobbies, games, sports tickets
- "Other" = anything that doesn't fit above

If uncertain, use "Other".`,
      },
      {
        role: "user",
        content: descriptions,
      },
    ],
  });

  let content = response.choices[0]?.message.content?.trim() || "[]";
  // Strip markdown code fences if present
  content = content.replace(/^```(?:json)?\n?/i, "").replace(/\n?```$/i, "");
  const parsed: string[] = JSON.parse(content);

  // Validate categories. If the model returned the wrong count, the array is
  // misaligned and unsafe to trust — fall back to "Other" for everything.
  if (parsed.length !== transactions.length) {
    console.warn(
      `  ! Expected ${transactions.length} categories, got ${parsed.length} — defaulting batch to "Other"`
    );
    return transactions.map(() => "Other" as Category);
  }

  return parsed.map((cat) => {
    if (CATEGORIES.includes(cat as Category)) return cat as Category;
    return "Other";
  });
}
