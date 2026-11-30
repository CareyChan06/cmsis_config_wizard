export interface IntegerSyntax {
  base: 10 | 16 | 2;
  prefix: string;
  digits: string;
  suffix: string;
  negative: boolean;
}

export type Literal =
  | { kind: "integer"; value: number; syntax: IntegerSyntax; raw: string }
  | { kind: "string"; value: string; prefix: string; raw: string }
  | { kind: "char"; value: string; raw: string }
  | { kind: "array"; elements: string[]; raw: string }
  | { kind: "symbol"; name: string; raw: string }
  | { kind: "expression"; raw: string; reason: string };

const SUFFIX_RE = /[uUlL]{0,3}$/;

export function parseNumber(raw: string): { value: number; syntax: IntegerSyntax } | undefined {
  const text = raw.trim();
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1).trim() : text;
  const suffixMatch = SUFFIX_RE.exec(unsigned);
  const suffix = suffixMatch ? suffixMatch[0] : "";
  const body = suffix ? unsigned.slice(0, unsigned.length - suffix.length) : unsigned;
  if (!body) return undefined;

  let base: 10 | 16 | 2;
  let prefix: string;
  let digits: string;
  if (/^0[xX]/.test(body)) {
    base = 16;
    prefix = body.slice(0, 2);
    digits = body.slice(2);
    if (!/^[0-9a-fA-F]+$/.test(digits)) return undefined;
  } else if (/^0[bB]/.test(body)) {
    base = 2;
    prefix = body.slice(0, 2);
    digits = body.slice(2);
    if (!/^[01]+$/.test(digits)) return undefined;
  } else {
    base = 10;
    prefix = "";
    digits = body;
    if (!/^[0-9]+$/.test(digits)) return undefined;
  }

  const value = Number.parseInt(digits, base);
  if (!Number.isFinite(value)) return undefined;
  return { value: negative ? -value : value, syntax: { base, prefix, digits, suffix, negative } };
}

export function formatInteger(value: number, syntax: IntegerSyntax): string {
  const negative = value < 0;
  const magnitude = Math.abs(Math.trunc(value));
  let digits: string;
  if (syntax.base === 16) {
    digits = magnitude.toString(16);
    if (/[A-F]/.test(syntax.digits)) digits = digits.toUpperCase();
    digits = padToWidth(digits, syntax.digits.length, syntax.base);
  } else if (syntax.base === 2) {
    digits = padToWidth(magnitude.toString(2), Math.max(syntax.digits.length, 1), 2);
  } else {
    digits = String(magnitude);
    if (!negative) digits = padToWidth(digits, syntax.digits.length, 10);
  }
  return `${negative ? "-" : ""}${syntax.prefix}${digits}${syntax.suffix}`;
}

function padToWidth(digits: string, width: number, base: number): string {
  if (digits.length >= width) return digits;
  const keepPadding = base === 10 ? digits.length > 1 && digits.startsWith("0") : true;
  return keepPadding ? "0".repeat(width - digits.length) + digits : digits;
}

export function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  let inString = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (inString) {
      current += ch;
      if (ch === "\\") {
        current += body[++i] ?? "";
      } else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "(") depth++;
    else if (ch === "}" || ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function parseLiteral(raw: string): Literal {
  const text = (raw ?? "").trim();
  if (!text) return { kind: "expression", raw: text, reason: "empty value" };

  const number = parseNumber(text);
  if (number) return { kind: "integer", value: number.value, syntax: number.syntax, raw: text };

  const stringMatch = /^((?:u8|U|u|L)?)("(?:[^"\\]|\\.)*")$/.exec(text);
  if (stringMatch) {
    const quoted = stringMatch[2] as string;
    let value: string;
    try {
      value = JSON.parse(quoted) as string;
    } catch {
      value = quoted.slice(1, -1);
    }
    return { kind: "string", prefix: stringMatch[1] ?? "", value, raw: text };
  }

  if (/^'(?:[^'\\]|\\.)'$/.test(text)) return { kind: "char", value: text, raw: text };

  if (text.startsWith("{") && text.endsWith("}")) {
    return { kind: "array", elements: splitTopLevel(text.slice(1, -1)), raw: text };
  }

  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(text)) return { kind: "symbol", name: text, raw: text };

  return { kind: "expression", raw: text, reason: `value expression "${text}" is recognised but never rewritten` };
}
