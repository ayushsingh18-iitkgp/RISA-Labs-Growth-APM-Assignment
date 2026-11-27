/** Builds TESTING.md from the real test run (test-results.json + per-test records in test-artifacts/). */
import fs from "node:fs";
import path from "node:path";
const root = process.cwd();
const results = JSON.parse(fs.readFileSync(path.join(root, "test-results.json"), "utf8"));
const recs: any[] = fs.readdirSync(path.join(root, "test-artifacts")).flatMap((f) => JSON.parse(fs.readFileSync(path.join(root, "test-artifacts", f), "utf8")));
const order = ["T1", "T1b", "T2", "T2b", "T3", "T4", "T5", "T6", "T6b", "T6c", "T7", "T8", "T9", "T10", "X1", "X2", "H1", "H2", "H3", "R1", "R1b", "R2", "R3", "R3b", "R3c", "R4", "R5"];
recs.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
const esc = (s: string) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
const passed = results.numPassedTests, total = results.numTotalTests;
let md = `# Testing report\n\nGenerated from an actual run of \`npm run test:report\` (Vitest ${results.testResults?.length ?? ""} files) on ${new Date(results.startTime).toISOString().slice(0, 19).replace("T", " ")} UTC.\n\n**Result: ${passed}/${total} tests passed.** Each test runs against a fresh in-memory Postgres (PGlite) seeded from the unchanged source workbooks, and calls the same engine, tool and API code the app uses.\n\n`;
md += `| # | Test | Input | Expected | Actual | Pass/Fail |\n|---|---|---|---|---|---|\n`;
for (const r of recs) md += `| ${r.id} | ${esc(r.test)} | ${esc(r.input)} | ${esc(r.expected)} | ${esc(r.actual)} | ${r.pass ? "PASS" : "FAIL"} |\n`;
const e2e = path.join(root, "e2e-results.txt");
if (fs.existsSync(e2e)) md += `\n## Browser end-to-end check (static build, real Chromium)\n\nThe exported site was served as static files (exactly what GitHub Pages serves) and driven in Chromium with Playwright (\`scripts/e2e.mjs\`). The database ran inside the page.\n\n\`\`\`\n${fs.readFileSync(e2e, "utf8").trim()}\n\`\`\`\n`;
md += `\n## What is not covered\n\n- The real Gemini API could not be reached from the build sandbox (network allowlist). The Gemini path is tested with a stubbed HTTP response (H2, H3) that follows the documented generateContent function-calling format. With a real key, the validator still blocks any untraceable number.\n- UI was checked by rendering every page in Chromium (Playwright) against the production build; there are no automated visual regression tests.\n`;
fs.writeFileSync(path.join(root, "TESTING.md"), md);
console.log(`TESTING.md written: ${passed}/${total} passed`);
