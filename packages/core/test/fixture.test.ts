import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { applyEdits, buildForm, editWrites, parseSource, readControl, valueSpanKey, walk } from "../src/index.ts";
import type { FileEdit, WriteIntent } from "../src/index.ts";

/** A generic sample config header written for these tests: GBK comments, CRLF, no end marker. */
const FIXTURE = new URL("../../../tests/wizard_sample_config.h", import.meta.url);

function decode(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("gbk").decode(buffer);
  }
}

test("the hand-written fixture reads as one region running to end of file", () => {
  const parsed = parseSource(decode(readFileSync(FIXTURE)));
  assert.ok(parsed.region, "the marker at the top of the file opens a region");
  assert.equal(parsed.region?.endLine, undefined, "no end marker means the region runs to the end of the file");
  assert.equal(parsed.diagnostics.length, 0, "nothing in this file is worth complaining about");

  const model = buildForm(parsed, "wizard_sample_config.h");
  const kinds = new Map<string, number>();
  for (const item of model.items) kinds.set(item.kind, (kinds.get(item.kind) ?? 0) + 1);
  assert.equal(model.items.length, 152);
  assert.deepEqual(Object.fromEntries(kinds), { heading: 17, number: 58, dropdown: 25, check: 52 });
  assert.equal(model.items.filter((i) => i.readOnly).length, 0, "every row in this file is editable");
  assert.ok(model.items.some((i) => i.help.some((h) => /[一-鿿]/.test(h))), "Chinese tooltips reach the form");
});

test("rewriting every control in the fixture with its own value leaves it unchanged", () => {
  const text = decode(readFileSync(FIXTURE));
  const parsed = parseSource(text);
  const groups = new Map<string, WriteIntent[]>();
  walk(parsed.nodes, (node) => {
    if (node.kind === "text" || !node.target) return;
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
    const edit = editWrites(group);
    if (!("error" in edit)) edits.push(edit);
  }
  assert.ok(edits.length > 10, `expected the fixture's values to be writable, got ${edits.length}`);
  const biggest = Math.max(...[...groups.values()].map((group) => group.length));
  assert.ok(biggest > 20, `this fixture stacks fields on one value, biggest group was ${biggest}`);
  assert.equal(applyEdits(parsed, edits), text, "the write path must be a no-op when the value has not moved");
});

test("bit fields in the fixture are addressed as fields, not as whole words", () => {
  const parsed = parseSource(decode(readFileSync(FIXTURE)));
  let fields = 0;
  let misaligned = 0;
  walk(parsed.nodes, (node) => {
    if (node.kind !== "control" || node.bitFrom === undefined) return;
    const readout = readControl(node);
    if (readout.readOnly !== undefined || readout.itemValue === undefined) return;
    const widened = editWrites([{ node, value: (readout.itemValue | (1 << 15)) >>> 0 }]);
    if ("error" in widened) return;
    if (parsed.lines[widened.line]?.slice(widened.start, widened.end) !== widened.original) misaligned++;
    fields++;
  });
  assert.ok(fields > 20, `expected the fixture to exercise field writes, got ${fields}`);
  assert.equal(misaligned, 0, "a field write has to land exactly on the value span");
});
