// Browser end-to-end check of the STATIC site (what GitHub Pages serves).
// Usage: npm run build && (serve ./out under the same base path) && node scripts/e2e.mjs http://localhost:8080/<base>/
// Needs Playwright: npm i -D playwright && npx playwright install chromium
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const BASE = process.argv[2] || "http://localhost:8080/";
const log = [];
const say = (s) => { log.push(s); console.log(s); };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
const page = await ctx.newPage();
page.on("pageerror", (e) => say(`PAGE ERROR: ${e.message}`));
const t0 = Date.now();
await page.goto(BASE, { waitUntil: "load" });
await page.waitForSelector("text=North star: unique verified external visitors", { timeout: 120000 });
say(`1. First visit: embedded Postgres started and datasets loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const ns = await page.locator(".stat .v").first().innerText();
say(`   Command Center north star (actual visitors): ${ns}`);

async function ask(q) {
  const n = await page.locator(".msg.bot").count();
  await page.fill(".composer input", q);
  await page.click(".composer button.primary");
  await page.waitForFunction((k) => document.querySelectorAll(".msg.bot").length > k && !document.body.innerText.includes("Querying tools"), n, { timeout: 60000 });
  return (await page.locator(".msg.bot .ans").last().innerText()).trim();
}
await page.goto(BASE + "copilot/");
await page.waitForSelector(".composer input", { timeout: 60000 });
const before = await ask("What is the cost per verified visitor?");
say(`2. Copilot before edit: ${before.slice(0, 140)}`);

await page.goto(BASE + "data/");
await page.waitForSelector("text=Data editor", { timeout: 60000 });
await page.click("text=Add spend row");
await page.waitForSelector("text=Spend row added", { timeout: 30000 });
say("3. Data editor: added ₹20,000 Paid Social spend on 2025-04-01 (writes to att_daily_marketing)");

await page.goto(BASE + "copilot/");
await page.waitForSelector(".composer input", { timeout: 60000 });
const after = await ask("What is the cost per verified visitor?");
say(`4. Copilot after edit:  ${after.slice(0, 140)}`);
say(`   Answer changed: ${before !== after}`);

const refusal = await ask("What was actual cash collected from sponsors?");
say(`5. Unsupported question: ${refusal.slice(0, 150)}`);
await ask("Create a task to contact five colleges by Friday");
await page.click("text=Confirm & create task");
await page.waitForSelector("text=Saved ✓", { timeout: 30000 });
say("6. Copilot drafted a task; confirmed by clicking 'Confirm & create task'");

await page.goto(BASE + "tasks/");
await page.waitForSelector("text=Contact five colleges by Friday", { timeout: 60000 });
say("7. After reload: task still listed on Execution page (persisted in IndexedDB)");
await page.goto(BASE);
await page.waitForSelector("text=Marketing spend", { timeout: 60000 });
const spendRow = await page.locator("tr:has-text('Marketing spend')").first().innerText();
say(`   After reload, Command Center spend row: ${spendRow.replace(/\s+/g, " ")}`);

await page.goto(BASE + "data/");
page.once("dialog", (d) => d.accept());
await page.click("text=Reset to source data");
await page.waitForSelector("text=Database reset to source data", { timeout: 60000 });
say("8. Reset to source data: done");
await browser.close();
const fs = await import("node:fs");
fs.writeFileSync("e2e-results.txt", log.join("\n") + "\n");
