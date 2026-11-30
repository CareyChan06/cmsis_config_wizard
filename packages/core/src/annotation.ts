import type { ItemLetter, Modifier, NumberValue, Tag } from "./types.ts";

const ITEMS = new Set<ItemLetter>(["h", "e", "q", "o", "s", "a", "y", "n", "i", "d", "c"]);

const TAG_RE =
  /^(!?)([a-z])([0-9]*)(?:\.([0-9]+)|\.([0-9]+)\.\.([0-9]+))?(?:\s+([A-Za-z_][A-Za-z0-9_%]*))?$/;
const CLOSING_RE = /^\/([a-z])(?:[0-9]*(?:\.[0-9]+)?)?$/;
const SCALE_RE = /^#([*+\-/])((?:0[xX][0-9a-fA-F]+|[0-9]+)(?:\.[0-9]+)?)$/;
const FORMAT_RE = /^f\.([dhob])$/;
const TOKEN_RE = /<([^<>]*)>/g;

export interface Token {
  raw: string;
  inner: string;
  start: number;
  end: number;
}

export function tokenize(content: string): { tokens: Token[]; gaps: { text: string; start: number; end: number }[] } {
  const tokens: Token[] = [];
  const gaps: { text: string; start: number; end: number }[] = [];
  let cursor = 0;
  for (const m of content.matchAll(TOKEN_RE)) {
    const start = m.index ?? 0;
    gaps.push({ text: content.slice(cursor, start), start: cursor, end: start });
    tokens.push({ raw: m[0], inner: m[1] ?? "", start, end: start + m[0].length });
    cursor = start + m[0].length;
  }
  gaps.push({ text: content.slice(cursor), start: cursor, end: content.length });
  return { tokens, gaps };
}

export function parseTag(inner: string): Tag | undefined {
  const closing = CLOSING_RE.exec(inner);
  if (closing) {
    const letter = closing[1] as ItemLetter;
    if (!ITEMS.has(letter)) return undefined;
    return { raw: `<${inner}>`, letter, closing: true, inverted: false, skip: undefined, bit: undefined, bitFrom: undefined, bitTo: undefined, size: undefined, identifier: undefined };
  }
  const m = TAG_RE.exec(inner);
  if (!m) return undefined;
  const letter = m[2] as ItemLetter;
  if (!ITEMS.has(letter)) return undefined;
  const numeric = m[3] ? Number(m[3]) : undefined;
  const stringItem = letter === "s" || letter === "a";
  // The leading number counts values in the following code line from 0, for every item letter:
  // `<o2>` takes the third one, and `<s1.30>` the second, which is how the Keil Config.h example
  // reaches `pw` instead of the `ID` define above it.
  const skip = numeric;
  const single = m[4];
  const from = m[5];
  const to = m[6];
  const dotted = single !== undefined ? Number(single) : undefined;
  const bit = stringItem ? undefined : dotted;
  const size = stringItem ? dotted : undefined;
  return {
    raw: `<${inner}>`,
    letter,
    closing: false,
    inverted: m[1] === "!",
    skip,
    bit,
    bitFrom: from !== undefined ? Number(from) : undefined,
    bitTo: to !== undefined ? Number(to) : undefined,
    size,
    identifier: m[7],
  };
}

function numberValue(raw: string): NumberValue | undefined {
  const t = raw.trim();
  if (!/^-?(0[xX])?[0-9A-Fa-f]+$/.test(t)) return undefined;
  const negative = t.startsWith("-");
  const body = negative ? t.slice(1) : t;
  const value = body.toLowerCase().startsWith("0x") ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body, 10);
  if (Number.isNaN(value)) return undefined;
  return { raw: t, value: negative ? -value : value };
}

export function parseModifier(inner: string, raw: string): Modifier | undefined {
  const scale = SCALE_RE.exec(inner);
  if (scale) {
    const operand = numberValue(scale[2] as string);
    if (operand) return { kind: "scale", op: scale[1] as "+" | "-" | "*" | "/", operand: operand.value, raw };
  }

  const format = FORMAT_RE.exec(inner);
  if (format) return { kind: "format", base: format[1] as "d" | "h" | "o" | "b", raw };

  if (inner.endsWith("=") && inner.length > 1 && !inner.startsWith("#")) {
    return { kind: "enum", value: inner.slice(0, -1).trim(), text: "", raw };
  }

  const stepSplit = inner.split(":");
  if (stepSplit.length === 2) {
    const step = numberValue(stepSplit[1] as string);
    if (step) {
      const range = parseRangeBounds(stepSplit[0] as string);
      if (range) return { kind: "range", syntax: range.syntax, min: range.min, max: range.max, step, raw };
    }
    return undefined;
  }
  const range = parseRangeBounds(inner);
  if (range) return { kind: "range", syntax: range.syntax, min: range.min, max: range.max, step: undefined, raw };
  return undefined;
}

function parseRangeBounds(inner: string): { syntax: "legacy" | "new"; min: NumberValue; max: NumberValue } | undefined {
  const dotdot = inner.indexOf("..");
  if (dotdot > 0) {
    const min = numberValue(inner.slice(0, dotdot));
    const max = numberValue(inner.slice(dotdot + 2));
    if (min && max) return { syntax: "new", min, max };
    return undefined;
  }
  for (let i = 1; i < inner.length; i++) {
    if (inner[i] !== "-") continue;
    const min = numberValue(inner.slice(0, i));
    const max = numberValue(inner.slice(i + 1));
    if (min && max) return { syntax: "legacy", min, max };
  }
  return undefined;
}

export interface CommentState {
  inBlock: boolean;
}

/**
 * Comment text carried by a line. `whole` is false when code resumes after the comment closes,
 * which is the case the annotation grammar does not accept.
 */
export function readComment(line: string, state: CommentState): { text: string; whole: boolean } | undefined {
  // Only a line that opens with /* starts a block, so a /* inside code or a string literal never moves the state.
  const opening = /^\s*\/\*/.test(line);
  if (!state.inBlock && !opening) {
    return /^\s*\/\//.test(line) ? { text: line.replace(/^\s*\/\/+\s?/, ""), whole: true } : undefined;
  }
  // Look for the terminator in the raw line: a doc bullet is " * " with a space, so it never reads as */.
  const head = opening ? line.slice(line.indexOf("/*") + 2) : line;
  const close = head.indexOf("*/");
  state.inBlock = close < 0;
  const body = close < 0 ? head : head.slice(0, close);
  return { text: body.replace(/^[\t ]*\*?[\t ]?/, ""), whole: state.inBlock || head.slice(close + 2).trim().length === 0 };
}

/** The comment text of every wholly-comment line in [from,to); undefined where the line holds code. */
export function commentTexts(lines: string[], from: number, to: number): (string | undefined)[] {
  const state: CommentState = { inBlock: false };
  const texts: (string | undefined)[] = [];
  for (let i = from; i < to; i++) {
    const found = readComment(lines[i] ?? "", state);
    texts.push(found?.whole ? found.text : undefined);
  }
  return texts;
}
