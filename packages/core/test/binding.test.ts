import assert from "node:assert/strict";
import test from "node:test";

import { bindByOffset, scan as scanNear, scanSymbols, toTarget } from "../src/binding.ts";
import { splitLines } from "../src/model.ts";

const scan = (src: string) => {
  const { lines } = splitLines(src);
  return { lines, symbols: scanSymbols(lines, 0, lines.length) };
};

const near = (src: string) => {
  const { lines } = splitLines(src);
  const { symbols, stop } = scanNear(lines, 0, lines.length);
  return { lines, symbols, stop };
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

test("multi-line values say which lines they span", () => {
  const { lines, symbols } = scan("#define KEY {0x00, 0x01, \\\n 0x02}\n");
  const target = toTarget(symbols[0], lines);
  assert.equal(target.kind, "define");
  assert.match(target.valueRaw ?? "", /0x02/);
  assert.match(target.readOnlyReason ?? "", /spans lines 1\.\.2/);
});

test("an assignment binds the value text, not the left-hand side", () => {
  const { lines, symbols } = scan("    mode = mode; // keep it\n");
  const target = toTarget(symbols[0], lines);
  assert.equal(target.kind, "assignment");
  assert.equal(target.name, "mode");
  assert.equal((lines[0] as string).slice(target.valueStart, target.valueEnd), "mode", "the span must not land on the target");
});

test("a typed declaration binds the declared name and drops the type words", () => {
  const { symbols } = scan("static const uint32_t TIMEOUT_MS = 500; // ms\n");
  assert.equal(symbols[0]?.name, "TIMEOUT_MS");
  assert.equal(symbols[0]?.valueRaw, "500");
});

test("member and element assignments keep their whole path as the name", () => {
  const { symbols } = scan("ledConf.redPortMode = 3;\nbuf[2] = 0x10;\nport->dir = 1;\n");
  assert.deepEqual(
    symbols.map((s) => [s.name, s.valueRaw]),
    [
      ["ledConf.redPortMode", "3"],
      ["buf[2]", "0x10"],
      ["port->dir", "1"],
    ],
  );
});

test("control flow and calls are not mistaken for assignments", () => {
  const { symbols } = scan("for (i = 0; i < n; i++) {\nif (x == 2) return 0;\ninit(3);\n}\n");
  assert.deepEqual(symbols.map((s) => s.name), ["", "", "", ""], "none of these lines has a named target");
  assert.deepEqual(symbols.map((s) => s.valueRaw), ["0", "2", "0", "3"], "the numbers stay addressable as bare values");
});

test("a call line offers every one of its values as a target", () => {
  const { symbols } = near("_WDWORD(0xFFE00000, 0x010024A9);   // EBI_CSR0: Flash\n");
  assert.deepEqual(symbols.map((s) => [s.valueRaw, s.valueStart, s.valueEnd]), [
    ["0xFFE00000", 8, 18],
    ["0x010024A9", 20, 30],
  ]);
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

test("the first number in a statement is the value the annotation edits", () => {
  const { lines, symbols, stop } = near([
    "            // <o> RST low pulse time (ms)",
    "            if (_lcd_ctx.state_timer >= 20)",
    "            {",
    "                _lcd_ctx.state = LCD_STATE_RST_PULSE_HIGH;",
    "            }",
  ].join("\n"));
  assert.equal(symbols.length, 1, "the walk stops on the `if` line instead of reaching the assignment below it");
  const s = symbols[0];
  assert.equal(s?.kind, "literal");
  assert.equal(s?.valueRaw, "20");
  assert.equal((lines[1] as string).slice(s?.valueStart, s?.valueEnd), "20");
  assert.equal(stop?.line, 1);
});

test("the walk stops at the first code line that carries no number", () => {
  const { lines, symbols, stop } = near(["// <o> Timeout", "    _Lcd_SetMode(LCD_MODE_SLEEP);", "    delay_us(50);"].join("\n"));
  assert.deepEqual(symbols, []);
  assert.equal(stop?.line, 1);
  const target = toTarget(symbols[0], lines, stop);
  assert.equal(target.kind, "unbound");
  assert.match(target.readOnlyReason ?? "", /line 2 `_Lcd_SetMode\(LCD_MODE_SLEEP\);` has no #define, assignment or number/);
});

test("digits inside quoted text are not a value to edit", () => {
  const { symbols } = near(["// <o> Banner delay", '    puts("mode 3 ready");'].join("\n"));
  assert.deepEqual(symbols, []);
});

test("a bare literal statement is the code symbol the annotation binds to", () => {
  const { lines, symbols } = near("                0xA0,  // ADC select\n");
  const s = symbols[0];
  assert.equal(s?.kind, "literal");
  assert.equal(s?.valueRaw, "0xA0");
  assert.equal((lines[0] as string).slice(s?.valueStart, s?.valueEnd), "0xA0");
});

test("a named lookup still finds its symbol past a foreign statement", () => {
  const { lines } = splitLines(["if (setup) {", "    run();", "}", "#define MODIFY_THIS  3000", ""].join("\n"));
  const found = bindByOffset(lines, 0, lines.length, 0, "MODIFY_THIS");
  assert.equal(found.symbol?.name, "MODIFY_THIS");
  assert.equal(found.stop, undefined);
});
