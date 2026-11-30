import { readFileSync } from "node:fs";
import { parseSource, walk } from "../src/index.ts";
const files = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const rows = [];
for (const file of files) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file)); } catch { continue; }
  const r = parseSource(text);
  const letters = new Set(); let controls = 0, groups = 0, bits = 0, strings = 0, scales = 0, enums = 0, ranges = 0, notes = 0, tips = 0;
  walk(r.nodes, (n) => {
    if (n.kind === "text") { notes++; return; }
    if (n.kind === "group") groups++; else { controls++; if (n.bit !== undefined || n.bitFrom !== undefined) bits++; if (n.letter === "s" || n.letter === "y") strings++; }
    for (const m of n.kind === "control" ? n.modifiers : []) { if (m.kind === "scale") scales++; else if (m.kind === "enum") enums++; else if (m.kind === "range") ranges++; }
    if (n.tooltips?.length) tips++;
  });
  const score = letters.size + (bits ? 1 : 0) + (strings ? 1 : 0) + (scales ? 1 : 0) + (enums ? 1 : 0) + (tips ? 1 : 0);
  if (controls >= 12 && controls <= 120) rows.push({ file, score, controls, groups, bits, strings, scales, enums, ranges, tips, notes, letters: [...new Set(r.nodes.length ? [] : [])] });
}
rows.sort((a, b) => b.score - a.score || a.controls - b.controls);
for (const row of rows.slice(0, 12)) console.log(`${String(row.score).padStart(2)} c=${String(row.controls).padStart(3)} g=${String(row.groups).padStart(3)} bits=${String(row.bits).padStart(3)} str=${String(row.strings).padStart(3)} scale=${String(row.scales).padStart(2)} enum=${String(row.enums).padStart(3)} range=${String(row.ranges).padStart(3)} tip=${String(row.tips).padStart(3)} note=${String(row.notes).padStart(2)}  ${row.file.replace(/^.*Packs./, "")}`);
