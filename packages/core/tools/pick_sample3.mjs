import { readFileSync } from "node:fs";
import { parseSource, walk } from "../src/index.ts";
const files = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const rows = [];
for (const file of files) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file)); } catch { continue; }
  const r = parseSource(text);
  let q = 0, notes = 0, es = 0, total = 0;
  walk(r.nodes, (n) => {
    if (n.kind === "text") { notes++; return; }
    total++;
    if (n.kind === "control" && n.letter === "q") q++;
    if (n.kind === "group" && n.letter === "e") es++;
  });
  if (total < 20 || total > 200) continue;
  rows.push({ file, q, notes, es, total, score: q + es + notes });
}
rows.sort((a, b) => b.score - a.score);
for (const row of rows.slice(0, 8)) console.log(`q=${String(row.q).padStart(3)} e=${String(row.es).padStart(3)} notes=${String(row.notes).padStart(2)} total=${String(row.total).padStart(3)}  ${row.file.replace(/^.*Packs./, "")}`);
