import { readFileSync } from "node:fs";
import { parseSource, readControl, walk } from "../src/index.ts";
for (const f of process.argv.slice(2)) {
  const r = parseSource(readFileSync(f, "utf8"));
  walk(r.nodes, (n) => {
    if (n.kind === "text" || !n.target) return;
    const ro = readControl(n);
    if (ro.violation) console.log(`line ${n.line + 1} <${n.letter}${n.bit !== undefined ? "." + n.bit : ""}> ${n.target.name} = ${JSON.stringify(n.target.valueRaw)} :: ${ro.violation}\n   mods=${JSON.stringify(n.modifiers)}\n   title=${n.title.slice(0, 60)}`);
  });
}
