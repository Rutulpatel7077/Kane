// Kane Finance Widget for Scriptable (iOS)
// Medium-size widget: spent vs budget, remaining, category breakdown
//
// Setup:
// 1. Run `bun run build:widget` to generate kane-widget.built.js with your URL
// 2. Copy kane-widget.built.js contents into Scriptable
// 3. Add medium Scriptable widget to home screen, select this script

// ---- CONFIG (replaced by build:widget) ----
const APPS_SCRIPT_URL = "PLACEHOLDER";
// ---- END CONFIG ----

// Cache key for offline fallback
const CACHE_KEY = "kane_finance_cache";
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.temporaryDirectory(), CACHE_KEY + ".json");

const COLORS = {
  bg: new Color("#1a1a2e"),
  card: new Color("#16213e"),
  accent: new Color("#0f3460"),
  green: new Color("#4ecca3"),
  red: new Color("#e94560"),
  yellow: new Color("#f5c518"),
  white: new Color("#eaeaea"),
  muted: new Color("#8a8a9a"),
  barBg: new Color("#2a2a4a"),
};

async function fetchSummary() {
  try {
    const req = new Request(APPS_SCRIPT_URL);
    req.timeoutInterval = 15;

    // Apps Script redirects — Scriptable's loadJSON handles redirects,
    // but loadString is safer; parse manually
    const respStr = await req.loadString();

    if (!respStr || respStr.length === 0) {
      throw new Error("Empty response");
    }

    // Apps Script sometimes returns HTML on error
    if (respStr.trim().startsWith("<!DOCTYPE") || respStr.trim().startsWith("<html")) {
      throw new Error("Got HTML instead of JSON — check Apps Script deployment");
    }

    const data = JSON.parse(respStr);

    // Validate we got something useful
    if (typeof data !== "object" || data === null) {
      throw new Error("Response is not an object");
    }

    // Cache for offline use
    try {
      fm.writeString(cachePath, JSON.stringify(data));
    } catch (e) {
      // Cache write failed — not critical
    }

    return { data: data, fromCache: false, error: null };
  } catch (e) {
    // Try loading from cache
    try {
      if (fm.fileExists(cachePath)) {
        const cached = JSON.parse(fm.readString(cachePath));
        return { data: cached, fromCache: true, error: String(e) };
      }
    } catch (e2) {
      // Cache also failed
    }

    return { data: null, fromCache: false, error: String(e) };
  }
}

function safeFloat(val) {
  if (val === undefined || val === null || val === "") return 0;
  var n = parseFloat(String(val));
  return isNaN(n) ? 0 : n;
}

function formatNum(n) {
  if (isNaN(n) || n === null || n === undefined) return "0";
  return Math.round(n).toLocaleString("en-US");
}

function capitalize(s) {
  if (!s || typeof s !== "string") return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function createErrorWidget(message) {
  var w = new ListWidget();
  w.backgroundColor = COLORS.bg;
  w.setPadding(16, 18, 16, 18);

  var title = w.addText("Kane");
  title.font = Font.boldSystemFont(16);
  title.textColor = COLORS.red;

  w.addSpacer(8);

  var errText = w.addText(message);
  errText.font = Font.systemFont(12);
  errText.textColor = COLORS.muted;
  errText.minimumScaleFactor = 0.7;

  w.addSpacer(4);

  var hint = w.addText("Check Apps Script deployment or network");
  hint.font = Font.systemFont(10);
  hint.textColor = COLORS.muted;

  return w;
}

function createWidget(data, fromCache) {
  var w = new ListWidget();
  w.backgroundColor = COLORS.bg;
  w.setPadding(16, 18, 16, 18);

  // Title row
  var titleStack = w.addStack();
  titleStack.layoutHorizontally();
  titleStack.centerAlignContent();

  var title = titleStack.addText("Kane");
  title.font = Font.boldSystemFont(16);
  title.textColor = COLORS.green;

  titleStack.addSpacer();

  var monthLabel = String(data.current_month || "");
  if (fromCache) monthLabel += " (cached)";
  var month = titleStack.addText(monthLabel);
  month.font = Font.mediumSystemFont(11);
  month.textColor = fromCache ? COLORS.yellow : COLORS.muted;

  w.addSpacer(6);

  // Spent / Budget
  var spent = safeFloat(data.total_spent);
  var budget = safeFloat(data.budget);
  var remaining = safeFloat(data.remaining);
  var ratio = budget > 0 ? spent / budget : 0;

  var spentStack = w.addStack();
  spentStack.layoutHorizontally();
  spentStack.bottomAlignContent();

  var spentText = spentStack.addText("$" + formatNum(spent));
  spentText.font = Font.boldSystemFont(28);
  spentText.textColor =
    ratio > 0.9 ? COLORS.red : ratio > 0.7 ? COLORS.yellow : COLORS.white;

  var ofText = spentStack.addText(" / $" + formatNum(budget));
  ofText.font = Font.systemFont(14);
  ofText.textColor = COLORS.muted;

  w.addSpacer(4);

  // Progress bar
  var barStack = w.addStack();
  barStack.layoutHorizontally();
  barStack.size = new Size(0, 6);
  barStack.cornerRadius = 3;
  barStack.backgroundColor = COLORS.barBg;

  var fillWidth = Math.min(Math.max(ratio, 0), 1.0);
  if (fillWidth > 0) {
    var fill = barStack.addStack();
    fill.size = new Size(fillWidth * 300, 6);
    fill.cornerRadius = 3;
    fill.backgroundColor =
      ratio > 0.9 ? COLORS.red : ratio > 0.7 ? COLORS.yellow : COLORS.green;
  }

  w.addSpacer(4);

  // Remaining + days
  var remStack = w.addStack();
  remStack.layoutHorizontally();

  var remText = remStack.addText("$" + formatNum(Math.abs(remaining)) + (remaining < 0 ? " over" : " left"));
  remText.font = Font.systemFont(11);
  remText.textColor = remaining < 0 ? COLORS.red : COLORS.green;

  remStack.addSpacer();

  var daysLeft = String(data.days_left || "0");
  var daysText = remStack.addText(daysLeft + " days left");
  daysText.font = Font.systemFont(11);
  daysText.textColor = COLORS.muted;

  w.addSpacer(6);

  // Top categories
  var categories = [
    "groceries", "dining", "transport", "housing", "utilities",
    "subscriptions", "shopping", "health", "entertainment", "other",
  ];

  var catData = [];
  for (var i = 0; i < categories.length; i++) {
    var c = categories[i];
    var amt = safeFloat(data[c]);
    if (amt > 0) {
      catData.push({ name: c, amount: amt });
    }
  }
  catData.sort(function (a, b) { return b.amount - a.amount; });
  catData = catData.slice(0, 3);

  for (var j = 0; j < catData.length; j++) {
    var cat = catData[j];
    var catStack = w.addStack();
    catStack.layoutHorizontally();

    var nameText = catStack.addText(capitalize(cat.name));
    nameText.font = Font.systemFont(11);
    nameText.textColor = COLORS.white;
    nameText.lineLimit = 1;

    catStack.addSpacer();

    var amtText = catStack.addText("$" + formatNum(cat.amount));
    amtText.font = Font.mediumSystemFont(11);
    amtText.textColor = COLORS.muted;
  }

  // If no categories yet
  if (catData.length === 0) {
    var noData = w.addText("No expenses yet");
    noData.font = Font.systemFont(11);
    noData.textColor = COLORS.muted;
  }

  return w;
}

// Main
var result = await fetchSummary();
var widget;

if (result.data) {
  widget = createWidget(result.data, result.fromCache);
} else {
  widget = createErrorWidget(result.error || "Failed to load data");
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentMedium();
}

Script.complete();
