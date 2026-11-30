import assert from "node:assert/strict";
import test from "node:test";

import { applyEdits, buildForm, editOption, editValue, editWrites, enums, parseSource, planChanges, previewEdits, walk } from "../src/index.ts";
import type { ControlNode, EditFailure, FileEdit, ParsedSource } from "../src/index.ts";

const MARKER = "// <<< Use Configuration Wizard in Context Menu >>>";
const END = "// <<< end of configuration section >>>";

function allControls(parsed: ParsedSource): ControlNode[] {
  const out: ControlNode[] = [];
  walk(parsed.nodes, (node) => {
    if (node.kind === "control") out.push(node);
  });
  return out;
}

function only(parsed: ParsedSource, name: string): ControlNode {
  const hit = allControls(parsed).find((c) => c.target.name === name);
  assert.ok(hit, `no control bound to ${name}`);
  return hit;
}

function must(edit: FileEdit | EditFailure): FileEdit {
  if ("error" in edit) assert.fail(`refused: ${edit.error}`);
  return edit;
}

test("rewriting a hex macro keeps its base, padding, suffix and column alignment", () => {
  const parsed = parseSource([MARKER, "// <o>Stack size <0-1024>", "#define STACK     0x0400U   // bytes", END].join("\n"));
  assert.equal(applyEdits(parsed, [must(editValue(only(parsed, "STACK"), 0x200))]), [MARKER, "// <o>Stack size <0-1024>", "#define STACK     0x0200U   // bytes", END].join("\n"));
});

test("a preview span covers the whole changed token, not just the characters that differ", () => {
  const parsed = parseSource([MARKER, "// <o>Stack size <0-1024>", "#define STACK     0x0400U   // bytes", END].join("\n"));
  const [row] = previewEdits(parsed, [must(editValue(only(parsed, "STACK"), 0x200))]);
  assert.deepEqual(row?.spans, [{ start: 18, end: 25, was: "0x0400U", now: "0x0200U" }]);
  assert.equal(row?.after.slice(row.spans[0]?.start, row.spans[0]?.end), row?.spans[0]?.now);
});

test("line endings and the BOM are preserved around an edit", () => {
  const parsed = parseSource(`\uFEFF${MARKER}\r\n// <q>Flag\r\n#define FLAG 1 /* on */\r\n${END}\r\n`);
  const out = applyEdits(parsed, [must(editValue(only(parsed, "FLAG"), 0))]);
  assert.ok(out.startsWith("\uFEFF"));
  assert.equal(out, `\uFEFF${MARKER}\r\n// <q>Flag\r\n#define FLAG 0 /* on */\r\n${END}\r\n`);
});

test("a write is refused when the line no longer holds the text the span was taken from", () => {
  const parsed = parseSource([MARKER, "// <o>Stack size", "#define STACK 0x400", END].join("\n"));
  const edit = must(editValue(only(parsed, "STACK"), 0x800));
  parsed.lines[2] = "#define STACK 0x401";
  assert.throws(() => applyEdits(parsed, [edit]), /no longer holds "0x400"/);
});

test("two edits covering one value are refused instead of silently merged", () => {
  const parsed = parseSource([MARKER, "// <o>A", "// <o>B", "#define BOTH 1", END].join("\n"));
  const controls = allControls(parsed);
  const a = must(editValue(controls[0] as ControlNode, 0));
  const b = must(editValue(controls[1] as ControlNode, 1));
  assert.throws(() => applyEdits(parsed, [a, b]), /cover the same value/);
});

test("a bare define still reports why it cannot be written", () => {
  const parsed = parseSource([MARKER, "// <q>NoValue", "#define FLAG", END].join("\n"));
  const bare = editValue(only(parsed, "FLAG"), 1);
  assert.ok("error" in bare && bare.error === "#define without a value");
});

test("each line of a continued string define is written on its own", () => {
  const parsed = parseSource([MARKER, "// <s0.8>Vendor", "// <s1.4>Product", '#define VEND "Keil" \\', '        "MSFT"', END].join("\n"));
  const [vendor, product] = allControls(parsed);
  const edits = [must(editValue(vendor as ControlNode, "ACME")), must(editValue(product as ControlNode, "AB"))];
  assert.deepEqual(edits.map((e) => e.line), [3, 4]);
  const text = applyEdits(parsed, edits).split("\n");
  assert.equal(text[3], '#define VEND "ACME" \\');
  assert.equal(text[4], '        "AB"');
});

test("an option list writes identifiers verbatim and keeps the current number syntax", () => {
  const parsed = parseSource([MARKER, "// <o>Mode <0=> Off <0x10=> Hardware <EXT=> External", "#define MODE 0x00", END].join("\n"));
  const control = only(parsed, "MODE");
  const options = enums(control);
  assert.equal(must(editOption(control, options[1] as (typeof options)[number])).text, "0x10");
  assert.equal(must(editOption(control, options[2] as (typeof options)[number])).text, "EXT");
});

test("a bit-field write reads the rest of the word before changing the field", () => {
  const parsed = parseSource([MARKER, "// <o.0..3>Nibble <0-15>", "#define WORD 0xff", END].join("\n"));
  assert.equal(must(editValue(only(parsed, "WORD"), 2)).text, "0xf2");
});

test("several bit fields on one hex macro keep the source letter case", () => {
  const parsed = parseSource([MARKER, "// <o.8..11> High nibble <0-15>", "// <o.4..7> Low nibble <0-15>", "#define WORD 0x0A00U", END].join("\n"));
  const [high, low] = allControls(parsed);
  const composed = must(editWrites([{ node: high as ControlNode, value: 0 }, { node: low as ControlNode, value: 12 }]));
  assert.equal(composed.text, "0x00C0U");
});

test("a lossy scale conversion is carried on the edit for the confirmation step", () => {
  const parsed = parseSource([MARKER, "// <o>Stack [bytes] <64-4096:8><#/4>", "#define STK 256", END].join("\n"));
  const edit = must(editValue(only(parsed, "STK"), 999));
  assert.equal(edit.text, "249");
  assert.match(edit.note as string, /999 scaled by \/4 is 249\.75, stored as 249/);
  const [preview] = previewEdits(parsed, [edit]);
  assert.equal(preview?.before, "#define STK 256");
  assert.equal(preview?.after, "#define STK 249");
});

test("one pass can rewrite several controls in the same file", () => {
  const parsed = parseSource([MARKER, "// <q>One", "#define ONE 1", "// <o>Two", "#define TWO 0x10", END].join("\n"));
  const a = must(editValue(only(parsed, "ONE"), 0));
  const b = must(editValue(only(parsed, "TWO"), 0x20));
  assert.equal(applyEdits(parsed, [b, a]), [MARKER, "// <q>One", "#define ONE 0", "// <o>Two", "#define TWO 0x20", END].join("\n"));
});

test("an annotation in a block comment writes back the same bytes", () => {
  const fence = (text: string): string => `/* <<< ${text} >>> */`;
  const parsed = parseSource([fence("Use Configuration Wizard in Context Menu"), "/* <o>Stack size <0-1024> */", "#define STACK     0x0400U   // bytes", fence("end of configuration section")].join("\n"));
  assert.equal(applyEdits(parsed, [must(editValue(only(parsed, "STACK"), 0x200))]), [fence("Use Configuration Wizard in Context Menu"), "/* <o>Stack size <0-1024> */", "#define STACK     0x0200U   // bytes", fence("end of configuration section")].join("\n"));
});

test("a number inside a statement rewrites only that number", () => {
  const parsed = parseSource([MARKER, "// <o> RST low pulse time (ms) <5-5000>", "            if (_lcd_ctx.state_timer >= 0x14)", END].join("\n"));
  const control = allControls(parsed)[0] as ControlNode;
  assert.equal(applyEdits(parsed, [must(editValue(control, 50))]), [MARKER, "// <o> RST low pulse time (ms) <5-5000>", "            if (_lcd_ctx.state_timer >= 0x32)", END].join("\n"));
});

test("two bit fields on one command byte inside an array write as a single edit", () => {
  const parsed = parseSource([
    MARKER,
    "// <h> Mode Set",
    "//   <o.2> BE: Booster Efficiency <0=> Level 1 <1=> Level 2",
    "//   <o.4..7> FR: Frame Rate <5=> 63Hz <0xE=> 113Hz",
    "                0xE0,",
    "// </h>",
    END,
  ].join("\n"));
  const form = buildForm(parsed, "dal_lcd.c");
  const be = form.items.find((i) => i.label.startsWith("BE"));
  const fr = form.items.find((i) => i.label.startsWith("FR"));
  assert.ok(be && fr, "both bit fields should bind to the command byte");
  assert.equal(be.value, "Level 1");
  assert.equal(fr.value, "113Hz");
  const plan = planChanges(parsed, [{ id: be.id, value: "1" }, { id: fr.id, value: "5" }]);
  assert.deepEqual(plan.rejected, []);
  assert.equal(plan.edits.length, 1);
  assert.equal(applyEdits(parsed, plan.edits), [
    MARKER,
    "// <h> Mode Set",
    "//   <o.2> BE: Booster Efficiency <0=> Level 1 <1=> Level 2",
    "//   <o.4..7> FR: Frame Rate <5=> 63Hz <0xE=> 113Hz",
    "                0x54,",
    "// </h>",
    END,
  ].join("\n"));
});
