// Google Apps Script — Deploy as Web App
// This runs inside Google Sheets, no API keys needed.
//
// Setup:
// 1. Open your Kane Google Sheet
// 2. Extensions → Apps Script
// 3. Paste this code, replacing the default Code.gs
// 4. Deploy → New deployment → Web app
//    - Execute as: Me
//    - Who has access: Anyone
// 5. Copy the deployment URL → paste into kane-widget.js

function doGet() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Summary");
  if (!sheet) {
    return ContentService.createTextOutput(
      JSON.stringify({ error: "Summary sheet not found" })
    ).setMimeType(ContentService.MimeType.JSON);
  }

  const data = sheet.getDataRange().getValues();
  const result = {};

  // Skip header row (row 0), read key-value pairs
  for (let i = 1; i < data.length; i++) {
    result[data[i][0]] = data[i][1];
  }

  return ContentService.createTextOutput(
    JSON.stringify(result)
  ).setMimeType(ContentService.MimeType.JSON);
}
