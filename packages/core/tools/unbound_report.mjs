// What does the code actually offer to write to when an annotation has no #define?
// Run: node packages/core/tools/unbound_report.mjs tools/.tmp/corpus.txt
import { readFileSync } from "node:fs";

import { parseSource, walk } from "../src/index.ts";

const list = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

const BARE = /^\s*(?:[0-9][0-9a-fA-FxXbB']*|'[0-9a-fA-F\\']*|"(?:[^"\\]|\\.)*")\s*,?\s*$/;

const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
const classes = new Map();
const samples = new Map();
let unbound = 0;
let bare = 0;

for (const file of list) {
  const parsed = parseSource(readFileSync(file, "utf8"));
  walk(parsed.nodes, (node) => {
    if (node.kind === "text") return;
    const target = node.target;
    if (!target || target.kind !== "unbound") return;
    unbound++;
    let next;
    for (let i = node.line + 1; i < parsed.lines.length; i++) {
      const text = parsed.lines[i];
      if (!text || !text.trim() || /^\s*\/\//.test(text)) continue;
      next = { line: i, text };
      break;
    }
    if (!next) {
      bump(classes, "no code line after the annotation");
      return;
    }
    const kind = BARE.test(next.text) ? "bare literal value" : next.text.trim().split(/\s+/)[0].slice(0, 14);
    bump(classes, kind);
    if (BARE.test(next.text)) bare++;
    if (!samples.has(kind)) samples.set(kind, `${file.replace(/^.*[\\/]Packs[\\/]/, "")}:${node.line}  ${node.target.name || node.title} -> ${JSON.stringify(next.text.trim())}`);
  });
}

console.log(`unbound controls: ${unbound}, of which a bare literal follows: ${bare}`);
console.log("\n== first code line after an unbound annotation ==");
for (const [kind, n] of [...classes].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(6), kind);
console.log("\n== samples ==");
for (const [kind, where] of samples) console.log(kind.padEnd(22), where);
