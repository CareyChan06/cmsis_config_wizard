import assert from "node:assert/strict";
import test from "node:test";

import { fieldValue, planEnumWrite, planWrite, readControl, toDisplay, fromDisplay, withFieldValue } from "../src/accessor.ts";
import { parseSource } from "../src/model.ts";
import type { ControlNode, Modifier } from "../src/types.ts";

const MARKER = "// <<< Use Configuration Wizard in Context Menu >>>";
const END = "// <<< end of configuration section >>>";

const one = (body: string): ControlNode => {
  const r = parseSource([MARKER, ...body.split("\n"), END].join("\n"));
  const found: ControlNode[] = [];
  const visit = (nodes: ReturnType<typeof parseSource>["nodes"]): void => {
    for (const node of nodes) {
      if (node.kind === "control") found.push(node);
      else if (node.kind === "group") visit(node.children);
    }
  };
  visit(r.nodes);
  assert.equal(found.length, 1, "fixture must contain exactly one control");
  return found[0] as ControlNode;
};

const optionOf = (node: ControlNode, value: string): Extract<Modifier, { kind: "enum" }> => {
  const option = node.modifiers.find((m) => m.kind === "enum" && m.value === value);
  assert.ok(option && option.kind === "enum");
  return option as Extract<Modifier, { kind: "enum" }>;
};

test("field extraction and insertion stay exact above 2**31", () => {
  assert.equal(fieldValue(0x0148, { from: 3, width: 1 }), 1);
  assert.equal(fieldValue(0x0148, { from: 4, width: 1 }), 0);
  assert.equal(fieldValue(0x0148, { from: 0, width: 16 }), 0x0148);
  assert.equal(withFieldValue(0x0148, { from: 3, width: 1 }, 0), 0x0140);
  assert.equal(withFieldValue(0x0148, { from: 4, width: 1 }, 1), 0x0158);
  assert.equal(withFieldValue(0xffffffff, { from: 0, width: 8 }, 0xab), 0xffffffab);
  assert.equal(withFieldValue(0x80000000, { from: 16, width: 8 }, 0x12), 0x80120000);
});

test("a hex define with an integer suffix reads and rewrites without losing its form", () => {
  const node = one("// <o.4>High-speed\n#define USBD0_HS  0x0148U");
  const read = readControl(node);
  assert.equal(read.codeValue, 0x0148);
  assert.equal(read.itemValue, 0);
  assert.equal(read.display, "0");
  assert.equal(read.readOnly, undefined);
  const plan = planWrite(node, node.target.valueRaw as string, 1);
  assert.equal(plan.raw, "0x0158U");
});

test("enum options match a hex define, and the label is shown", () => {
  const node = one("// <o>Mode <0=>Disabled <1=>Enabled\n#define MODE 0x01");
  const read = readControl(node);
  assert.equal(read.display, "Enabled");
  const plan = planEnumWrite(node, optionOf(node, "0"));
  assert.equal(plan.raw, "0x00");
});

test("identifier enums write the identifier verbatim", () => {
  const node = one("// <o TIMESTAMP_SRC>Time Stamp Source <dwt=>DWT <systick=>SysTick\n#define TIMESTAMP_SRC  systick");
  const read = readControl(node);
  assert.equal(read.display, "SysTick");
  const plan = planEnumWrite(node, optionOf(node, "dwt"));
  assert.equal(plan.raw, "dwt");
});

test("bit range controls edit only their own bits", () => {
  const node = one("// <o.0..15>Language ID <0x0000-0xFCFF>\n#define USBD0_STR_DESC_LANGID  0x0409");
  const read = readControl(node);
  assert.equal(read.itemValue, 0x0409);
  assert.equal(read.violation, undefined);
  assert.equal(readControl(one("// <o.0..15>Language ID <0x0000-0xFCFF>\n#define LID 0xFD00")).violation, "64768 is outside the range 0x0000..0xFCFF");
  const plan = planWrite(node, node.target.valueRaw as string, 0x0809);
  assert.equal(plan.raw, "0x0809");
});

test("a scale sits on top of an extracted bit field", () => {
  const nws = one("// <o1.2..4>NWS <1-8><#-1>\n    _WDWORD(0xFFE00000, 0x010024A9);");
  const nwsRead = readControl(nws);
  assert.equal(nwsRead.itemValue, 2);
  assert.equal(nwsRead.displayNumber, 3);
  assert.equal(nwsRead.violation, undefined);

  const ba = one("// <o1.20..31>BA <0x0-0xFFF00000:0x100000><#/0x100000>\n    _WDWORD(0xFFE00000, 0x010024A9);");
  const baRead = readControl(ba);
  assert.equal(ba.target.valueRaw, "0x010024A9", "the number in the tag picks the second value on the line");
  assert.equal(baRead.itemValue, 0x10);
  assert.equal(baRead.displayNumber, 0x01000000);
  assert.equal(baRead.violation, undefined);
  assert.equal(planWrite(ba, baRead.literal.raw, 0x05000000).raw, "0x050024A9");
});

test("scales convert display to code and report rounding loss", () => {
  const node = one("// <o>Stack size <64-4096:8><#/4>\n#define OS_STKSIZE 50");
  assert.equal(toDisplay(50, node.modifiers.find((m) => m.kind === "scale") as Extract<Modifier, { kind: "scale" }>), 200);
  assert.equal(readControl(node).display, "200");
  const exact = planWrite(node, node.target.valueRaw as string, 192);
  assert.equal(exact.raw, "48");
  assert.equal(exact.lossy, undefined);
  const lossy = planWrite(node, node.target.valueRaw as string, 199);
  assert.equal(lossy.raw, "49");
  assert.match(lossy.lossy ?? "", /stored as 49/);
});

test("range and step violations are reported without blocking the read", () => {
  const node = one("// <o>Threads <1-100:10>\n#define OS_TASKCNT 25");
  assert.match(readControl(node).violation ?? "", /step of 10/);
});

test("format modifiers override how the value is shown", () => {
  const node = one("// <o MY_HEX> A hexadecimal option <f.h>\n#define MY_HEX  52");
  assert.equal(readControl(node).display, "0x34");
});

test("binary literals read as numbers", () => {
  const node = one("// <q>Flag\n#define FLAG  0b1010");
  assert.equal(readControl(node).codeValue, 10);
});

test("string values keep their prefix", () => {
  const node = one('// <s.126>Manufacturer String\n#define USBD0_STR_DESC_MAN  L"Keil Software"');
  const read = readControl(node);
  assert.equal(read.display, "Keil Software");
  const plan = planWrite(node, node.target.valueRaw as string, "Carey");
  assert.equal(plan.raw, 'L"Carey"');
});

test("expression macros read but never get rewritten", () => {
  const node = one("// <o>Clock <1-1000000000>\n#define OS_CLOCK  (12000000u)");
  const read = readControl(node);
  assert.equal(read.codeValue, undefined);
  assert.match(read.readOnly ?? "", /recognised but never rewritten/);
});

test("symbol values are free text for <y> only, read-only for numeric options", () => {
  const y = one("// <y>Port\n#define STDOUT_PORT  RETARGET_STDIO_UART");
  assert.equal(readControl(y).readOnly, undefined);
  assert.equal(planWrite(y, y.target.valueRaw as string, "RETARGET_STDIO_SPI").raw, "RETARGET_STDIO_SPI");
  const numeric = one("// <o>Clock source\n#define CLK_SRC  EXT_CRYSTAL");
  assert.match(readControl(numeric).readOnly ?? "", /cannot edit a symbol value/);
});

test("fromDisplay inverts toDisplay for every operator", () => {
  const scale = (op: "+" | "-" | "*" | "/", operand: number): Extract<Modifier, { kind: "scale" }> => ({ kind: "scale", op, operand, raw: `<#${op}${operand}>` });
  assert.equal(fromDisplay(200, scale("/", 4)).code, 50);
  assert.equal(fromDisplay(50, scale("*", 4)).code, 200);
  assert.equal(fromDisplay(7, scale("+", 1)).code, 8);
  assert.equal(fromDisplay(7, scale("-", 1)).code, 6);
  assert.equal(toDisplay(50, scale("/", 4)), 200);
  assert.equal(toDisplay(200, scale("*", 4)), 50);
});
