import assert from "node:assert/strict";
import test from "node:test";

import { scanSymbols, toTarget } from "../src/binding.ts";
import { splitLines } from "../src/model.ts";

const scan = (src: string) => {
  const { lines } = splitLines(src);
  return { lines, symbols: scanSymbols(lines, 0, lines.length) };
};

test("define with irregular spacing and column-aligned value", () => {
  const { symbols } = scan("#define   RTE_USB_USB0                  1\n");
  const s = symbols[0];
  assert.equal(s?.name, "RTE_USB_USB0");
  assert.equal(s?.valueRaw, "1");
});

test("value span excludes the trailing comment", () => {
  const { lines, symbols } = scan("#define OS_TICK 1000  // 1ms\n");
  const s = symbols[0];
  assert.equal(s?.valueRaw, "1000");
  const line = lines[0] as string;
  assert.equal(line.slice(s?.valueStart, s?.valueEnd), "1000");
});

test("comment markers inside string literals do not truncate the value", () => {
  const { symbols } = scan('#define URL "http://host/path" // trailing\n');
  assert.equal(symbols[0]?.valueRaw, '"http://host/path"');
});

test("wide values and hex keep their literal text", () => {
  const { symbols } = scan("#define A 0xC251\n#define B 0x0148U\n#define C 12000000\n");
  assert.deepEqual(
    symbols.map((s) => s.valueRaw),
    ["0xC251", "0x0148U", "12000000"],
  );
});

test("guarded defines bind the inner define", () => {
  const { lines, symbols } = scan("#ifndef OS_TASKCNT\n #define OS_TASKCNT     6\n#endif\n");
  const target = toTarget(symbols[0], lines);
  assert.equal(target.name, "OS_TASKCNT");
  assert.equal(target.line, 1);
  assert.equal(target.guarded, true);
  assert.equal(target.guardStart, 0);
  assert.equal(target.blockEnd, 2);
});

test("bare define without a value is flagged", () => {
  const { lines, symbols } = scan("#define FEATURE_ON\n");
  const target = toTarget(symbols[0], lines);
  assert.equal(target.kind, "bare-define");
  assert.equal(target.readOnlyReason, "#define without a value");
});

test("multi-line array values are collected and marked read-only for now", () => {
  const { lines, symbols } = scan("#define KEY {0x00, 0x01, \\\n 0x02}\n");
  const target = toTarget(symbols[0], lines);
  assert.equal(target.kind, "define");
  assert.match(target.valueRaw ?? "", /0x02/);
  assert.equal(target.readOnlyReason, "multi-line value");
});

test("assignment statements bind but stay read-only", () => {
  const { lines, symbols } = scan("ledConf.redPortMode = OutOpenDrain_GPIO;\n");
  const target = toTarget(symbols[0], lines);
  assert.equal(target.kind, "assignment");
  assert.equal(target.name, "ledConf.redPortMode");
  assert.equal(target.valueRaw, "OutOpenDrain_GPIO");
  assert.match(target.readOnlyReason ?? "", /not supported yet/);
});

test("preprocessor guards and braces are not code symbols", () => {
  const { symbols } = scan("#if defined(X)\n#endif\n}\n#define REAL 3\n");
  assert.deepEqual(
    symbols.map((s) => s.name),
    ["REAL"],
  );
});

test("unbound control reports a reason", () => {
  const { lines } = scan("// nothing here\n");
  assert.equal(toTarget(undefined, lines).readOnlyReason, "no code symbol follows the annotation");
});
