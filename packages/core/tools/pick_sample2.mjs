import { readFileSync } from "node:fs";
import { parseSource, readControl, walk } from "../src/index.ts";
const files = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const rows = [];
for (const file of files) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file)); } catch { continue; }
  const r = parseSource(text);
  let q = 0, notes = 0, bits = 0, locked = 0, total = 0, enums = 0;
  walk(r.nodes, (n) => {
    if (n.kind === "text") { notes++; return; }
    total++;
    if (n.kind === "control") { if (n.letter === "q") q++; if (n.bit !== undefined || n.bitFrom !== undefined) bits++; if (n.modifiers.some((m) => m.kind === "enum")) enums++; }
    if (n.target && readControl(n).readOnly) locked++;
  });
  if (total < 15 || total > 90) continue;
  rows.push({ file, q, notes, bits, locked, total, enums, score: Math.min(q, 6) + Math.min(notes, 4) + Math.min(bits, 6) + Math.min(locked, 4) + Math.min(enums, 4) });
}
rows.sort((a, b) => b.score - a.score);
for (const row of rows.slice(0, 10)) console.log(`q=${String(row.q).padStart(2)} notes=${String(row.notes).padStart(2)} bits=${String(row.bits).padStart(2)} locked=${String(row.locked).padStart(2)} enum=${String(row.enums).padStart(2)} total=${String(row.total).padStart(3)}  ${row.file.replace(/^.*Packs./, "")}`);
