import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import { buildForm, parseSource, renderFormHtml } from "../src/index.ts";

const [file, out, variant = "vscode", echo = "auto"] = process.argv.slice(2);
if (!file || !out) {
  console.error("usage: node packages/core/tools/preview_form.mjs <config-file> <out.html> [uvision|vscode|hybrid] [auto|always|never]");
  process.exit(2);
}
let text;
try {
  text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
} catch {
  text = new TextDecoder("gbk").decode(readFileSync(file));
}
const parsed = parseSource(text);
const model = buildForm(parsed, basename(file));
writeFileSync(out, renderFormHtml(model, { variant, subtitle: file.replace(/^.*Packs./, ""), interactive: true, echo }));
const kinds = {};
for (const item of model.items) kinds[item.kind] = (kinds[item.kind] ?? 0) + 1;
console.log(`${out}: ${model.items.length} items ${JSON.stringify(kinds)}`);
