// Which annotation syntax does the local corpus actually use, and in whose files?
// Run: node packages/core/tools/syntax_census.mjs tools/.tmp/corpus.txt [name-filter]
import { readFileSync } from "node:fs";

import { parseSource, walk } from "../src/index.ts";

const list = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const filter = process.argv[3];
const files = filter ? list.filter((f) => f.toLowerCase().includes(filter.toLowerCase())) : list;

const bump = (map, key, by = 1) => map.set(key, (map.get(key) ?? 0) + by);

const letters = new Map();
const modifiers = new Map();
const perVendor = new Map();
const samples = new Map();

const vendorOf = (file) => {
  const m = /[\\/]Packs[\\/]([^\\/]+)[\\/]/i.exec(file);
  return m ? m[1] : "other";
};

for (const file of files) {
  const vendor = vendorOf(file);
  const text = readFileSync(file, "utf8");
  const parsed = parseSource(text);
  for (const annotation of parsed.annotations) {
    const tag = annotation.tag;
    const shape = tag.closing
      ? `/${tag.letter}${tag.skip !== undefined ? tag.skip : ""}`
      : `${tag.letter}${tag.inverted ? "!" : ""}${tag.bit !== undefined ? `.${tag.bit}` : tag.bitFrom !== undefined ? `.${tag.bitFrom}..${tag.bitTo}` : ""}${tag.part !== undefined ? `.p${tag.part}` : ""}${tag.size !== undefined && tag.part === undefined ? `.s${tag.size}` : ""}${tag.identifier ? " NAME" : ""}`;
    bump(letters, shape);
    bump(perVendor.set(vendor, perVendor.get(vendor) ?? new Map()).get(vendor), shape);
  }
  walk(parsed.nodes, (node) => {
    if (node.kind !== "control") return;
    for (const modifier of node.modifiers) {
      const kind =
        modifier.kind === "range"
          ? `range:${modifier.syntax}${modifier.step ? "+step" : ""}`
          : modifier.kind === "scale"
            ? `scale:${modifier.op}`
            : modifier.kind === "format"
              ? `format:${modifier.base}`
              : modifier.kind;
      bump(modifiers, kind);
      if (!samples.has(kind)) samples.set(kind, `${file.replace(/^.*[\\/]Packs[\\/]/, "")}:${node.line} ${(parsed.lines[node.line] ?? "").trim()}`);
    }
  });
  for (const raw of text.match(/<(?:_unity_|identifier=|value=)/g) ?? []) bump(modifiers, `token:${raw}`);
}

const show = (title, map) => {
  console.log(`\n== ${title} ==`);
  for (const [key, n] of [...map].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(7), key);
};

console.log(`files: ${files.length}`);
show("tag shapes", letters);
show("modifiers", modifiers);
console.log("\n== modifier samples ==");
for (const [kind, where] of samples) console.log(kind.padEnd(18), where);
console.log("\n== tag shapes by vendor ==");
for (const [vendor, map] of [...perVendor].sort((a, b) => b[1].size - a[1].size)) {
  const rare = [...map].filter(([shape]) => !/^(h|e|e!|q|o|o!|i|n|d)$/.test(shape));
  if (!rare.length) continue;
  console.log(vendor, [...rare].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s}=${n}`).join(" "));
}
