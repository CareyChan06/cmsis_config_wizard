import { readFileSync } from "node:fs";
import { parseSource, walk } from "../src/index.ts";
const f = process.argv[2], want = Number(process.argv[3]) - 1;
const r = parseSource(readFileSync(f, "utf8"));
walk(r.nodes, (n, depth) => {
  if (n.kind === "text") return;
  if (n.target?.line === want) console.log(`${" ".repeat(depth * 2)}<${n.letter}${n.bit !== undefined ? "." + n.bit : ""}> line ${n.line + 1} target line ${n.target.line + 1} span ${n.target.valueStart}..${n.target.valueEnd} = ${JSON.stringify(n.target.valueRaw)} title=${n.title.slice(0, 50)}`);
});
