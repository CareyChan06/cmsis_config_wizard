import assert from "node:assert/strict";
import test from "node:test";

import { buildForm, parseSource, planChanges, renderFormHtml } from "../src/index.ts";
import type { FormItem } from "../src/index.ts";

const MARKER = "// <<< Use Configuration Wizard in Context Menu >>>";
const END = "// <<< end of configuration section >>>";

function pick(items: FormItem[], label: string): FormItem {
  const hit = items.find((i) => i.label === label);
  assert.ok(hit, `no form row labelled ${label}`);
  return hit;
}

test("an unchecked enable block disables its rows the way uVision greys them", () => {
  const parsed = parseSource([MARKER, "// <e>Timer features", "//   <o>Tick <1-100>", "//   <q>Use wall clock", "// </e>", "#define TIMER_EN 0", END].join("\n"));
  const { items } = buildForm(parsed);
  assert.equal(pick(items, "Timer features").kind, "enable");
  assert.equal(pick(items, "Timer features").checked, false);
  assert.equal(pick(items, "Tick").disabled, true);
  assert.equal(pick(items, "Use wall clock").disabled, true);
});

test("a checked enable block leaves its rows writable and its own checkbox reflects the value", () => {
  const parsed = parseSource([MARKER, "// <e>Timer features", "//   <o>Tick <1-100>", "// </e>", "#define TIMER_EN 1", END].join("\n"));
  const { items } = buildForm(parsed);
  assert.equal(pick(items, "Timer features").checked, true);
  assert.equal(pick(items, "Tick").disabled, false);
});

test("inverted enable blocks read their checkbox the other way round", () => {
  const source = [MARKER, "// <!e>Debug output is off", "//   <o>Baud <9600-115200>", "// </e>", "#define DEBUG_OFF $", END];
  const off = (value: string): FormItem => {
    const { items } = buildForm(parseSource(source.join("\n").replace("$", value)));
    return pick(items, "Debug output is off");
  };
  assert.equal(off("0").checked, true);
  assert.equal(off("1").checked, false);
});

test("locked rows say why, and the renderer never drops a user string into markup", () => {
  const parsed = parseSource([MARKER, '// <o>Watchdog timeout <"ms"> <0-15>', "#define WDT (1<<3)", END].join("\n"));
  const { items } = buildForm(parsed);
  const row = pick(items, 'Watchdog timeout <"ms">');
  assert.equal(row.readOnly, 'value expression "(1<<3)" is recognised but never rewritten');
  const html = renderFormHtml({ title: "t", items, diagnostics: [] }, { variant: "vscode" });
  assert.ok(html.includes("Watchdog timeout &lt;&quot;ms&quot;&gt;"));
  assert.ok(!html.includes('label">Watchdog timeout <"ms">'));
});

test("form changes become file edits, and refused ones say why", () => {
  const parsed = parseSource([MARKER, "// <e>Module", "#define MOD_EN 1", "//   <q.4>Enable bit", "#define CFG 0x30", "//   <o>Mode <0=> Off <0x10=> HW", "#define MODE 0x00", "//   <o>Level <1-8>", "#define LEVEL 4", "// </e>", END].join("\n"));
  const { items } = buildForm(parsed);
  const idOf = (label: string): string => {
    const item = items.find((i) => i.label === label);
    assert.ok(item, `missing row ${label}`);
    return item.id;
  };

  const bit = planChanges(parsed, [{ id: idOf("Enable bit"), value: false }]);
  assert.deepEqual(bit.rejected, []);
  assert.equal(bit.edits.length, 1);
  assert.equal(bit.edits[0]?.text, "0x20");

  const option = planChanges(parsed, [{ id: idOf("Mode"), value: "0x10" }]);
  assert.equal(option.edits[0]?.text, "0x10");

  const outOfRange = planChanges(parsed, [{ id: idOf("Level"), value: 9 }]);
  assert.equal(outOfRange.edits.length, 0);
  assert.match(outOfRange.rejected[0]?.reason as string, /outside the range 1\.\.8/);

  const gone = planChanges(parsed, [{ id: "999:Nope", value: 1 }]);
  assert.match(gone.rejected[0]?.reason as string, /no longer in the file/);
});

test("fields of one define changed in the same batch become one write, not two competing ones", () => {
  const parsed = parseSource([MARKER, "// <o.0..2> DI1 mode <0=> In <1=> Out", "// <o.3..5> DI2 mode <0=> In <1=> Out", "#define DI 0b00000000", END].join("\n"));
  const ids = buildForm(parsed).items.filter((i) => i.name === "DI").map((i) => i.id);
  assert.equal(ids.length, 2, "both rows bind the same define");

  const plan = planChanges(parsed, [{ id: ids[0] as string, value: 1 }, { id: ids[1] as string, value: 3 }]);
  assert.deepEqual(plan.rejected, []);
  assert.equal(plan.edits.length, 1, "one value can only be written once");
  assert.equal(plan.edits[0]?.text, "0b00011001", "neither field may clobber the other");
  assert.equal(plan.edits[0]?.original, "0b00000000");
});
