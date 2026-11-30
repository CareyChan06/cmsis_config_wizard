import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { applyEdits, editWrites, parseSource, planWrite, readControl, valueSpanKey, walk } from "../src/index.ts";
import type { FileEdit, WriteIntent } from "../src/index.ts";

const LIST = new URL("../../../tools/.tmp/corpus.txt", import.meta.url);

function corpusFiles(): string[] | undefined {
  if (!existsSync(LIST)) return undefined;
  return readFileSync(LIST, "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function decode(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("gbk").decode(buffer);
  }
}

test("every annotated header in the local Keil pack corpus parses", async (t) => {
  const files = corpusFiles();
  if (!files) {
    t.skip("no corpus list; regenerate with tools/corpus_list.sh");
    return;
  }
  assert.ok(files.length > 1000, `expected a corpus of annotated files, found ${files.length}`);

  let bound = 0;
  let controls = 0;
  let failures = 0;
  let spanErrors = 0;
  let readable = 0;
  let roundTrips = 0;
  let roundTripErrors = 0;
  for (const file of files) {
    const text = decode(readFileSync(file));
    const r = parseSource(text);
    if (!r.region) failures++;
    walk(r.nodes, (node) => {
      if (node.kind !== "text") {
        const ro = readControl(node);
        if (ro.readOnly === undefined) readable++;
        const t = node.target;
        const item = ro.itemValue;
        const scaled = node.kind === "control" && node.modifiers.some((m) => m.kind === "scale");
        if (!scaled && ro.readOnly === undefined && item !== undefined && ro.literal.kind === "integer" && t && t.endLine === t.line && t.valueRaw !== undefined && node.bit === undefined && node.bitFrom === undefined) {
          roundTrips++;
          if (planWrite(node, t.valueRaw, item).raw !== t.valueRaw) roundTripErrors++;
        }
      }
      if (node.kind !== "control") return;
      controls++;
      if (node.target.kind === "unbound") return;
      bound++;
      const { line, endLine, valueStart, valueEnd, valueRaw } = node.target;
      if (node.target.kind !== "define" || line === undefined || endLine !== line) return;
      const lineText = r.lines[line] as string;
      if (lineText.slice(valueStart, valueEnd) !== valueRaw) spanErrors++;
    });
  }
  assert.equal(spanErrors, 0, "every single-line define target must expose a value span that re-slices to its value");
  assert.equal(failures, 0, "every corpus file must contain a wizard region");
  assert.ok(controls > 50000, `expected a large control count, got ${controls}`);
  assert.ok(bound / controls > 0.97, `only ${bound}/${controls} controls bound to a code symbol`);
  assert.ok(roundTrips > 20000, `expected a large integer round-trip population, got ${roundTrips}`);
  assert.equal(roundTripErrors, 0, "rewriting a control with the value it already holds must reproduce the original text");
  assert.ok(readable > 60000, `only ${readable} bound controls expose an editable value`);
});

test("rewriting every corpus control with the value it already holds leaves every file unchanged", async (t) => {
  const files = corpusFiles();
  if (!files) {
    t.skip("no corpus list; regenerate with tools/corpus_list.sh");
    return;
  }
  let written = 0;
  let shared = 0;
  let changed = 0;
  const samples: string[] = [];
  for (const file of files) {
    const text = decode(readFileSync(file));
    const parsed = parseSource(text);
    const groups = new Map<string, WriteIntent[]>();
    walk(parsed.nodes, (node) => {
      if (node.kind === "text" || !node.target) return;
      if (node.kind === "control" && node.modifiers.some((m) => m.kind === "scale")) return;
      const readout = readControl(node);
      const value = readout.literal.kind === "integer" ? readout.itemValue : readout.literal.kind === "string" ? readout.display : undefined;
      if (value === undefined) return;
      const key = valueSpanKey(node);
      if (key === undefined) return;
      const group = groups.get(key);
      if (group) group.push({ node, value });
      else groups.set(key, [{ node, value }]);
    });
    const edits: FileEdit[] = [];
    for (const group of groups.values()) {
      if (group.length > 1) shared++;
      const edit = editWrites(group);
      if ("error" in edit) continue;
      edits.push(edit);
    }
    written += edits.length;
    let out: string;
    try {
      out = applyEdits(parsed, edits);
    } catch (err) {
      changed++;
      if (samples.length < 5) samples.push(`${file}: ${(err as Error).message}`);
      continue;
    }
    if (out === text) continue;
    changed++;
    if (samples.length < 5) {
      let i = 0;
      while (i < text.length && text[i] === out[i]) i++;
      samples.push(`${file} char ${i}: was ${JSON.stringify(text.slice(i - 30, i + 30))} now ${JSON.stringify((out as string).slice(i - 30, i + 30))}`);
    }
  }
  assert.ok(written > 30000, `expected a large write population, got ${written}`);
  assert.ok(shared > 200, `expected files where several controls share one value, got ${shared}`);
  assert.equal(changed, 0, `write-back was not a no-op:\n${samples.join("\n")}`);
});
