import assert from "node:assert/strict";
import test from "node:test";

import { formatInteger, parseLiteral, parseNumber, splitTopLevel } from "../src/values.ts";

test("hex, decimal and binary literals keep their syntax", () => {
  assert.deepEqual(parseNumber("0x0148U"), { value: 328, syntax: { base: 16, prefix: "0x", digits: "0148", suffix: "U", negative: false } });
  assert.deepEqual(parseNumber("0x148UL"), { value: 328, syntax: { base: 16, prefix: "0x", digits: "148", suffix: "UL", negative: false } });
  assert.deepEqual(parseNumber("328U"), { value: 328, syntax: { base: 10, prefix: "", digits: "328", suffix: "U", negative: false } });
  assert.deepEqual(parseNumber("0b1010"), { value: 10, syntax: { base: 2, prefix: "0b", digits: "1010", suffix: "", negative: false } });
  assert.equal(parseNumber("0xFFFFFFFF")?.value, 4294967295);
  assert.equal(parseNumber("-12")?.value, -12);
  assert.equal(parseNumber("1u<<8"), undefined);
});

test("reformatting keeps base, width, letter case and suffix", () => {
  const hex = parseNumber("0x0148U")?.syntax;
  assert.equal(hex && formatInteger(0x149, hex), "0x0149U");
  assert.equal(hex && formatInteger(0x1234, hex), "0x1234U");
  const upper = parseNumber("0XC251")?.syntax;
  assert.equal(upper && formatInteger(0xabcd, upper), "0XABCD");
  const dec = parseNumber("328U")?.syntax;
  assert.equal(dec && formatInteger(400, dec), "400U");
  const wide = parseNumber("0xFFFFFFFF")?.syntax;
  assert.equal(wide && formatInteger(0x80000000, wide), "0x80000000");
  const bin = parseNumber("0b1010")?.syntax;
  assert.equal(bin && formatInteger(0b1111, bin), "0b1111");
});

test("literal classification", () => {
  assert.equal(parseLiteral("1").kind, "integer");
  assert.equal(parseLiteral("0x0409").kind, "integer");
  assert.equal(parseLiteral('L"Keil Software"').kind, "string");
  assert.equal(parseLiteral('u8"abc"').kind, "string");
  assert.equal(parseLiteral("'a'").kind, "char");
  assert.equal(parseLiteral("{0x00, 0x01}").kind, "array");
  assert.equal(parseLiteral("RETARGET_STDIO_UART").kind, "symbol");
  assert.equal(parseLiteral("1u<<8").kind, "expression");
  assert.equal(parseLiteral("DEF_BASE|0x148").kind, "expression");
  assert.equal(parseLiteral("100  // trailing").kind, "expression");
});

test("string prefixes and escapes survive the round trip", () => {
  const literal = parseLiteral('L"Keil \\"Tools\\" Software"');
  assert.equal(literal.kind, "string");
  assert.equal(literal.kind === "string" ? literal.prefix : undefined, "L");
  assert.equal(literal.kind === "string" ? literal.value : undefined, 'Keil "Tools" Software');
});

test("array bodies split at the top level only", () => {
  assert.deepEqual(splitTopLevel("0x00, {0x01, 0x02}, \"a,b\""), ["0x00", "{0x01, 0x02}", '"a,b"']);
});
