import { readFileSync } from "node:fs";

const files = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

const bump = (map, key, example) => {
  const e = (map[key] ??= { n: 0, ex: [] });
  e.n++;
  if (e.ex.length < 3 && example) e.ex.push(example);
};

const items = {}, mods = {}, values = {}, symbolForms = {}, misc = {};
let scanned = 0, annoLines = 0, lateMarker = 0, nonUtf8 = 0, crlf = 0;

const annoRe = /^\s*\/\/\s*(!?<[a-zA-Z][^>]*>)?(.*)$/;

for (const f of files) {
  let buf;
  try {
    buf = readFileSync(f);
  } catch {
    continue;
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    nonUtf8++;
    text = new TextDecoder("gbk").decode(buf);
  }
  if (/\r\n/.test(text)) crlf++;
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.includes("Use Configuration Wizard in Context Menu"));
  if (start < 0) continue;
  if (start >= 100) lateMarker++;
  scanned++;
  let end = lines.findIndex((l, i) => i > start && l.includes("end of configuration section"));
  if (end < 0) end = lines.length;

  const region = lines.slice(start, end);
  for (let i = 0; i < region.length; i++) {
    const line = region[i];
    if (!/^\s*\/\//.test(line)) continue;
    const t = line.replace(/^\s*\/\/\s*/, "");
    const m = t.match(/^(!?<[a-zA-Z][.]?[a-zA-Z0-9_.]*>)\s*(.*)$/);
    if (!m) continue;
    annoLines++;
    const tag = m[1];
    const rest = m[2];
    const kind = tag.replace(/[<>!]/g, "").replace(/\.[0-9]+$/, "");
    const bitSpec = /<<\d+\.\.?\d+>>|\.\d+\.\.\d+/.test(tag) ? "range" : /\.\d+/.test(tag) ? "bit" : "";
    bump(items, tag.replace(/(\.\d+)+$/, bitSpec ? ".x" : "") + (bitSpec ? "." + bitSpec : ""), line.trim());

    for (const mm of rest.matchAll(/<([0-9A-Za-z_.'"+-]*)(\.\.||[-.]{1,2})([0-9A-Za-z_.]+)(:[0-9A-Za-z_.]+)?>|<([A-Za-z_][0-9A-Za-z_]*)>|<[#]([*+\x2f-])([0-9A-Za-z_.]+)>|<f\.([dhob])>|<([0-9A-Za-z_]+)=>|<(0[xX][0-9a-fA-F]+|[0-9]+)=>/g)) {
      let key;
      if (mm[1] !== undefined) key = mm[2] === ".." ? "range-new" : "range-old" + (mm[4] ? "+step" : "");
      else if (mm[5] !== undefined) key = "skip/ident";
      else if (mm[6] !== undefined) key = "arith" + mm[7];
      else if (mm[8] !== undefined) key = "format." + mm[9];
      else if (mm[9] !== undefined) key = "enum-identifier";
      else key = "enum-value";
      bump(mods, key, line.trim());
    }

    for (let j = i + 1; j < Math.min(i + 6, region.length); j++) {
      const code = region[j];
      if (!code || /^\s*\/\//.test(code)) continue;
      const c = code.trim();
      if (/^#ifndef\b/.test(c)) {
        const d = region[j + 1] || "";
        const dm = d.match(/^#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.*)$/);
        if (dm) {
          bump(symbolForms, "guarded-define", code.trim());
          classifyValue(values, dm[2].trim());
        }
        break;
      }
      const dm = c.match(/^#s*define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.*)$/);
      if (dm) {
        bump(symbolForms, "bare-define", c);
        classifyValue(values, dm[2].trim());
        break;
      }
      if (/^#define\b/.test(c)) {
        bump(symbolForms, "define-no-value", c);
        break;
      }
      if (/^\s*(#if|#endif|#ifdef|#else|\}|{)/.test(c)) continue;
      const asg = c.match(/^([A-Za-z_][A-Za-z0-9_.\[\]]*)\s*=\s*(.*?);/);
      if (asg) {
        bump(symbolForms, "assignment", c);
        classifyValue(values, asg[2].trim());
        break;
      }
      bump(symbolForms, "other-code", c);
      break;
    }
  }
}

function classifyValue(map, v) {
  let k;
  if (/^0[xX][0-9a-fA-F]+[uUlL]*$/.test(v)) k = "hex+suffix";
  else if (/^0[xX][0-9a-fA-F]+$/.test(v)) k = "hex";
  else if (/^0[bB][01]+[uUlL]*$/.test(v)) k = "binary";
  else if (/^[0-9]+[uUlL]*$/.test(v)) k = "dec+suffix";
  else if (/^L?"/.test(v)) k = "string";
  else if (/^'.'/.test(v)) k = "char";
  else if (/^\{.*\}$/.test(v)) k = "array";
  else if (/[<|+*/-]|<<|>>/.test(v)) k = "expression";
  else if (/^[A-Za-z_]/.test(v)) k = "symbol-ref";
  else k = "other";
  bump(map, k, v);
}

const dump = (title, map) => {
  console.log("\n== " + title + " ==");
  for (const [k, v] of Object.entries(map).sort((a, b) => b[1].n - a[1].n).slice(0, 24)) {
    console.log(String(v.n).padStart(7), k.padEnd(22), "e.g. " + (v.ex[0] || "").slice(0, 72));
  }
};

console.log(`files scanned=${scanned} annoLines=${annoLines} markerAfterLine100=${lateMarker} nonUTF8=${nonUtf8} crlf=${crlf}`);
dump("annotation items", items);
dump("modifiers", mods);
dump("code symbol forms", symbolForms);
dump("value literals", values);
dump("misc", misc);
