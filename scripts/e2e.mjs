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
await page.waitForSelector("text=Current achievement", { timeout: 120000 });
say(`1. First visit: embedded Postgres started and datasets loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const kv = async (label) => (await page.locator(`.kpi:has-text("${label}") .k-val`).first().innerText()).trim();
say(`   Executive Overview: target ${await kv("Overall growth target")}, achievement ${await kv("Current achievement")}, status "${(await page.locator(".status-pill").first().innerText()).trim()}"`);

await page.goto(BASE + "analytics/");
await page.waitForSelector("text=Campaign comparison", { timeout: 60000 });
const regsAll = await kv("Registrants");
await page.click("button.chip:has-text('Paid Social')");
await page.waitForFunction((v) => { const el = [...document.querySelectorAll(".kpi")].find((k) => k.textContent.includes("Registrants")); return el && !el.textContent.includes(v); }, regsAll, { timeout: 30000 });
const regsPaid = await kv("Registrants");
await page.click("button:has-text('Clear')");
say(`   Filters: registrants all campaigns ${regsAll} → Paid Social only ${regsPaid}`);

await page.goto(BASE + "sponsors/");
await page.waitForSelector("text=Company intelligence", { timeout: 60000 });
say(`   Sponsor Intelligence: interested ${await kv("Interested companies")}, signed ${await kv("Signed partnerships")}, signed value ${await kv("Signed value")}, cash "${await kv("Cash collected")}"`);

async function ask(q) {
  const n = await page.locator(".msg.bot").count();
  await page.fill(".composer input", q);
  await page.click(".composer button.primary");
  await page.waitForFunction((k) => document.querySelectorAll(".msg.bot").length > k && !document.body.innerText.includes("Querying tools"), n, { timeout: 60000 });
  return (await page.locator(".msg.bot .ans").last().innerText()).trim();
}
await page.goto(BASE + "analyst/");
await page.waitForSelector(".composer input", { timeout: 60000 });
const before = await ask("What is the cost per verified visitor?");
say(`2. Analyst before edit: ${before.slice(0, 140)}`);

await page.goto(BASE + "data/");
await page.waitForSelector("text=Data editor", { timeout: 60000 });
await page.click("text=Add spend row");
await page.waitForSelector("text=Spend row added", { timeout: 30000 });
say("3. Data editor: added ₹20,000 Paid Social spend on 2025-04-01 (writes to att_daily_marketing)");

await page.goto(BASE + "analyst/");
await page.waitForSelector(".composer input", { timeout: 60000 });
const after = await ask("What is the cost per verified visitor?");
say(`4. Analyst after edit:   ${after.slice(0, 140)}`);
say(`   Answer changed: ${before !== after}`);

const spv = await ask("What is our sponsorship pipeline value?");
say(`   Sponsor question: ${spv.slice(0, 170)}`);
const refusal = await ask("What was actual cash collected from sponsors?");
say(`5. Unsupported question: ${refusal.slice(0, 150)}`);
await ask("Create a task to contact five colleges by Friday");
await page.click("text=Confirm & create task");
await page.waitForSelector("text=Saved ✓", { timeout: 30000 });
say("6. Analyst drafted a task; confirmed by clicking 'Confirm & create task'");

await page.goto(BASE + "tasks/");
await page.waitForSelector("text=Contact five colleges by Friday", { timeout: 60000 });
say("7. After reload: task still listed on Tasks & Execution (persisted in IndexedDB)");
await page.goto(BASE);
await page.waitForSelector("text=Budget spent", { timeout: 60000 });
say(`   After reload, Executive Overview budget spent: ${await kv("Budget spent")} (includes the added ₹20,000 row)`);

await page.goto(BASE + "data/");
page.once("dialog", (d) => d.accept());
await page.click("text=Reset to source data");
await page.waitForSelector("text=Database reset to source data", { timeout: 60000 });
say("8. Reset to source data: done");
await browser.close();
const fs = await import("node:fs");
fs.writeFileSync("e2e-results.txt", log.join("\n") + "\n");
