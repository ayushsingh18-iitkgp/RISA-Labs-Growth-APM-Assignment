// Browser check of the guided tour on the STATIC site (what GitHub Pages serves).
// Usage: npm run build && (serve ./out under the same base path) && node scripts/e2e-tour.mjs http://localhost:8080/<base>/ [screenshot-dir]
// Needs Playwright: npm i -D playwright && npx playwright install chromium
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const BASE = process.argv[2] || "http://localhost:8080/";
const SHOTS = process.argv[3] || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const errors = [];
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));

await page.goto(BASE, { waitUntil: "load" });
await page.waitForSelector("text=Current achievement", { timeout: 120000 });
await page.waitForSelector(".tour-prompt", { timeout: 10000 });
await page.waitForTimeout(400);
ok(true, "First visit shows the 'New here?' prompt after the database is ready");
if (SHOTS) await page.screenshot({ path: `${SHOTS}/00-prompt.png` });

await page.click(".tour-prompt button.primary");
const total = Number((await page.locator(".tour-count").innerText()).split("/")[1]);
ok(total > 30, `Full tour started (${total} steps)`);

const seenRoutes = new Set();
let centredWithTarget = 0;
for (let i = 0; i < total; i++) {
  await page.waitForFunction((n) => document.querySelector(".tour-count")?.textContent?.trim().startsWith(`${n} /`), i + 1, { timeout: 15000 });
  // wait until the target is found (spotlight) or the step is a centred card
  await page.waitForFunction(() => !document.body.innerText.includes("Loading this view…"), null, { timeout: 15000 });
  await page.waitForTimeout(450); // let smooth scroll settle
  const title = (await page.locator("#tour-title").innerText()).trim();
  const spot = await page.locator(".tour-spot").count();
  const url = new URL(page.url()).pathname;
  seenRoutes.add(url);
  const inView = await page.evaluate(() => {
    const p = document.querySelector(".tour-pop")?.getBoundingClientRect();
    return !!p && p.top >= 0 && p.left >= 0 && p.bottom <= innerHeight + 1 && p.right <= innerWidth + 1;
  });
  const expectCentred = ["Welcome to the Growth Command Center", "You're ready"].includes(title);
  if (!expectCentred && !spot) centredWithTarget++;
  console.log(`  ${String(i + 1).padStart(2)}. ${spot ? "spot " : "centre"} ${inView ? "" : "[CARD OFF-SCREEN] "}${url}  ${title}`);
  if (!inView) fails++;
  if (SHOTS && [0, 1, 3, 4, 8, 12, 14, 19, 22, 24, 30, 32, total - 1].includes(i)) await page.screenshot({ path: `${SHOTS}/${String(i + 1).padStart(2, "0")}.png` });
  if (i < total - 1) await page.keyboard.press("ArrowRight");
}
ok(centredWithTarget === 0, `Every targeted step found its element (${centredWithTarget} fell back to centre)`);
ok(seenRoutes.size >= 11, `Tour visited ${seenRoutes.size} pages`);
await page.click(".tour-actions button.primary"); // Finish
ok((await page.locator(".tour-root").count()) === 0, "Finish closes the overlay");

// Menu: chapters ticked, '?' shortcut, page tour
await page.keyboard.press("?");
await page.waitForSelector(".tour-menu");
await page.waitForTimeout(400);
const done = await page.locator(".tour-num.done").count();
ok(done === 8, `All 8 chapters marked complete in the menu (${done})`);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/menu.png` });
await page.keyboard.press("Escape");

await page.goto(BASE + "budget/");
await page.waitForSelector("text=Next-edition budget plan", { timeout: 60000 });
await page.click(".tour-launch > button");
await page.click(".tour-menu button:has-text('Tour this page')");
await page.waitForSelector(".tour-spot", { timeout: 15000 });
ok((await page.locator(".tour-count").innerText()).trim() === "1 / 3", "'Tour this page' on Budget & ROI runs its 3 steps");
await page.keyboard.press("Escape");
ok((await page.locator(".tour-root").count()) === 0, "Esc exits the tour");

// Chapter start from another page navigates to the chapter's page
await page.click(".tour-launch > button");
await page.click(".tour-chap:has-text('Sponsor Intelligence')");
await page.waitForFunction(() => location.pathname.endsWith("/sponsors/"), null, { timeout: 15000 });
await page.waitForSelector(".tour-spot", { timeout: 20000 });
ok(true, "Chapter launched from Budget navigates to Sponsor Intelligence and spotlights its KPIs");

// Highlighted element stays clickable: the user can follow a link and the tour follows
await page.keyboard.press("Escape");
await page.goto(BASE);
await page.waitForSelector("text=Current achievement", { timeout: 60000 });
await page.click(".tour-launch > button");
await page.click(".tour-chap:has-text('Getting started')");
await page.waitForSelector(".tour-pop", { timeout: 15000 });
await page.keyboard.press("ArrowRight");
await page.waitForFunction(() => document.querySelector("#tour-title")?.textContent?.includes("Four workspaces"), null, { timeout: 15000 });
await page.click(".side a:has-text('Funnel Analysis')");
await page.waitForFunction(() => location.pathname.endsWith("/funnel/"), null, { timeout: 15000 });
await page.waitForTimeout(800);
ok((await page.locator(".tour-root").count()) === 0 && (await page.locator(".toast").count()) === 1, "Clicking a highlighted link outside the chapter pauses the tour with a toast");

// Resume after reload
await page.click(".tour-launch > button");
await page.click(".tour-menu button:has-text('Restart'), .tour-menu button:has-text('Start full tour')");
for (let i = 0; i < 5; i++) { await page.waitForTimeout(300); await page.keyboard.press("ArrowRight"); }
await page.waitForTimeout(500);
await page.reload();
await page.waitForSelector("text=Current achievement", { timeout: 60000 });
await page.click(".tour-launch > button");
const resume = await page.locator(".tour-menu button:has-text('Resume at step')").innerText().catch(() => "");
ok(/Resume at step 6/.test(resume), `Reload keeps progress (${resume.trim() || "no resume button"})`);
await page.keyboard.press("Escape");

// Shared link starts the tour
const p2 = await ctx.newPage();
await p2.goto(BASE + "?tour=1");
await p2.waitForSelector(".tour-pop", { timeout: 60000 });
ok((await p2.locator("#tour-title").innerText()).includes("Welcome"), "?tour=1 link opens the tour directly");

// Small screen
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
const mp = await m.newPage();
await mp.goto(BASE + "?tour=1");
await mp.waitForSelector(".tour-pop", { timeout: 120000 });
await mp.keyboard.press("ArrowRight");
await mp.waitForSelector(".tour-spot", { timeout: 15000 });
const mIn = await mp.evaluate(() => { const p = document.querySelector(".tour-pop").getBoundingClientRect(); return p.left >= 0 && p.right <= innerWidth + 1 && p.bottom <= innerHeight + 1; });
ok(mIn, "Mobile: card docks inside the viewport");
await mp.waitForTimeout(600);
if (SHOTS) await mp.screenshot({ path: `${SHOTS}/mobile.png` });

ok(errors.length === 0, `No page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : "\nAll tour checks passed");
process.exit(fails ? 1 : 0);
