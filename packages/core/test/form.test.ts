import assert from "node:assert/strict";
import test from "node:test";

import { applyEdits, buildForm, explain, parseSource, planChanges, renderFormHtml } from "../src/index.ts";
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

test("a locked row shows the file's own text, a short lock name, and the reason on its own line", () => {
  const html = renderFormHtml(buildForm(parseSource([MARKER, "// <o>Watchdog <0-15>", "//   <i>How long before the reset.", "#define WDT (1<<3)", END].join("\n"))), { interactive: true });
  assert.match(html, /<span class="roval">\(1&lt;&lt;3\)<\/span><span class="ro" title="value expression[^"]*">表达式<\/span>/, "what the file writes, then the kind of lock");
  assert.match(html, /<div class="help[^>]*>值是表达式，改写它等于替你改代码<br>How long before the reset\./, "the reason leads the block, so one item keeps one divider");
  assert.match(html, /class="row ctl[^"]* cont"/, "and the row hands its divider to that block");
  assert.ok(!html.includes("data-role=") && !html.includes("<input") && !html.includes("<select"), "a box nobody can type in only hints that something is broken");
  assert.ok(!html.includes(">locked<"), "the English word never reaches the panel");

  const bare = renderFormHtml(buildForm(parseSource([MARKER, "// <o>Count <0-9>", "#define CNT", END].join("\n"))), { interactive: true });
  assert.match(bare, /<span class="ro" title="[^"]*">没有值<\/span>/);
  assert.ok(!bare.includes('<span class="roval"'), "a macro with no value after it has no text to show");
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
  assert.equal(explain(outOfRange.rejected[0]?.reason as string, "typed").text, "9 不在注解允许的 1…8 里", "a value someone typed is not the file's fault");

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

test("a change that lands on the value already in the file is never announced as a write", () => {
  const parsed = parseSource([MARKER, "// <q.0> Ir <q.1> Is", "#define MASK 0x03FC0000U", END].join("\n"));
  const [ir] = buildForm(parsed).items.filter((i) => i.name === "MASK");
  const plan = planChanges(parsed, [{ id: ir?.id as string, value: false }]);
  assert.deepEqual(plan.rejected, []);
  assert.equal(plan.edits.length, 0, "the bit already holds that value");
});

test("items sharing one annotation line are separate rows and compose into one write", () => {
  const parsed = parseSource([MARKER, "// <q.0> Ir <q.1> Is <q.2> Isd", "#define MASK 0x03FC0000U", END].join("\n"));
  const rows = buildForm(parsed).items.filter((i) => i.name === "MASK");
  assert.deepEqual(rows.map((i) => i.label), ["Ir", "Is", "Isd"]);
  assert.equal(new Set(rows.map((i) => i.id)).size, 3, "every item on the line needs its own row id");

  const plan = planChanges(parsed, [{ id: (rows[0] as FormItem).id, value: true }, { id: (rows[1] as FormItem).id, value: true }]);
  assert.deepEqual(plan.rejected, []);
  assert.equal(plan.edits.length, 1);
  assert.equal(plan.edits[0]?.text, "0x03FC0003U", "the two checked bits, not whichever row won the id");
});

test("a number box holds the number the way the file writes it", () => {
  const hexWord = buildForm(parseSource([MARKER, "// <o>Prescaler <0-255>", "#define PSC 0x0A", END].join("\n"))).items.find((i) => i.name === "PSC");
  assert.equal(hexWord?.numberText, "0x0A", "the file pads to two digits, and the box copies the whole span");
  assert.equal(hexWord?.displayNumber, 10, "the number behind it is still a number");

  const decimal = buildForm(parseSource([MARKER, "// <o>Stack <0-2048>", "#define STACK 1024", END].join("\n"))).items.find((i) => i.name === "STACK");
  assert.equal(decimal?.numberText, "1024", "a decimal file keeps a decimal box");

  const field = buildForm(parseSource([MARKER, "// <o1.20..31>BA <0x0-0xFFF00000:0x100000><#/0x100000>", "    _WDWORD(0xFFE00000, 0x010024A9);", END].join("\n"))).items.find((i) => i.label === "BA");
  assert.equal(field?.numberText, "0x1000000", "a field's own value is not padded out to the width of the whole word");

  const html = renderFormHtml(buildForm(parseSource([MARKER, "// <o>Prescaler <0-255>", "#define PSC 0x0A", END].join("\n"))), { interactive: true });
  assert.ok(!html.includes("bitcol"), "the bit column left the form for good");
  assert.match(html, /type="text" data-role="value" value="0x0A"/, "a number input cannot hold 0x0A, a text box can");
});

test("a box never holds a number the core would read back as something else", () => {
  const octal = buildForm(parseSource([MARKER, "// <o>Period <f.o>", "#define PERIOD 15", END].join("\n"))).items.find((i) => i.name === "PERIOD");
  assert.equal(octal?.value, "017", "the row reads as C octal");
  assert.equal(octal?.numberText, "15", "the box stays decimal: the parser has no octal, so 017 would come back as 17");
});

test("the other reading shows up only where the box is not the file's own number", () => {
  const scaled = parseSource([MARKER, "// <o1.20..31>BA <0x0-0xFFF00000:0x100000><#/0x100000>", "    _WDWORD(0xFFE00000, 0x010024A9);", END].join("\n"));
  const plain = parseSource([MARKER, "// <o>Prescaler <0-255>", "#define PSC 0x0A", END].join("\n"));

  const autoScaled = renderFormHtml(buildForm(scaled), { interactive: true });
  assert.match(autoScaled, /value="0x1000000"/, "the box holds the scaled number in the file's base");
  assert.match(autoScaled, /= 16777216</, "and the scaled row says what that number is in plain decimal");
  assert.match(autoScaled, /stored \/1048576/, "with the scale itself spelled out next to it");

  const autoPlain = renderFormHtml(buildForm(plain), { interactive: true });
  assert.ok(!autoPlain.includes('class="hint"'), "a box that already matches the file explains nothing further");
  assert.match(renderFormHtml(buildForm(plain), { interactive: true, echo: "always" }), /= 10</, "always offers the reading wherever the box is not decimal");
  assert.match(renderFormHtml(buildForm(scaled), { interactive: true, echo: "never" }), /stored \/1048576/, "never still keeps the scale, which is not a reading");
  assert.ok(!renderFormHtml(buildForm(scaled), { interactive: true, echo: "never" }).includes("= 16777216"), "but the reading is gone");
});

test("values living in code statements are rewritten in place", () => {
  const parsed = parseSource([
    MARKER,
    "// <o>Timeout ms <0-1000>",
    "static const uint32_t TIMEOUT_MS = 500; // ms",
    "// <o>Mode <0=> Off <1=> On",
    "cfg.mode = 0;",
    "// <o>Rate",
    "rate = clk / 2;",
    END,
  ].join("\n"));
  const { items } = buildForm(parsed);
  const idOf = (label: string): string => {
    const item = items.find((i) => i.label === label);
    assert.ok(item, `missing row ${label}`);
    return item.id;
  };

  const timeout = planChanges(parsed, [{ id: idOf("Timeout ms"), value: 750 }]);
  assert.deepEqual(timeout.rejected, []);
  assert.equal(timeout.edits[0]?.original, "500");
  assert.equal(timeout.edits[0]?.text, "750");
  assert.match(applyEdits(parsed, timeout.edits).split("\n")[2] ?? "", /^static const uint32_t TIMEOUT_MS = 750; \/\/ ms$/);

  const mode = planChanges(parsed, [{ id: idOf("Mode"), value: "1" }]);
  assert.deepEqual(mode.rejected, []);
  assert.equal(mode.edits[0]?.text, "1");

  const expression = planChanges(parsed, [{ id: idOf("Rate"), value: 8 }]);
  assert.equal(expression.edits.length, 0);
  assert.match(expression.rejected[0]?.reason as string, /value expression "clk \/ 2" is recognised but never rewritten/);
});

test("a form long enough to scroll gets a section rail, a short one does not", () => {
  const long: string[] = [MARKER];
  for (let s = 0; s < 4; s++) {
    long.push(`// <h>Section ${s}`);
    for (let i = 0; i < 12; i++) long.push(`//   <o>Value ${s}-${i} <0-99>`, `#define V${s}_${i} ${i}`);
    long.push("// </h>");
  }
  long.push(END);
  const html = renderFormHtml(buildForm(parseSource(long.join("\n"))), { interactive: true });

  assert.match(html, /<nav class="rail" id="rail">/);
  assert.match(html, /<a class="lvl0" data-jump="(sec-\d+)" href="#\1" title="Section 0"><span class="pend" data-pend-for="\1"><\/span><span class="txt">Section 0<\/span><\/a>/);
  assert.match(html, /<div class="row heading" id="sec-0"/);
  assert.equal((html.match(/data-section="sec-0"/g) ?? []).length, 12, "the twelve rows under the first heading point back at it");
  assert.equal((html.match(/data-section=/g) ?? []).length, 48, "every control row belongs to a section");

  const short = renderFormHtml(buildForm(parseSource([MARKER, "// <h>One", "//   <o>A <0-9>", "#define A 1", "// </h>", END].join("\n"))), { interactive: true });
  assert.ok(!short.includes('class="rail"'), "a form that fits a screen needs no rail");
  assert.ok(!short.includes("data-pend-for="));
});

test("an <h> labels a block without indenting it, each <e> adds one level", () => {
  const parsed = parseSource([MARKER, "// <h>Group", "// <e>Outer", "//   <e>Inner", "//     <o>A <0-9>", "#define A 1", "//   </e>", "// </e>", "// </h>", END].join("\n"));
  assert.deepEqual(buildForm(parsed).items.map((i) => i.depth), [0, 0, 1, 2]);

  const html = renderFormHtml(buildForm(parsed), { interactive: true });
  assert.ok(html.includes('style="--pad:calc(4ch + 7px)"'), "a row states its indent once, and the padding reads it from there");
  assert.match(html, /\.row::after[^{]*\{[^}]*left: *var\(--pad/, "so does its divider, which is why a nested row's line is shorter");
});

test("each <h> block is framed as one card", () => {
  const parsed = parseSource([
    MARKER,
    "// <o>Loose <0-9>", "#define L 1",
    "// <h>Inputs", "//   <o>X <0-9>", "#define X 1",
    "// <h>Outputs", "//   <o>Y <0-9>", "#define Y 1",
    END,
  ].join("\n"));
  const html = renderFormHtml(buildForm(parsed), { interactive: true });
  assert.equal((html.match(/<div class="sect">/g) ?? []).length, 2, "one framed section per heading, never nested");
  assert.ok(html.indexOf(">Loose<") < html.indexOf('<div class="sect">'), "a row before any heading stays unframed");
  assert.match(html, /<div class="row ctl tail"/, "the row closing a section is marked, so nothing draws a line under it");
});

test("a divider closes an item, so it never falls between a row and its own description", () => {
  const parsed = parseSource([
    MARKER,
    "// <h>Inputs",
    "//   <o>X <0-9>", "//   <i>How many inputs.", "#define X 1",
    "//   <o>Z <0-3>", "//   <i>Over its range.", "#define Z 9",
    "//   <o>Y <0-9>", "#define Y 1",
    "// </h>",
    END,
  ].join("\n"));
  const html = renderFormHtml(buildForm(parsed), { interactive: true });
  assert.equal((html.match(/class="row ctl[^"]*cont/g) ?? []).length, 2, "both rows with blocks below them hand the divider down");
  assert.match(html, /<div class="help"/, "a description alone carries the line");
  assert.match(html, /<div class="why"[^>]*><div class="wline"/, "so does the sentence about a bad value, above the description it goes with");
  assert.match(html, /\.row\.cont::after \{ background: transparent/, "and the row itself draws nothing");
});

test("a value the file already holds outside its own range rings the row and says so under it", () => {
  const parsed = parseSource([MARKER, "// <o>Level <1-8>", "//   <i>Six is plenty.", "#define LEVEL 42", END].join("\n"));
  const row = pick(buildForm(parsed).items, "Level");
  assert.equal(row.violation, "42 is outside the range 1..8");
  assert.deepEqual(row.errors, []);

  const html = renderFormHtml(buildForm(parsed), { interactive: true });
  assert.match(html, /class="row ctl[^"]*badrow"/, "the ring marks the row");
  assert.match(html, /<div class="why"[^>]*><div class="wline" title="42 is outside the range 1\.\.8">文件里写的是 42，不在注解允许的 1…8 里<\/div>/, "and the sentence sits under it, the English one hover away");
  assert.match(html, /<span class="hint range">有效范围 1…8<\/span>/, "what the box allows is quoted beside the box, while the box is in use");
  assert.ok(!html.includes('<span class="err"') && !html.includes("showTip"), "nothing about an error asks anyone to hover first");
});

test("what the parser could not read lands on the nearest row at or below it", () => {
  const parsed = parseSource([MARKER, "// <h>Inputs", "//   <o>X <0-9> <weird>", "#define X 5", END].join("\n"));
  const { items } = buildForm(parsed);
  assert.deepEqual(pick(items, "Inputs").errors, ["parse:unclosed-block:h block opened here is never closed"]);
  assert.match(pick(items, "X <weird>").errors[0] ?? "", /^parse:literal-token:<weird> is not an annotation/);

  const html = renderFormHtml(buildForm(parsed), { interactive: true });
  assert.match(html, /<div class="row heading[^"]*"[^>]*data-problems="[^"]*一直没关掉[^"]*"/, "the unclosed block is told where its heading is");
  assert.match(html, /<div class="wline" title="parse:unclosed-block:h block opened here is never closed">这一节的 &lt;h&gt; 一直没关掉/, "in words, with the core's own line behind them");
  assert.match(html, /<span class="hint range">有效范围 0…9<\/span><input type="text" data-role="value" value="5"/, "and the box quotes what it allows without moving the box");
  assert.match(html, /id="problems"[^>]*>2 处错误</, "both of them count");

  const clean = renderFormHtml(buildForm(parseSource([MARKER, "// <h>Inputs", "//   <o>X <0-9>", "#define X 5", "// </h>", END].join("\n"))), { interactive: true });
  assert.match(clean, /id="problems" hidden/, "a form with nothing wrong says nothing");
});

test("an emptied or fractional number box is refused instead of writing zero", () => {
  const parsed = parseSource([MARKER, "// <o>Prescaler <0-255>", "#define PSC 0x0A", END].join("\n"));
  const item = buildForm(parsed).items.find((i) => i.name === "PSC");
  assert.ok(item);
  for (const value of ["", "   ", "1.5", "12abc"]) {
    const plan = planChanges(parsed, [{ id: item.id, value }]);
    assert.equal(plan.edits.length, 0, `${JSON.stringify(value)} reaches no file`);
    assert.equal(plan.rejected.length, 1, `${JSON.stringify(value)} says why`);
  }
  // What a person can type is what a C literal can hold, and the file's own notation still wins.
  assert.equal(planChanges(parsed, [{ id: item.id, value: "0x1F" }]).edits[0]?.text, "0x1F");
  assert.equal(planChanges(parsed, [{ id: item.id, value: "0b101" }]).edits[0]?.text, "0x05");
});
