import { join } from "path";

const ROOT = join(import.meta.dir, "..");
const TEMPLATE = join(ROOT, "widget", "kane-widget.js");
const OUTPUT = join(ROOT, "widget", "kane-widget.built.js");

const appsScriptUrl = Bun.env.APPS_SCRIPT_URL;
if (!appsScriptUrl) {
  console.error("APPS_SCRIPT_URL is required in .env");
  process.exit(1);
}

const template = await Bun.file(TEMPLATE).text();
const output = template.replace(
  /const APPS_SCRIPT_URL\s*=\s*[\s\S]*?;/,
  `const APPS_SCRIPT_URL = "${appsScriptUrl}";`
);

await Bun.write(OUTPUT, output);
console.log(`Widget built → widget/kane-widget.built.js`);
console.log(`Copy the contents of that file into Scriptable.`);
