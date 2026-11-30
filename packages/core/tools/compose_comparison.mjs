import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import { buildForm, parseSource, renderFormHtml } from "../src/index.ts";

const [file, out, limitArg] = process.argv.slice(2);
const limit = Number(limitArg ?? 42);
let text;
try {
  text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
} catch {
  text = new TextDecoder("gbk").decode(readFileSync(file));
}
const model = buildForm(parseSource(text), basename(file));
const shown = { ...model, items: model.items.slice(0, limit) };
const subtitle = `${file.replace(/^.*Packs./, "")} · 前 ${limit} / ${model.items.length} 行`;
const counts = shown.items.reduce((acc, item) => ({ ...acc, [item.kind]: (acc[item.kind] ?? 0) + 1 }), {});
const summary = Object.entries(counts).map(([kind, n]) => `${n} ${kind}`).join(" · ");

/** Scope one skin's flat CSS under a pane id so both skins can live in one page. */
const scope = (css, root) =>
  css
    .split("}")
    .map((block) => {
      const [sel, ...rest] = block.split("{");
      if (!sel || !rest.length) return "";
      const trimmed = sel.trim();
      if (!trimmed) return "";
      const scoped = trimmed === "body" ? root : `${root} ${trimmed}`;
      return `${scoped} {${rest.join("{")}}`;
    })
    .filter(Boolean)
    .join("\n");

const skin = (variant, root) => {
  const doc = renderFormHtml(shown, { variant, subtitle });
  const style = /<style>([\s\S]*?)<\/style>/.exec(doc)?.[1] ?? "";
  const body = /<body>([\s\S]*)<\/body>/.exec(doc)?.[1] ?? "";
  return { style: scope(style, root), body };
};

const a = skin("uvision", "#pane-a .frame");
const b = skin("vscode", "#pane-b .frame");

const fragment = `<div class="cmp">
<style>
  .cmp { font: 13px/1.6 system-ui, "Segoe UI", sans-serif; color: #14161a; }
  .cmp h2 { margin: 0 0 6px; font-size: 16px; }
  .cmp .why { color: #5a6270; margin-bottom: 12px; }
  .cmp .tabs { display: flex; gap: 8px; margin-bottom: 10px; }
  .cmp .tabs button { font: inherit; padding: 6px 14px; border: 1px solid #b9bec7; background: #f3f4f6; cursor: pointer; border-radius: 3px; }
  .cmp .tabs button.on { background: #1f6feb; color: #fff; border-color: #1f6feb; }
  .cmp .pane { display: none; }
  .cmp .pane.on { display: block; }
  .cmp .frame { border: 1px solid #b9bec7; max-height: 620px; overflow: auto; }
  .cmp .legend { margin-top: 10px; color: #5a6270; }
  .cmp code { background: #f3f4f6; padding: 1px 4px; }
${a.style}
${b.style}
</style>
<h2>向导表单的两种皮肤（同一份渲染代码，只换 CSS）</h2>
<div class="why">样本：<code>${file.replace(/^.*Packs./, "")}</code> — ${summary}。灰掉并标 locked 的行是当前解析器判定不可写的（表达式宏、多行定义、没有代码符号）。</div>
<div class="tabs"><button class="on" onclick="cmpShow('a')">A · uVision 紧凑对话框</button><button onclick="cmpShow('b')">B · VSCode 原生设置页</button></div>
<div id="pane-a" class="pane on"><div class="frame">${a.body}</div></div>
<div id="pane-b" class="pane"><div class="frame">${b.body}</div></div>
<div class="legend">A 更接近 uVision 原对话框：一行一项、控件右对齐，和 Keil 屏幕对照最方便。<br>B 更像 VSCode 自己的设置页：标签在上、提示在下，跟随 VSCode 主题变量，长标题不挤。<br>两者的数据与控件完全相同，选哪个都只改 CSS。</div>
<script>
function cmpShow(id) {
  const root = document.currentScript.closest(".cmp") || document;
  for (const p of ["a", "b"]) root.getElementById("pane-" + p).classList.toggle("on", p === id);
  const btns = root.querySelectorAll(".tabs button");
  btns[0].classList.toggle("on", id === "a");
  btns[1].classList.toggle("on", id === "b");
}
</script>
</div>`;

writeFileSync(out, fragment);
console.log(`${out}: ${model.items.length} rows total, ${limit} per pane`);
