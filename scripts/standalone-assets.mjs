// Next's standalone output does not include static assets; copy them next to server.js.
import fs from "node:fs";
const copy = (from, to) => { if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true }); };
copy(".next/static", ".next/standalone/.next/static");
copy("public", ".next/standalone/public");
console.log("standalone assets copied");
