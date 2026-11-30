import assert from "node:assert/strict";
import test from "node:test";

import { parseModifier, parseTag, readComment, type CommentState } from "../src/annotation.ts";
import type { Modifier } from "../src/types.ts";

const mod = (inner: string): Modifier | undefined => parseModifier(inner, `<${inner}>`);
const bound = (m: Modifier | undefined, key: "min" | "max" | "step"): number | undefined =>
  m && m.kind === "range" ? m[key]?.value : undefined;
const enumValue = (m: Modifier | undefined): string | undefined => (m && m.kind === "enum" ? m.value : undefined);
const scale = (m: Modifier | undefined): string | undefined => (m && m.kind === "scale" ? `${m.op}${m.operand}` : undefined);
const syntax = (m: Modifier | undefined): string | undefined => (m && m.kind === "range" ? m.syntax : undefined);

test("item tags", () => {
  assert.equal(parseTag("h")?.letter, "h");
  assert.equal(parseTag("/h")?.closing, true);
  assert.equal(parseTag("/e5")?.letter, "e");
  assert.equal(parseTag("/e5")?.closing, true);
  assert.equal(parseTag("o")?.skip, undefined);
  assert.equal(parseTag("o.4")?.bit, 4);
  assert.equal(parseTag("o.4..5")?.bitFrom, 4);
  assert.equal(parseTag("o.4..5")?.bitTo, 5);
  assert.equal(parseTag("e.4")?.bit, 4);
  assert.equal(parseTag("o1")?.skip, 1);
  assert.equal(parseTag("o2.4")?.skip, 2);
  assert.equal(parseTag("o2.4")?.bit, 4);
  assert.equal(parseTag("s.126")?.size, 126);
  assert.equal(parseTag("s.126")?.skip, undefined);
  assert.equal(parseTag("s0.8")?.size, 8);
  assert.equal(parseTag("s2.4")?.skip, 2);
  assert.equal(parseTag("s2.4")?.size, 4);
  assert.equal(parseTag("o1.20..31")?.skip, 1);
  assert.equal(parseTag("o1.20..31")?.bitFrom, 20);
  assert.equal(parseTag("o1.20..31")?.bitTo, 31);
  assert.equal(parseTag("a.16 PUBLIC_KEY")?.size, 16);
  assert.equal(parseTag("a.16 PUBLIC_KEY")?.identifier, "PUBLIC_KEY");
  assert.equal(parseTag("o MODIFY_THIS")?.identifier, "MODIFY_THIS");
  assert.equal(parseTag("!c")?.inverted, true);
  assert.equal(parseTag("c1")?.skip, 1);
  assert.equal(parseTag("b"), undefined);
  assert.equal(parseTag("f.h"), undefined);
  assert.equal(parseTag("0"), undefined);
});

test("range modifiers", () => {
  assert.deepEqual({ min: bound(mod("0-31"), "min"), max: bound(mod("0-31"), "max") }, { min: 0, max: 31 });
  assert.equal(bound(mod("0-100:10"), "step"), 10);
  assert.equal(bound(mod("0x40-0x1000:0x10"), "min"), 64);
  assert.equal(bound(mod("0x40-0x1000:0x10"), "max"), 4096);
  assert.equal(bound(mod("-32..31"), "min"), -32);
  assert.equal(syntax(mod("-32..31")), "new");
  assert.equal(bound(mod("-50..100:10"), "min"), -50);
  assert.equal(bound(mod("-0x40..0x1000:0x10"), "min"), -64);
  assert.equal(bound(mod("0x0-0xFFFFFFFF:8"), "max"), 4294967295);
});

test("enum, scale and format modifiers", () => {
  assert.equal(enumValue(mod("0=")), "0");
  assert.equal(enumValue(mod("115200=")), "115200");
  assert.equal(enumValue(mod("dwt=")), "dwt");
  assert.equal(enumValue(mod("0x0409=")), "0x0409");
  assert.equal(scale(mod("#/4")), "/4");
  assert.equal(scale(mod("#*8")), "*8");
  assert.equal(scale(mod("#+1")), "+1");
  assert.equal(scale(mod("#-1")), "-1");
  assert.equal(scale(mod("#/0x100000")), "/1048576");
  assert.equal(scale(mod("#*0x10")), "*16");
  assert.equal(mod("f.h")?.kind, "format");
  assert.equal(mod("b"), undefined);
});

test("block comments close on a terminator-only line", () => {
  const state: CommentState = { inBlock: false };
  const read = (line: string) => {
    const found = readComment(line, state);
    return { text: found?.text, whole: found?.whole, inBlock: state.inBlock };
  };
  assert.deepEqual(read("/**"), { text: "", whole: true, inBlock: true });
  assert.deepEqual(read(" * @brief Grayscale Configuration"), { text: "@brief Grayscale Configuration", whole: true, inBlock: true });
  assert.deepEqual(read(" */"), { text: "", whole: true, inBlock: false });
  assert.deepEqual(read("#define LCD_GRAYSCALE_DISABLE 0 /**< monochrome mode */"), { text: undefined, whole: undefined, inBlock: false });
  assert.deepEqual(read("// <o> Grayscale Mode"), { text: "<o> Grayscale Mode", whole: true, inBlock: false });
  assert.deepEqual(read("/* note */ int setup(void);"), { text: "note ", whole: false, inBlock: false });
});
