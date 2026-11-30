import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import { buildForm, parseSource, renderFormHtml } from "../src/index.ts";

const [file, out, variant = "hybrid", limitArg] = process.argv.slice(2);
const limit = limitArg ? Number(limitArg) : Infinity;
let text;
try {
  text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
} catch {
  text = new TextDecoder("gbk").decode(readFileSync(file));
}
const model = buildForm(parseSource(text), basename(file));
const shown = { ...model, items: model.items.slice(0, limit) };
const doc = renderFormHtml(shown, { variant, subtitle: `${file.replace(/^.*Packs./, "")}${Number.isFinite(limit) && limit < model.items.length ? ` · 前 ${limit} / ${model.items.length} 行` : ""}`, interactive: true });

const style = /<style>([\s\S]*?)<\/style>/.exec(doc)?.[1] ?? "";
const body = /<body>([\s\S]*)<\/body>/.exec(doc)?.[1] ?? "";
const script = /<script>([\s\S]*?)<\/script>/.exec(doc)?.[1] ?? "";

const scoped = style
  .split("}")
  .map((block) => {
    const [sel, ...rest] = block.split("{");
    const trimmed = (sel ?? "").trim();
    if (!trimmed || !rest.length) return "";
    const root = ".wiz";
    return `${trimmed === "body" ? root : `${root} ${trimmed}`} {${rest.join("{")}}`;
  })
  .filter(Boolean)
  .join("\n");

const fragment = `<div class="wiz-host">
<style>
  .wiz { display: block; max-height: 660px; overflow: auto; border: 1px solid #b9bec7; padding: 0 14px; }
${scoped}
</style>
${body.replace('<div class="wrap">', '<div class="wrap wiz">')}
<script>${script}</script>
</div>`;

writeFileSync(out, fragment);
console.log(`${out}: ${shown.items.length}/${model.items.length} rows, variant=${variant}`);
