import { readFileSync } from "node:fs";
import { parseSource, walk } from "../src/index.ts";

const file = process.argv[2];
let text;
try {
  text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
} catch {
  text = new TextDecoder("gbk").decode(readFileSync(file));
}
const r = parseSource(text);
console.log(`region=${r.region ? r.region.markerLine + 1 + ".." + (r.region.endLine ? r.region.endLine + 1 : "EOF") : "none"}`);

const modText = (m) =>
  m.kind === "enum"
    ? `<${m.value}=>${m.text.trim()}`
    : m.kind === "range"
      ? `<${m.min.raw}${m.syntax === "new" ? ".." : "-"}${m.max.raw}${m.step ? ":" + m.step.raw : ""}>`
      : m.kind === "scale"
        ? `<#${m.op}${m.operand}>`
        : m.kind === "format"
          ? `<f.${m.base}>`
          : m.raw;

walk(r.nodes, (node, depth) => {
  const pad = "  ".repeat(depth);
  if (node.kind === "text") {
    console.log(`${pad}[n] ${node.note}`);
    return;
  }
  if (node.kind === "group") {
    const bit = node.bit !== undefined ? `.${node.bit}` : "";
    console.log(`${pad}<${node.inverted ? "!" : ""}${node.letter}${bit}> ${node.title}  (L${node.line + 1}${node.target ? ` -> ${node.target.name}@L${(node.target.line ?? 0) + 1}=${node.target.valueRaw}` : ""})`);
    return;
  }
  const sel = node.bitFrom !== undefined ? `.${node.bitFrom}..${node.bitTo}` : node.bit !== undefined ? `.${node.bit}` : node.size !== undefined ? `.${node.size}` : "";
  const mods = node.modifiers.map(modText).join(" ");
  console.log(
    `${pad}<${node.letter}${sel}> ${node.title}  [L${node.line + 1} -> ${node.target.kind} ${node.target.name}@L${(node.target.line ?? 0) + 1} = ${JSON.stringify(node.target.valueRaw)}${node.target.guarded ? " guarded" : ""}${node.target.readOnlyReason ? " READONLY:" + node.target.readOnlyReason : ""}]${mods ? "\n" + pad + "    " + mods : ""}${node.tooltips.length ? "\n" + pad + "    ; " + node.tooltips.join(" / ") : ""}${node.defaultValue !== undefined ? "\n" + pad + "    default=" + node.defaultValue : ""}`,
  );
});

if (r.diagnostics.length) {
  console.log(`\ndiagnostics: ${r.diagnostics.length}`);
  for (const d of r.diagnostics.slice(0, 20)) console.log(`  ${d.severity[0]} ${d.code} L${d.line + 1} ${d.message}`);
}
