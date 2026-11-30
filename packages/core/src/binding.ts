import type { Target, TargetKind } from "./types.ts";
import { commentTexts } from "./annotation.ts";
import { parseLiteral } from "./values.ts";

const DIRECTIVE_RE = /^#\s*(if|ifdef|ifndef|else|elif|endif|include|undef|pragma|error|warning|line|import|embed)\b/;
const DEFINE_RE = /^#\s*define\s+([A-Za-z_][A-Za-z0-9_%]*)([ \t]*)([^\r\n]*)$/;
const IDENT = "[A-Za-z_][A-Za-z0-9_]*";
/** `cfg.mode`, `port[3]`, `t->bits` — whatever may sit on the left of a plain `=`. */
const LVALUE_RE = new RegExp(`^(${IDENT}(?:\\s*(?:\\.|->)\\s*${IDENT}|\\s*\\[[^\\]]*\\])*)\\s*=\\s*(.+)$`);
/** `static const uint32_t timeout = 500;` — the type words are dropped, the name is what the annotation binds to. */
const DECL_RE = new RegExp(`^(${IDENT}(?:\\s+${IDENT})*)(?:\\s+|\\s*\\*+\\s*)(${IDENT})\\s*(?:\\[[^\\]]*\\]\\s*)?=\\s*(.+)$`);
/** A whole statement that is one literal, which is how a command table element reads: `0xA0,`. */
const BARE_RE = /^("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;]+)(\s*[,;])?$/;
/** Standalone integers in a statement: `if (t >= 20)` gives `20`, `_WDWORD(a, b)` gives both. */
const NUMBER_RE = /(?:^|[^\w.])((?:0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+)[uUlL]{0,3})(?![\w.])/g;

export interface CodeSymbol {
  kind: TargetKind;
  name: string;
  line: number;
  endLine: number;
  valueStart: number | undefined;
  valueEnd: number | undefined;
  valueRaw: string | undefined;
  multiline: boolean;
}

const COMMENT_START_RE = /^\s*(?:\/\/|\/\*|\*)/;

function isSkippable(line: string, isComment: boolean): boolean {
  const t = line.trim();
  if (!t) return true;
  if (isComment || COMMENT_START_RE.test(line)) return true;
  if (DIRECTIVE_RE.test(t)) return true;
  if (/^[{}];?$/.test(t)) return true;
  return false;
}

function stripTrailingComment(text: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inSingle) {
      if (ch === "\\") i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === "/" && text[i + 1] === "/") return text.slice(0, i);
    else if (ch === "/" && text[i + 1] === "*") return text.slice(0, i);
  }
  return text;
}

/** Blank out quoted text so its characters cannot be read as a number, keeping every column in place. */
function blankQuoted(text: string): string {
  let out = "";
  let quote: string | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!quote) {
      if (ch === '"' || ch === "'") quote = ch;
      out += quote ? " " : ch;
      continue;
    }
    out += " ";
    if (ch === "\\") {
      out += " ";
      i++;
    } else if (ch === quote) {
      quote = undefined;
    }
  }
  return out;
}

/** A value text that is exactly one quoted string, with a trailing `\` continuation ignored. */
function soleString(text: string): { start: number; end: number; raw: string } | undefined {
  const body = text.trimEnd().replace(/\\\s*$/, "").trim();
  if (!/^"(?:\\.|[^"\\])*"$/.test(body)) return undefined;
  const start = text.indexOf(body);
  return { start, end: start + body.length, raw: body };
}

/**
 * A define continued over several lines, where every line holds one quoted string, is a row of
 * independent string parts: `<s0.8> <s1.16> <s2.4>` in the MDK USB config files each edit their
 * own line, so they become one target per line instead of one unreadable multi-line value.
 */
function stringParts(segments: { line: number; offset: number; text: string }[]): { line: number; start: number; end: number; raw: string }[] | undefined {
  const parts: { line: number; start: number; end: number; raw: string }[] = [];
  for (const segment of segments) {
    const found = soleString(segment.text);
    if (!found) return undefined;
    parts.push({ line: segment.line, start: segment.offset + found.start, end: segment.offset + found.end, raw: found.raw });
  }
  return parts.length > 1 ? parts : undefined;
}

function integersIn(code: string): { start: number; end: number; raw: string }[] {
  const found: { start: number; end: number; raw: string }[] = [];
  for (const hit of blankQuoted(code).matchAll(NUMBER_RE)) {
    const raw = hit[1];
    if (!raw) continue;
    const start = hit.index + hit[0].length - raw.length;
    if (parseLiteral(raw).kind !== "integer") continue;
    found.push({ start, end: start + raw.length, raw: code.slice(start, start + raw.length) });
  }
  return found;
}

export interface ScanResult {
  symbols: CodeSymbol[];
  /** The first code line after the last symbol that carries no value the wizard can rewrite. */
  stop: { line: number; text: string } | undefined;
}

export interface Binding {
  symbol: CodeSymbol | undefined;
  stop: { line: number; text: string } | undefined;
}

/**
 * The spec binds an annotation to the next code symbol, so the walk ends at the first
 * code line that holds no rewritable value rather than hunting for one further down.
 */
export function scan(lines: string[], from: number, to: number, bounded = true): ScanResult {
  const found: CodeSymbol[] = [];
  const comments = commentTexts(lines, from, to);
  for (let i = from; i < to; i++) {
    const line = lines[i] ?? "";
    if (isSkippable(line, comments[i - from] !== undefined)) continue;
    const trimmed = line.trim();
    const define = DEFINE_RE.exec(trimmed);
    if (define) {
      const name = define[1] as string;
      const gap = define[2] ?? "";
      const tail = define[3] ?? "";
      const nameCol = line.indexOf(name, line.indexOf("define") + 6);
      const cleaned = stripTrailingComment(tail).trimEnd();
      const hasValue = cleaned.trim().length > 0;
      let valueStart: number | undefined;
      let valueEnd: number | undefined;
      let valueRaw: string | undefined;
      let multiline = false;
      const startLine = i;
      let endLine = i;
      let segments: { line: number; offset: number; text: string }[] | undefined;
      if (hasValue) {
        valueStart = nameCol + name.length + gap.length;
        valueEnd = valueStart + cleaned.length;
        valueRaw = cleaned.trim();
        if (needsContinuation(cleaned.trim())) {
          multiline = true;
          segments = [{ line: i, offset: valueStart, text: cleaned }];
          let acc = cleaned;
          let j = i + 1;
          while (j < to) {
            const raw = stripTrailingComment(lines[j] ?? "");
            const next = raw.trim();
            acc += " " + next;
            segments.push({ line: j, offset: 0, text: raw });
            endLine = j;
            j++;
            if (!next.endsWith("\\") && closesBrace(acc)) break;
          }
          valueRaw = acc.trim();
          valueEnd = (lines[endLine] ?? "").length;
        }
      }
      const parts = segments ? stringParts(segments) : undefined;
      if (parts) {
        for (const part of parts) {
          found.push({ kind: "define", name, line: part.line, endLine: part.line, valueStart: part.start, valueEnd: part.end, valueRaw: part.raw, multiline: false });
        }
      } else {
        found.push({
          kind: hasValue ? "define" : "bare-define",
          name,
          line: startLine,
          endLine,
          valueStart,
          valueEnd,
          valueRaw,
          multiline,
        });
      }
      i = endLine;
      continue;
    }
    // A statement's value span comes from the match position, never from searching for
    // the value text: `mode = mode;` would otherwise land on the left-hand side.
    const code = stripTrailingComment(line);
    const lead = code.length - code.trimStart().length;
    const statement = code.trim().replace(/;\s*$/, "").trimEnd();
    const decl = DECL_RE.exec(statement);
    const plain = decl ? undefined : LVALUE_RE.exec(statement);
    const name = (decl ? decl[2] : plain?.[1])?.trim();
    const value = (decl ? decl[3] : plain?.[2])?.trim();
    if (name && value) {
      const openingBrace = value.startsWith("{") && !closesBrace(value);
      let endLine = i;
      let valueRaw = value;
      if (openingBrace) {
        let acc = value;
        for (let j = i + 1; j < to; j++) {
          acc += " " + stripTrailingComment(lines[j] ?? "").trim();
          endLine = j;
          if (closesBrace(acc)) break;
        }
        valueRaw = acc.trim();
      }
      found.push({
        kind: "assignment",
        name,
        line: i,
        endLine,
        valueStart: openingBrace ? undefined : lead + statement.length - value.length,
        valueEnd: openingBrace ? undefined : lead + statement.length,
        valueRaw,
        multiline: openingBrace,
      });
      continue;
    }
    const bare = BARE_RE.exec(statement);
    if (bare) {
      const token = bare[1] as string;
      if (parseLiteral(token).kind !== "expression") {
        found.push({
          kind: "literal",
          name: "",
          line: i,
          endLine: i,
          valueStart: lead,
          valueEnd: lead + token.length,
          valueRaw: token,
          multiline: false,
        });
        continue;
      }
    }
    // The line is not itself a value, but each number on it is one uVision can reach, which is
    // how `<o1.20..31>` lands on the second argument of `_WDWORD(0xFFE00000, 0x010024A9)`.
    for (const number of integersIn(code)) {
      found.push({
        kind: "literal",
        name: "",
        line: i,
        endLine: i,
        valueStart: number.start,
        valueEnd: number.end,
        valueRaw: number.raw,
        multiline: false,
      });
    }
    if (!bounded) continue;
    // This line is the boundary either way: its numbers become the targets, and a line without one
    // leaves the annotation with nothing to modify.
    return { symbols: found, stop: { line: i, text: line.trim() || statement } };
  }
  return { symbols: found, stop: undefined };
}

/** The symbols in [from,to) with the boundary disabled, for named lookups and whole-file scans. */
export function scanSymbols(lines: string[], from: number, to: number): CodeSymbol[] {
  return scan(lines, from, to, false).symbols;
}

function needsContinuation(value: string): boolean {
  return value.endsWith("\\") || (value.startsWith("{") && !closesBrace(value));
}

function closesBrace(value: string): boolean {
  let depth = 0;
  for (const ch of value) {
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  return depth <= 0;
}

function guardInfo(lines: string[], defineLine: number): { guarded: boolean; guardStart: number | undefined; blockEnd: number | undefined } {
  let guardStart: number | undefined;
  for (let i = defineLine - 1; i >= 0; i--) {
    const line = lines[i] ?? "";
    if (isSkippable(line, false) && !/^\s*#\s*(if|ifdef|ifndef)/.test(line.trim())) continue;
    if (/^\s*#\s*(if|ifdef|ifndef)/.test(line.trim())) guardStart = i;
    break;
  }
  let blockEnd: number | undefined;
  if (guardStart !== undefined) {
    let depth = 1;
    for (let i = defineLine + 1; i < lines.length; i++) {
      const t = (lines[i] ?? "").trim();
      if (/^\s*#\s*(if|ifdef|ifndef)/.test(t)) depth++;
      else if (/^\s*#\s*endif/.test(t)) {
        depth--;
        if (depth === 0) {
          blockEnd = i;
          break;
        }
      }
    }
  }
  return { guarded: guardStart !== undefined, guardStart, blockEnd };
}

/** Why the walk stopped: a code line with no value the wizard could rewrite. */
function stopReason(stop: { line: number; text: string } | undefined): string {
  if (!stop) return "no code symbol follows the annotation";
  const text = stop.text.length > 60 ? `${stop.text.slice(0, 57)}...` : stop.text;
  return `line ${stop.line + 1} \`${text}\` has no #define, assignment or number to rewrite`;
}

export function toTarget(symbol: CodeSymbol | undefined, lines: string[], stop?: { line: number; text: string }): Target {
  if (!symbol) {
    return {
      kind: "unbound",
      name: "",
      line: undefined,
      endLine: undefined,
      valueStart: undefined,
      valueEnd: undefined,
      valueRaw: undefined,
      guarded: false,
      guardStart: undefined,
      blockEnd: undefined,
      readOnlyReason: stopReason(stop),
    };
  }
  const guard = guardInfo(lines, symbol.line);
  const readOnlyReason =
    symbol.kind === "bare-define"
      ? "#define without a value"
      : symbol.multiline
        ? `the value spans lines ${symbol.line + 1}..${symbol.endLine + 1}; only a single-line literal can be rewritten`
        : undefined;
  return {
    kind: symbol.kind,
    name: symbol.name,
    line: symbol.line,
    endLine: symbol.endLine,
    valueStart: symbol.valueStart,
    valueEnd: symbol.valueEnd,
    valueRaw: symbol.valueRaw,
    guarded: guard.guarded,
    guardStart: guard.guardStart,
    blockEnd: guard.blockEnd,
    readOnlyReason,
  };
}

export function bindByOffset(lines: string[], from: number, to: number, skip: number, identifier: string | undefined): Binding {
  // A named lookup cannot pick up the wrong symbol, so it is free to search past the boundary.
  if (identifier) return { symbol: scanSymbols(lines, from, to).find((s) => s.name === identifier), stop: undefined };
  const result = scan(lines, from, to);
  return { symbol: result.symbols[skip], stop: result.symbols.length > skip ? undefined : result.stop };
}
