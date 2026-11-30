// Fails the build if any client asset path contains "[" or "]". Hostinger serves /_next/static from its own web
// server, which returns 404 for percent-encoded brackets, breaking every dynamic-route page (see next.config.ts).
import fs from "node:fs";
import path from "node:path";
const root = ".next/static";
const bad = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (/[[\]]/.test(e.name)) bad.push(p);
    if (e.isDirectory()) walk(p);
  }
})(root);
if (bad.length) { console.error(`Static asset paths with brackets (404 on Hostinger):\n${bad.slice(0, 10).join("\n")}`); process.exit(1); }
console.log("static asset paths ok (no brackets)");
