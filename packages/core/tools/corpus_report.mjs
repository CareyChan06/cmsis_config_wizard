import { readFileSync } from "node:fs";
import { applyEdits, editToggle, parseSource, planWrite, readControl, readToggle, walk } from "../src/index.ts";

const listFile = process.argv[2];
if (!listFile) {
  console.error("usage: node packages/core/tools/corpus_report.mjs <file-list>");
  process.exit(2);
}
const files = readFileSync(listFile, "utf8")
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);

const bump = (map, key) => (map[key] = (map[key] ?? 0) + 1);
const items = {};
const mods = {};
const targets = {};
const diagCodes = {};
const samples = {};
const decodeErrors = [];
const crashes = [];
const spanErrors = {};
const spanSamples = [];
const literals = {};
const readouts = {};
const valueKinds = {};
const violations = {};
const roundTrip = { checked: 0, bad: 0, samples: [] };
const enumGaps = { count: 0, samples: [] };
const toggles = {};
const toggleTrip = { checked: 0, bad: 0, samples: [] };
let violationSample;

const classifyLiteral = (raw) => {
  const v = (raw ?? "").trim();
  let k;
  if (/^0[xX][0-9A-Fa-f]+[uUlL]*$/.test(v)) k = v.endsWith("U") || /[uL]{1,2}$/.test(v) ? "hex+suffix" : "hex";
  else if (/^[0-9]+[uUlL]*$/.test(v)) k = /[uL]/.test(v) ? "dec+suffix" : "dec";
  else if (/^0[bB][01]+[uUlL]*$/.test(v)) k = "binary";
  else if (/^L?"/.test(v)) k = "string";
  else if (/^'.'$/.test(v)) k = "char";
  else if (/^\{.*\}$/.test(v)) k = "array";
  else if (/[<>|+*/-]/.test(v)) k = "expression";
  else if (/^[A-Za-z_]/.test(v)) k = "symbol-ref";
  else if (!v) k = "empty";
  else k = "other";
  bump(literals, k);
};
/** Every `<c>` in the corpus: what it reads as, and whether comment + uncomment is the identity. */
const checkToggle = (file, source, node) => {
  const where = `${file.replace(/^.*Packs./, "")}:${node.line + 1}`;
  const state = readToggle(source, node);
  if ("error" in state) {
    bump(toggles, `locked: ${state.error.replace(/\d+/g, "N")}`);
    return;
  }
  // What the file holds, not what the box shows: for `<!c>` the two are the other way round.
  const live = node.inverted ? !state.checked : state.checked;
  bump(toggles, `${node.inverted ? "<!c>" : "<c>"} ${state.mixed ? "mixed" : live ? "code live" : "code commented"} over ${state.lines.length} line${state.lines.length === 1 ? "" : "s"}`);

  // Flip to the other state first: a block that already sits where the box shows it would make the
  // first write a no-op, and the round trip would prove nothing.
  const off = editToggle(source, node, !live);
  if ("error" in off) {
    toggleTrip.bad++;
    if (toggleTrip.samples.length < 8) toggleTrip.samples.push(`${where} refuses to ${live ? "comment" : "uncomment"}: ${off.error}`);
    return;
  }
  const flipped = parseSource(applyEdits(source, off));
  let again;
  walk(flipped.nodes, (n) => {
    if (n.kind === "group" && n.letter === "c" && n.line === node.line) again = n;
  });
  const on = again ? editToggle(flipped, again, live) : { error: "the block is not there after one write" };
  if ("error" in on) {
    toggleTrip.bad++;
    if (toggleTrip.samples.length < 8) toggleTrip.samples.push(`${where} refuses to uncomment: ${on.error}`);
    return;
  }
  toggleTrip.checked++;
  const back = applyEdits(flipped, on);
  if (back !== applyEdits(source, [])) {
    toggleTrip.bad++;
    const at = node.line + 1 + (node.skip ?? 0);
    if (toggleTrip.samples.length < 8) toggleTrip.samples.push(`${where} ${JSON.stringify(source.lines[at])} -> ${JSON.stringify(flipped.lines[at])} -> ${JSON.stringify(parseSource(back).lines[at])}`);
  }
};

let parsed = 0;
let withRegion = 0;
let controlCount = 0;

for (const file of files) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
  } catch {
    decodeErrors.push(file);
    text = new TextDecoder("gbk").decode(readFileSync(file));
  }
  let result;
  try {
    result = parseSource(text);
  } catch (err) {
    crashes.push(`${file}: ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`);
    continue;
  }
  parsed++;
  if (result.region) withRegion++;
  for (const d of result.diagnostics) {
    bump(diagCodes, d.code);
    if (!samples[d.code]) samples[d.code] = `${file.replace(/^.*Packs./, "")}:${d.line + 1} ${d.message}`;
  }
  walk(result.nodes, (node) => {
    if (node.kind === "text") return;
    if (node.kind === "group" && node.letter === "c") checkToggle(file, result, node);
    if (node.target) {
      const where = `${file.replace(/^.*Packs./, "")}:${node.line + 1}`;
      const ro = readControl(node);
      bump(valueKinds, ro.literal.kind);
      bump(readouts, ro.readOnly !== undefined ? `read-only: ${ro.readOnly}` : ro.enumText !== undefined ? "editable: option selected" : ro.literal.kind === "integer" ? "editable: number" : `editable: ${ro.literal.kind}`);
      if (ro.violation) {
        bump(violations, ro.violation.replace(/-?\d+(\.\d+)?/g, "N"));
        if (!violationSample) violationSample = `${where} ${node.target.name} = ${node.target.valueRaw} -> ${ro.violation}`;
      }
      const options = node.kind === "control" ? node.modifiers.filter((m) => m.kind === "enum") : [];
      if (options.length && ro.enumText === undefined && ro.readOnly === undefined) {
        enumGaps.count++;
        if (enumGaps.samples.length < 8) enumGaps.samples.push(`${where} ${node.target.name} = ${node.target.valueRaw} not in {${options.map((o) => o.value).join(", ")}}`);
      }
      const scalable = node.kind === "control" && node.modifiers.some((m) => m.kind === "scale");
      if (node.kind === "control" && !scalable && node.bit === undefined && node.bitFrom === undefined && ro.readOnly === undefined && ro.literal.kind === "integer") {
        roundTrip.checked++;
        const again = planWrite(node, node.target.valueRaw, ro.itemValue).raw;
        if (again !== node.target.valueRaw) {
          roundTrip.bad++;
          if (roundTrip.samples.length < 8) roundTrip.samples.push(`${where} ${node.target.name}: ${node.target.valueRaw} -> ${again}`);
        }
      }
    }
    if (node.kind === "group") {
      bump(items, node.letter + (node.bit !== undefined ? "." + node.bit : ""));
    } else {
      controlCount++;
      bump(items, node.letter + (node.bit !== undefined ? "." + node.bit : "") + (node.bitFrom !== undefined ? `.${node.bitFrom}..${node.bitTo}` : "") + (node.size !== undefined ? "." + node.size : ""));
      bump(targets, node.target.kind + (node.target.readOnlyReason ? ` (${node.target.readOnlyReason})` : ""));
      if (node.target.kind === "define" && node.target.endLine === node.target.line) {
        const line = result.lines[node.target.line] ?? "";
        const slice = line.slice(node.target.valueStart, node.target.valueEnd);
        if (slice !== node.target.valueRaw) {
          bump(spanErrors, `${file.replace(/^.*Packs./, "")}:${node.target.line + 1}`);
          if (!spanSamples.length) spanSamples.push({ file, line: node.target.line, expected: node.target.valueRaw, got: slice, text: line });
        }
        classifyLiteral(node.target.valueRaw);
      }
    }
    for (const m of node.kind === "control" ? node.modifiers : []) {
      bump(mods, m.kind === "enum" ? "enum" : m.kind === "range" ? `range.${m.syntax}${m.step ? "+step" : ""}` : m.kind === "scale" ? `scale${m.op}` : m.kind);
    }
    if (node.defaultValue !== undefined) bump(mods, "<d> default");
    if (node.tooltips.length) bump(mods, "<i> tooltip");
  });
}

const show = (title, map, limit = 30) => {
  console.log(`\n== ${title} ==`);
  const rows = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, limit);
  for (const [k, v] of rows) console.log(String(v).padStart(7), k);
};

console.log(`files=${files.length} parsed=${parsed} withRegion=${withRegion} controls=${controlCount} nonUtf8=${decodeErrors.length} crashes=${crashes.length}`);
show("items", items);
show("modifiers", mods);
show("targets", targets);
show("diagnostics", diagCodes);
console.log(`\n== span integrity == ${Object.keys(spanErrors).length} mismatches out of the single-line define targets`);
for (const s of spanSamples.slice(0, 5)) console.log(JSON.stringify(s).slice(0, 220));
show("bound value literals", literals);
show("value kinds at the accessor layer", valueKinds);
show("control readouts", readouts);
show("range violations", violations);
if (violationSample) console.log("  sample:", violationSample.slice(0, 160));
console.log(`\n== integer write round-trip == ${roundTrip.checked - roundTrip.bad}/${roundTrip.checked} keep their exact original text`);
for (const s of roundTrip.samples) console.log("  ", s.slice(0, 160));
console.log(`\n== code toggles == ${toggleTrip.checked} writable of ${Object.values(toggles).reduce((a, b) => a + b, 0)}`);
for (const [k, v] of Object.entries(toggles).sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(7), k);
console.log(`\n== toggle round-trip == ${toggleTrip.checked - toggleTrip.bad}/${toggleTrip.checked} come back byte-identical after comment + uncomment`);
for (const s of toggleTrip.samples) console.log("  ", s.slice(0, 180));
console.log(`\n== option lists with nothing selected == ${enumGaps.count}`);
for (const s of enumGaps.samples) console.log("  ", s.slice(0, 160));
console.log("\n== diagnostic samples ==");
for (const [code, sample] of Object.entries(samples)) console.log(code.padEnd(18), sample.slice(0, 110));
if (crashes.length) {
  console.log("\n== crashes ==");
  for (const c of crashes.slice(0, 10)) console.log(c.slice(0, 200));
}
