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
  const html = renderFormHtml({ title: "t", items, diagnostics: [], fileProblems: [] }, { variant: "vscode" });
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
  assert.match(autoScaled, /存 \/1048576/, "with the scale itself spelled out next to it");
  assert.match(renderFormHtml(buildForm(scaled), { interactive: true, locale: "en" }), /stored \/1048576/, "and English keeps its own wording");

  const autoPlain = renderFormHtml(buildForm(plain), { interactive: true });
  assert.ok(!autoPlain.includes('class="hint"'), "a box that already matches the file explains nothing further");
  assert.match(renderFormHtml(buildForm(plain), { interactive: true, echo: "always" }), /= 10</, "always offers the reading wherever the box is not decimal");
  assert.match(renderFormHtml(buildForm(scaled), { interactive: true, echo: "never" }), /存 \/1048576/, "never still keeps the scale, which is not a reading");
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
  assert.match(html, /<a class="lvl0" data-jump="(sec-\d+)" href="#\1" data-label="Section 0" title="Section 0"><span class="pend" data-pend-for="\1"><\/span><span class="txt">Section 0<\/span><\/a>/);
  assert.match(html, /<div class="row heading" id="sec-0"/);
  assert.equal((html.match(/data-section="sec-0"/g) ?? []).length, 12, "the twelve rows under the first heading point back at it");
  assert.equal((html.match(/data-section=/g) ?? []).length, 48, "every control row belongs to a section");

  const short = renderFormHtml(buildForm(parseSource([MARKER, "// <h>One", "//   <o>A <0-9>", "#define A 1", "// </h>", END].join("\n"))), { interactive: true });
  assert.ok(!short.includes('class="rail"'), "a form that fits a screen needs no rail");
  assert.ok(!short.includes("data-pend-for="));
});

test("a section with trouble shows that count in the rail, ahead of the edits waiting in it", () => {
  const sections = (badIn: number) => {
    const source: string[] = [MARKER];
    for (let s = 0; s < 4; s++) {
      source.push(`// <h>Section ${s}`);
      for (let i = 0; i < 12; i++) source.push(`//   <o>Value ${s}-${i} <0-99>`, `#define V${s}_${i} ${s === 1 && i < badIn ? 1234 : i}`);
      source.push("// </h>");
    }
    source.push(END);
    return source.join("\n");
  };

  const html = renderFormHtml(buildForm(parseSource(sections(2))), { interactive: true });
  assert.match(
    html,
    /<a class="lvl0" data-jump="(sec-\d+)" href="#\1" data-label="Section 1" title="Section 1 · 2 处问题" data-bad="2"><span class="pend bad" data-pend-for="\1">2<\/span>/,
    "the badge slot holds the problem count, in red, before the pending number gets a turn",
  );
  assert.equal((html.match(/data-bad=/g) ?? []).length, 1, "only the section with the trouble is marked");
  assert.match(renderFormHtml(buildForm(parseSource(sections(1))), { interactive: true }), /title="Section 1 · 1 处问题"/);

  const en = renderFormHtml(buildForm(parseSource(sections(2))), { interactive: true, locale: "en" });
  assert.match(en, /title="Section 1 · 2 problems"/);
  assert.match(renderFormHtml(buildForm(parseSource(sections(1))), { interactive: true, locale: "en" }), /title="Section 1 · 1 problem"/);
});

test("the script the panel ships is JavaScript the webview can actually run", () => {
  const html = renderFormHtml(buildForm(parseSource([MARKER, "// <h>G", "//   <o>A <0-9>", "#define A 1", "// </h>", END].join("\n"))), { interactive: true });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
  assert.equal(scripts.length, 1, "an interactive form ships one client script");
  const client = scripts[0] as string;
  // A single unbalanced quote in that string leaves the panel dead on arrival: the file renders, and
  // nothing in it answers a click.
  assert.doesNotThrow(() => new Function(client), "the embedded client parses");
  assert.ok(!client.includes("</script>"), "and it never ends itself early");
  // The client is written in arrow functions, where `arguments` does not exist, and it is shipped
  // through a template literal, where a backslash has to be doubled to survive.
  assert.ok(!/\barguments\b/.test(client), "it reaches its placeholders as parameters, not through arguments");
  assert.ok(!/\(d\+\)/.test(client), "and no regex in it lost its backslash on the way out");
});

test("an <n> line reads as secondary and is never counted as an item", () => {
  const source = [MARKER, "// <n>Device pack: ARM.CMSIS.5.9.0", "// <h>Group", "// <o>A <0-9>", "#define A 1", "//   <i>Explains A", "// </h>", "// <h>Second", "//   <o>B <0-9>", "#define B 2", "// </h>", END].join("\n");
  const html = renderFormHtml(buildForm(parseSource(source), "pack.h"), { variant: "hybrid" });

  assert.match(html, /<div class="hcount">2 项 · 0 项只读<\/div>/, "two controls — not two controls plus two headings plus a note");
  assert.match(html, /<div class="row note[^"]*"[^>]*><span class="label">Device pack: ARM\.CMSIS\.5\.9\.0<\/span>/, "the <n> line stays where the file wrote it");
  assert.match(html, /\.note \{ color: var\(--vscode-descriptionForeground, #9d9d9d\); font-size: 11px; \}/, "one step down in size, same colour — fainter would be unreadable");
  assert.match(html, /\.row\.note::after \{ background: transparent; \}/, "and no divider, which is what made it look like an item with nothing to set");
});

test("the header ranks what the file is, where it is, and how big the form is", () => {
  const parsed = parseSource([MARKER, "// <o>A <0-9>", "#define A 1", "// <s>Name", '#define N "x"', END].join("\n"));
  const model = buildForm(parsed, "RTE_Device.h");
  const long = "C:/Users/me/AppData/Local/Arm/Packs/Keil/STM32F1xx_DFP/2.3.0/Boards/Keil/MCBSTM32C/emWin/Example/RTE/Device/STM32F107VC/RTE_Device.h";
  const html = renderFormHtml(model, { subtitle: long });

  assert.match(
    html,
    /<div class="head"><div class="hmain"><h1>RTE_Device\.h<\/h1><div class="sub" title="C:\/Users\/me[^"]+">C:\/Users\/me[^"]+STM32F107VC<\/div><\/div><div class="hcount">\d+ 项 · \d+ 项只读<\/div>/,
    "name, then the directory it lives in, then the counts — each in its own element",
  );
  assert.ok(!/class="sub"[^>]*>[^<]*RTE_Device\.h/.test(html), "the file name is not repeated inside its own path");
  assert.match(html, /<div class="sub" title="C:\/Users\/me[^"]+">C:\/Users[^<]* … [^<]*STM32F107VC<\/div>/, "a 140-character pack path loses its middle, not the directories that say which pack it is");
  assert.match(renderFormHtml(model, { subtitle: "C:\\a\\b\\RTE_Device.h" }), /<div class="sub" title="C:\\a\\b\\RTE_Device\.h">C:\\a\\b<\/div>/, "a Windows path cuts at the last separator too");
  assert.match(html, /\.head \.sub \{[^}]*text-overflow: ellipsis/, "and a 140-character path truncates rather than pushing the counts out of sight");
  assert.ok(renderFormHtml(model).includes('<h1>RTE_Device.h</h1>'), "a front end that passes no subtitle still gets the title and the counts");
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

test("a file the editor decoded wrongly is said once for the file, not as one row's fault", () => {
  const parsed = parseSource([MARKER, "// <o>Stack size <0-1024> \uFFFD", "#define STACK 512", END].join("\n"));
  assert.equal(parsed.encoding, "bad-decode", "a replacement character means a byte the codec could not read");
  assert.equal(parseSource([MARKER, "// <o>Stack size <0-1024>", "#define STACK 512", END].join("\n")).encoding, "utf-8", "an ordinary file is untouched by this");

  const model = buildForm(parsed);
  assert.equal(model.fileProblems.length, 1, "the file carries the reason");
  assert.ok(model.items.every((i) => !i.errors.length), "and no row is made to stand for it");

  const html = renderFormHtml(model, { interactive: true });
  assert.match(html, /<div class="scrim" id="file-notice"><div class="card narrow" role="alertdialog"/, "it is up before anyone edits");
  assert.match(html, /<div class="mtitle">这份文件不能写回<\/div>/);
  assert.match(html, /<div class="warn">! 文件按当前编码有 1 个字符读不出来/, "in words, with the fix in the sentence");
  assert.match(html, /<button data-act="close">知道了<\/button>/, "one answer, and the wizard closes");
  assert.ok(!/<div class="row[^"]*badrow/.test(html), "nothing in the form is ringed as if it were at fault");
  assert.match(html, /<button class="prob" id="problems" hidden[^>]*>/, "and it is not counted as a section error");

  const out = renderFormHtml(model);
  assert.match(out, /<div class="filewarn">/, "a plain export has no one to acknowledge it, so it stays a banner");
  assert.ok(!out.includes('id="file-notice"'), "and no dialog that would never clear");

  const plan = planChanges(parsed, [{ id: model.items.find((i) => i.name === "STACK")?.id as string, value: 999 }]);
  assert.equal(plan.edits.length, 0, "no edit can be sure it lands on the right bytes");
  assert.equal(explain(plan.rejected[0]?.reason ?? "", "typed").chip, "编码", "and the refusal uses the same words");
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

test("one language per panel, with every string coming from the same table", () => {
  const parsed = parseSource([MARKER, "// <o>Level <1-8>", "#define LEVEL 42", END].join("\n"));
  const zh = renderFormHtml(buildForm(parsed), { interactive: true });
  const en = renderFormHtml(buildForm(parsed), { interactive: true, locale: "en" });

  assert.match(zh, /<html lang="zh-CN">/);
  assert.match(en, /<html lang="en">/);
  assert.match(zh, /id="problems"[^>]*>1 处错误</);
  assert.match(en, /id="problems"[^>]*>1 error</, "English agrees the count with the word after it");
  assert.match(en, /<div class="wline"[^>]*>the file holds 42, outside the 1…8 the annotation allows</);
  assert.match(en, /<span class="hint range">valid range 1…8<\/span>/);
  assert.match(en, /<script id="ui-strings" type="application\/json">/, "the client gets its words as data, not as hardcoded text");
  const decode = (n: number, locale: "zh" | "en"): string => explain(`parse:bad-decode:the text holds ${n} character${n === 1 ? "" : "s"} the decoder could not read`, "file", locale).text;
  assert.match(decode(1, "en"), /^1 character of this file/, "and English counts it the same way");
  assert.match(decode(4, "en"), /^4 characters of this file/);
  assert.match(decode(1, "zh"), /^文件按当前编码有 1 个字符/);

  for (const reason of [
    "42 is outside the range 1..8",
    "9 does not follow the step of 2",
    "no code symbol follows the annotation",
    "2 of 5 lines in the block are commented",
    "the box is empty, so there is nothing to write",
    "the file was decoded with the wrong encoding, so its byte positions cannot be trusted",
    "parse:unclosed-block:h block opened here is never closed",
    "parse:bad-decode:the text holds 4 characters the decoder could not read, so this file is not UTF-8",
    "something the table has never heard of",
  ]) {
    for (const locale of ["zh", "en"] as const) {
      const said = explain(reason, "file", locale);
      assert.ok(!said.chip.startsWith("chip."), `${reason} has a chip in ${locale}`);
      assert.ok(!said.text.startsWith("why."), `${reason} has a sentence in ${locale}`);
    }
  }
});

test("the confirmation is read at the size the panel is read at", () => {
  const parsed = parseSource([MARKER, "// <o>Level <1-8>", "#define LEVEL 42", END].join("\n"));
  const html = renderFormHtml(buildForm(parsed), { interactive: true });

  // The dialog is the one place where the numbers have to be right the first time, so nothing in it is set
  // smaller than the 13px the rows are, and its title sits on the same step as the header's.
  for (const rule of [
    ".mtitle { font-size: 17px;",
    ".msub { font-size: 13px;",
    ".chgmeta { display: flex; align-items: baseline; gap: 8px; font-size: 13px;",
    ".code { font-family: var(--vscode-editor-font-family, monospace); font-size: 13px;",
    ".mhint { flex: 1 1 auto; font-size: 12px;",
    ".warn { font-size: 12px;",
    ".more { font-size: 12px;",
  ]) {
    assert.ok(html.includes(rule), `${rule} is in the dialog`);
  }
  // A code line with a long trailing comment runs past the card, and a sideways scrollbar would drag the
  // change above it out of view too, so the line wraps.
  assert.ok(html.includes("white-space: pre-wrap; overflow-wrap: anywhere;"), "a long code line wraps instead of scrolling");
  for (const old of [".chgmeta { display: flex; align-items: baseline; gap: 8px; font-size: 11px;", ".mtitle { font-size: 15px;"]) {
    assert.ok(!html.includes(old), `${old} is gone from the dialog`);
  }
});

test("a button answers the pointer: it lightens under the mouse and sinks when pressed", () => {
  const parsed = parseSource([MARKER, "// <o>Level <1-8>", "#define LEVEL 5", END].join("\n"));
  const model = buildForm(parsed);
  for (const variant of ["uvision", "vscode", "hybrid"] as const) {
    const html = renderFormHtml(model, { variant, interactive: true });
    assert.ok(html.includes("button { cursor: pointer; transition: background .08s linear, filter .08s linear, transform .06s linear; }"), `${variant} puts a hand on every button`);
    assert.ok(html.includes("button:active { filter: brightness(.85); transform: translateY(1px); }"), `${variant} moves the button when it is pressed`);
    assert.match(html, /button:hover \{ background: [^;]+; \}/, `${variant} changes colour under the mouse`);
  }
  const dark = renderFormHtml(model, { variant: "hybrid", interactive: true });
  assert.ok(dark.includes("button:hover { background: var(--vscode-button-hoverBackground, #1177bb); }"), "the dark skins hover to the editor's own button colours");
  assert.ok(dark.includes("button.ghost:hover { background: var(--vscode-button-secondaryHoverBackground, #45494e); }"));
  assert.ok(renderFormHtml(model, { variant: "uvision", interactive: true }).includes("button:hover { background: #e6e6e6; }"), "the light skin stays in greys");
});
