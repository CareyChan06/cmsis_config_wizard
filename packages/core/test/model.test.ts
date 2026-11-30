import assert from "node:assert/strict";
import test from "node:test";

import { parseSource } from "../src/model.ts";
import type { ControlNode, GroupNode, Node, TextNode } from "../src/types.ts";

function controls(nodes: Node[]): ControlNode[] {
  const out: ControlNode[] = [];
  const visit = (list: Node[]): void => {
    for (const node of list) {
      if (node.kind === "control") out.push(node);
      else if (node.kind === "group") visit(node.children);
    }
  };
  visit(nodes);
  return out;
}

function groups(nodes: Node[]): GroupNode[] {
  const out: GroupNode[] = [];
  const visit = (list: Node[]): void => {
    for (const node of list) {
      if (node.kind === "group") {
        out.push(node);
        visit(node.children);
      }
    }
  };
  visit(nodes);
  return out;
}

const MARKER = "//-------- <<< Use Configuration Wizard in Context Menu >>> -----------------";
const ENDMARK = "//------------- <<< end of configuration section >>> -----------------------";

test("no wizard region", () => {
  const r = parseSource("#define A 1\n");
  assert.equal(r.region, undefined);
  assert.equal(r.nodes.length, 0);
});

test("marker past line 100 is reported but still parsed", () => {
  const src = `${"// filler\n".repeat(100)}${MARKER}\n// <q>Flag\n#define FLAG 1\n${ENDMARK}\n`;
  const r = parseSource(src);
  assert.ok(r.region);
  assert.ok(r.diagnostics.some((d) => d.code === "late-marker"));
  assert.equal(controls(r.nodes)[0]?.target.name, "FLAG");
});

test("spec code example builds the expected tree", () => {
  const src = [
    MARKER,
    "//",
    "// <h>Thread Configuration",
    "// =======================",
    "//   <o>Number of concurrent running threads <0-250>",
    "//   <i> Defines max. number of threads that will run at the same time.",
    "//   <i> Default: 6",
    "#ifndef OS_TASKCNT",
    " #define OS_TASKCNT     6",
    "#endif",
    "//   <o>Default Thread stack size [bytes] <64-4096:8><#/4>",
    "#ifndef OS_STKSIZE",
    " #define OS_STKSIZE     50",
    "#endif",
    "// <q>Check for stack overflow",
    "// <i> Includes the stack checking code for stack overflow.",
    "#ifndef OS_STKCHECK",
    " #define OS_STKCHECK    1",
    "#endif",
    "// <o>Processor mode for thread execution",
    "//   <0=> Unprivileged mode",
    "//   <1=> Privileged mode",
    "#ifndef OS_RUNPRIV",
    " #define OS_RUNPRIV     1",
    "#endif",
    "// <e>Round-Robin Thread switching",
    "#ifndef OS_ROBIN",
    " #define OS_ROBIN       1",
    "#endif",
    "//   <o>Round-Robin Timeout [ticks] <1-1000>",
    "#define OS_ROBINTOUT   5",
    "// </e>",
    "// <o>ISR FIFO Queue size<4=>   4 entries  <8=>   8 entries",
    "//                         <12=> 12 entries  <16=> 16 entries",
    "#define OS_FIFOSZ      16",
    "// </h>",
    ENDMARK,
  ].join("\n");
  const r = parseSource(src);
  const group = groups(r.nodes)[0];
  assert.equal(group?.letter, "h");
  assert.equal(group?.title, "Thread Configuration");

  const [threads, stack, overflow, runpriv, timeout, fifo] = controls(r.nodes);
  assert.equal(threads?.title, "Number of concurrent running threads");
  assert.deepEqual(
    threads?.modifiers.map((m) => (m.kind === "range" ? `${m.min.value}-${m.max.value}` : m.kind)),
    ["0-250"],
  );
  assert.equal(threads?.target.name, "OS_TASKCNT");
  assert.equal(threads?.target.valueRaw, "6");
  assert.equal(threads?.target.guarded, true);
  assert.equal(threads?.tooltips.length, 2);

  const stackMod = stack?.modifiers.find((m) => m.kind === "range");
  assert.equal(stackMod && stackMod.kind === "range" ? stackMod.step?.value : undefined, 8);
  const scale = stack?.modifiers.find((m) => m.kind === "scale");
  assert.equal(scale && scale.kind === "scale" ? `${scale.op}${scale.operand}` : undefined, "/4");

  assert.equal(overflow?.letter, "q");
  assert.equal(runpriv?.modifiers.filter((m) => m.kind === "enum").length, 2);

  const enable = groups(r.nodes).find((g) => g.letter === "e");
  assert.equal(enable?.title, "Round-Robin Thread switching");
  assert.equal(enable?.target?.name, "OS_ROBIN");
  assert.equal(enable?.target?.valueRaw, "1");
  assert.equal(timeout?.target.name, "OS_ROBINTOUT");

  assert.equal(fifo?.modifiers.filter((m) => m.kind === "enum").length, 4);
  const enums = fifo?.modifiers.filter((m) => m.kind === "enum");
  assert.deepEqual(
    enums?.map((m) => (m.kind === "enum" ? `${m.value}:${m.text.trim()}` : "")),
    ["4:4 entries", "8:8 entries", "12:12 entries", "16:16 entries"],
  );
});

test("enum options nested in a group keep their labels on continuation lines", () => {
  const src = [
    MARKER,
    "//   <o TIMESTAMP_SRC>Time Stamp Source",
    "//      <dwt=>     DWT Cycle Counter",
    "//      <systick=> SysTick",
    "//      <user=>    User Timer",
    "#define TIMESTAMP_SRC  dwt",
    ENDMARK,
  ].join("\n");
  const control = controls(parseSource(src).nodes)[0];
  assert.equal(control?.target.name, "TIMESTAMP_SRC");
  assert.equal(control?.target.valueRaw, "dwt");
  assert.deepEqual(
    control?.modifiers.map((m) => (m.kind === "enum" ? m.value : "")),
    ["dwt", "systick", "user"],
  );
});

test("identifier modifiers bind the named symbol, not the next one", () => {
  const src = [
    MARKER,
    "// <o MODIFY_THIS>Modify the item after \"MODIFY_THIS\" <1-9>",
    "#define VALUE1       1000",
    "#define VALUE2       2000",
    "#define MODIFY_THIS  3000",
    ENDMARK,
  ].join("\n");
  assert.equal(controls(parseSource(src).nodes)[0]?.target.name, "MODIFY_THIS");
});

test("skip values offset the bound symbol", () => {
  const src = [MARKER, "// <o2>Skip 2 and modify the third item <1-9>", "#define VALUE1 1000", "#define VALUE2 2000", "#define MODIFY_THIS 3000", ENDMARK].join("\n");
  assert.equal(controls(parseSource(src).nodes)[0]?.target.name, "MODIFY_THIS");
});

test("every value on a code line is addressable, so one line feeds many bit fields", () => {
  const src = [
    MARKER,
    "// <e1.13> Enable Chip Select 0 (CSR0)",
    "//   <o1.20..31> BA: Base Address <0x0-0xFFF00000:0x100000><#/0x100000>",
    "//   <o1.7..8> PAGES: Page Size <0=> 1M Byte <1=> 4M Bytes",
    "//       <i> Selects Active Bits in Base Address",
    "//   </e>",
    "    _WDWORD(0xFFE00000, 0x010024A9);   // EBI_CSR0: Flash",
    ENDMARK,
  ].join("\n");
  const r = parseSource(src);
  assert.equal(r.diagnostics.filter((d) => d.code === "unbound").length, 0);
  assert.equal(r.diagnostics.filter((d) => d.code === "literal-token").length, 0, "the hex scale is a modifier, not title text");
  const [group] = groups(r.nodes);
  const [ba, pages] = controls(r.nodes);
  assert.equal(group?.bit, 13);
  for (const node of [group, ba, pages]) {
    const target = node?.target;
    assert.equal(target?.line, 6);
    assert.equal((r.lines[6] ?? "").slice(target?.valueStart, target?.valueEnd), "0x010024A9", "the address argument is never a target");
  }
  assert.deepEqual([ba?.bitFrom, ba?.bitTo, pages?.bitFrom, pages?.bitTo], [20, 31, 7, 8]);
});

test("closing tags echo their heading text without polluting the parent title", () => {
  const src = [
    MARKER,
    "// <e> USB0 Controller",
    "#define RTE_USB_USB0 1",
    "//   <h> Pin Configuration",
    "//     <o> PPWR <0=>Not used <1=>P1_7",
    "#define RTE_USB0_PPWR_ID 0",
    "//   </h> Pin Configuration",
    "// </e> USB0 Controller",
    ENDMARK,
  ].join("\n");
  const r = parseSource(src);
  const [outer, inner] = groups(r.nodes);
  assert.equal(outer?.title, "USB0 Controller");
  assert.equal(inner?.title, "Pin Configuration");
  assert.equal(r.diagnostics.filter((d) => d.code === "unbound").length, 0);
});

test("skip-numbered enable blocks pair with their closing tag", () => {
  const src = [MARKER, "// <e5>Ready/Busy Pin", "#define NAND_DEV0_RB_PIN 1", "// </e5>", ENDMARK].join("\n");
  const r = parseSource(src);
  assert.equal(groups(r.nodes)[0]?.endLine, 3);
  assert.equal(r.diagnostics.filter((d) => d.code === "unclosed-block").length, 0);
});

test("code blocks are groups that do not bind a symbol", () => {
  const src = [MARKER, "// <c1> Comment sequence block until block end when disabled", "//<i> block description", "foo", "+bar", "// </c>", ENDMARK].join("\n");
  const r = parseSource(src);
  const group = groups(r.nodes)[0];
  assert.equal(group?.letter, "c");
  assert.equal(group?.target, undefined);
  assert.equal(group?.endLine, 5);
});

test("inverted code blocks keep the bang", () => {
  const src = [MARKER, "// <!c1> Comment sequence block when enabled", "//foo", "// </c>", ENDMARK].join("\n");
  assert.equal(groups(parseSource(src).nodes)[0]?.inverted, true);
});

test("notification text and defaults", () => {
  const src = [MARKER, "// <n>Device pack: Keil.Board.1.0.0", "// <o MODE> Operation Mode", "//  <modeOne=> Mode 1", "//  <modeTwo=> Mode 2", "// <d> modeOne", "#define MODE modeTwo", ENDMARK].join("\n");
  const r = parseSource(src);
  const note = r.nodes.find((n): n is TextNode => n.kind === "text");
  assert.match(note?.note ?? "", /Device pack/);
  const control = controls(r.nodes)[0];
  assert.equal(control?.defaultValue, "modeOne");
});

test("annotation-only blocks bind nothing and report unbound", () => {
  const src = [MARKER, "// <h> WDT Control Option Byte (C0H)", "//   <e.4> Enable WDT (WDTON)", "//     <o.5..6> Window period <2=> 75% <3=> 100%", "//   </e>", "// </h>", ENDMARK].join("\n");
  const r = parseSource(src);
  assert.ok(r.diagnostics.some((d) => d.code === "unbound"));
  const control = controls(r.nodes)[0];
  assert.equal(control?.target.kind, "unbound");
  assert.equal(control?.bitFrom, 5);
  assert.equal(control?.bitTo, 6);
});

test("unclosed groups are reported", () => {
  const src = [MARKER, "// <h>Never closed", "#define A 1"].join("\n");
  assert.ok(parseSource(src).diagnostics.some((d) => d.code === "unclosed-block"));
});

test("CRLF line endings round-trip through the line splitter", () => {
  const r = parseSource(`${MARKER}\r\n// <q>Flag\r\n#define FLAG 1\r\n`);
  assert.equal(r.eols[1], "\r\n");
  assert.equal(r.lines[2], "#define FLAG 1");
});

test("BOM is stripped and reported", () => {
  const r = parseSource(`\uFEFF${MARKER}\n// <q>Flag\n#define FLAG 1\n`);
  assert.equal(r.bom, true);
  assert.equal(r.region?.markerLine, 0);
});

test("each line of a continued string define is its own writable part", () => {
  const src = [
    MARKER,
    "// <h>Inquiry Data",
    "//   <s0.8>Vendor Identification",
    "//   <s1.16>Product Identification",
    "//   <s2.4>Product Revision Level",
    '#define LUN2_DATA     "Keil    "         \\',
    '                     "Disk LUN 2      " \\',
    '                     "1.0 "',
    "// </h>",
    "#define BUFFER_SIZE 512",
    "/* <<< end of configuration section >>> */",
  ].join("\n");
  const r = parseSource(src);
  const strings = controls(r.nodes).filter((c) => c.letter === "s");
  assert.deepEqual(
    strings.map((c) => ({
      line: c.target.line,
      value: c.target.valueRaw,
      size: c.size,
      slice: (r.lines[c.target.line ?? 0] ?? "").slice(c.target.valueStart, c.target.valueEnd),
      readOnly: c.target.readOnlyReason,
    })),
    [
      { line: 5, value: '"Keil    "', size: 8, slice: '"Keil    "', readOnly: undefined },
      { line: 6, value: '"Disk LUN 2      "', size: 16, slice: '"Disk LUN 2      "', readOnly: undefined },
      { line: 7, value: '"1.0 "', size: 4, slice: '"1.0 "', readOnly: undefined },
    ],
  );
});

test("an annotation line is read in any comment style, not only //", () => {
  const src = [
    "/* <<< Use Configuration Wizard in Context Menu >>> */",
    "/* <h>Board */",
    "/*   <o>Tick <1-100> */",
    "#define TICK 10",
    "/*   <q>Beep */",
    "#define BEEP 0",
    "/* </h> */",
    "/* <<< end of configuration section >>> */",
  ].join("\n");
  const rows = controls(parseSource(src).nodes);
  assert.deepEqual(rows.map((c) => c.title), ["Tick", "Beep"]);
  assert.equal(rows[0]?.target.name, "TICK");
  assert.equal(rows[0]?.target.line, 3);
});

test("items written inside one multi-line block comment stay items", () => {
  const src = [
    "/*",
    " * <<< Use Configuration Wizard in Context Menu >>>",
    " * <h>Clock",
    " *   <o>Frequency <1-100>",
    " */",
    "#define CLK_FREQ 12",
    "/* </h> */",
    ENDMARK,
  ].join("\n");
  const parsed = parseSource(src);
  const rows = controls(parsed.nodes);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.title, "Frequency");
  assert.equal(rows[0]?.target.name, "CLK_FREQ");
  assert.equal(parsed.diagnostics.filter((d) => d.code === "unbound").length, 0);
});

test("an annotation glued to the end of a code line is not an annotation", () => {
  const rows = controls(parseSource([MARKER, "#define MODE 1 /* <o>Mode <0-3> */", ENDMARK].join("\n")).nodes);
  assert.equal(rows.length, 0);
});
