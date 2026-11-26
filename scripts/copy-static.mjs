// Copies the runtime files the browser needs into public/ (runs automatically before dev/build):
//  - PGlite (Postgres in WebAssembly) from node_modules
//  - db/schema.sql + db/seed.sql (generated from the unchanged Excel files by data/prepare.py)
import fs from "node:fs";
import path from "node:path";
const root = process.cwd();
const src = path.join(root, "node_modules", "@electric-sql", "pglite", "dist");
const out = path.join(root, "public", "pglite");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (const f of fs.readdirSync(src)) {
  if (/\.(js|wasm|data)$/.test(f)) {
    fs.copyFileSync(path.join(src, f), path.join(out, f));
    n++;
  }
}
const dbOut = path.join(root, "public", "db");
fs.mkdirSync(dbOut, { recursive: true });
for (const f of ["schema.sql", "seed.sql"]) fs.copyFileSync(path.join(root, "db", f), path.join(dbOut, f));
fs.writeFileSync(path.join(root, "public", ".nojekyll"), "");
console.log(`copy-static: ${n} PGlite files -> public/pglite, SQL -> public/db`);
