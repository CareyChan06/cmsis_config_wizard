import { readFileSync } from "node:fs";
import { parseSource } from "../src/index.ts";

const wanted = new Set((process.argv[3] || "unknown-token,unbound,unclosed-block,unmatched-close").split(","));
const files = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const seen = {};

for (const file of files) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
  } catch {
    continue;
  }
  const r = parseSource(text);
  for (const d of r.diagnostics) {
    if (!wanted.has(d.code)) continue;
    seen[d.code] = (seen[d.code] ?? 0) + 1;
    if (seen[d.code] > 6) continue;
    console.log(`\n--- ${d.code}  ${file.replace(/^.*Packs./, "")}:${d.line + 1}  ${d.message}`);
    for (let i = Math.max(0, d.line - 2); i <= Math.min(r.lines.length - 1, d.line + 3); i++) {
      console.log(String(i + 1).padStart(5), (r.lines[i] ?? "").slice(0, 100), i === d.line ? "   <<<" : "");
    }
  }
}
