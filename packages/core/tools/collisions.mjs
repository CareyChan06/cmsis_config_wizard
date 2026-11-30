import { readFileSync } from "node:fs";
import { editValue, parseSource, readControl, walk } from "../src/index.ts";
const files = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
let sameSpan = 0, sameLineDistinct = 0, filesWith = 0, edits = 0, sample = [];
for (const file of files) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file)); } catch { text = new TextDecoder("gbk").decode(readFileSync(file)); }
  const r = parseSource(text);
  const list = [];
  walk(r.nodes, (n) => {
    if (n.kind === "text" || !n.target) return;
    const ro = readControl(n);
    if (ro.readOnly !== undefined) return;
    if (n.bit !== undefined || n.bitFrom !== undefined) return;
    if (n.kind === "control" && n.modifiers.some((m) => m.kind === "scale")) return;
    const value = ro.literal.kind === "integer" ? ro.itemValue : ro.literal.kind === "string" ? ro.display : undefined;
    if (value === undefined) return;
    const e = editValue(n, value);
    if ("error" in e) return;
    list.push({ e, letter: n.letter, name: n.target.name });
  });
  edits += list.length;
  const byLine = new Map();
  for (const item of list) (byLine.get(item.e.line) ?? byLine.set(item.e.line, []).get(item.e.line)).push(item);
  let hit = false;
  for (const items of byLine.values()) {
    if (items.length < 2) continue;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i].e, b = items[j].e;
      if (a.line === b.line && a.start < b.end && b.start < a.end) {
        hit = true;
        if (a.start === b.start && a.end === b.end) sameSpan++; else sameLineDistinct++;
        if (sample.length < 6) sample.push(`${file.replace(/^.*Packs./, "")}:${a.line + 1} <${items[i].letter}>${a.name} + <${items[j].letter}>${b.name} [${a.start}..${a.end}] [${b.start}..${b.end}]`);
      }
    }
  }
  if (hit) filesWith++;
}
console.log(`edits=${edits} filesWithOverlappingEdits=${filesWith} sameSpan=${sameSpan} sameLineDistinctSpan=${sameLineDistinct}`);
for (const s of sample) console.log("  ", s);
