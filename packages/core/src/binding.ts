import type { Target, TargetKind } from "./types.ts";
import { commentTexts } from "./annotation.ts";

const DIRECTIVE_RE = /^#\s*(if|ifdef|ifndef|else|elif|endif|include|undef|pragma|error|warning|line|import|embed)\b/;
const DEFINE_RE = /^#\s*define\s+([A-Za-z_][A-Za-z0-9_%]*)([ \t]*)([^\r\n]*)$/;
const IDENT = "[A-Za-z_][A-Za-z0-9_]*";
/** `cfg.mode`, `port[3]`, `t->bits` — whatever may sit on the left of a plain `=`. */
const LVALUE_RE = new RegExp(`^(${IDENT}(?:\\s*(?:\\.|->)\\s*${IDENT}|\\s*\\[[^\\]]*\\])*)\\s*=\\s*(.+)$`);
/** `static const uint32_t timeout = 500;` — the type words are dropped, the name is what the annotation binds to. */
const DECL_RE = new RegExp(`^(${IDENT}(?:\\s+${IDENT})*)(?:\\s+|\\s*\\*+\\s*)(${IDENT})\\s*(?:\\[[^\\]]*\\]\\s*)?=\\s*(.+)$`);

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

export function scanSymbols(lines: string[], from: number, to: number): CodeSymbol[] {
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
      if (hasValue) {
        valueStart = nameCol + name.length + gap.length;
        valueEnd = valueStart + cleaned.length;
        valueRaw = cleaned.trim();
        if (needsContinuation(cleaned.trim())) {
          multiline = true;
          let acc = cleaned;
          let j = i + 1;
          while (j < to) {
            const next = stripTrailingComment((lines[j] ?? "").trim()).trim();
            acc += " " + next;
            endLine = j;
            j++;
            if (!next.endsWith("\\") && closesBrace(acc)) break;
          }
          valueRaw = acc.trim();
          valueEnd = (lines[endLine] ?? "").length;
        }
      }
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
  }
  return found;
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

export function toTarget(symbol: CodeSymbol | undefined, lines: string[]): Target {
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
      readOnlyReason: "no code symbol follows the annotation",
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

export function bindByOffset(lines: string[], from: number, to: number, skip: number, identifier: string | undefined): CodeSymbol | undefined {
  const symbols = scanSymbols(lines, from, to);
  if (identifier) {
    const hit = symbols.find((s) => s.name === identifier);
    if (hit) return hit;
    return undefined;
  }
  return symbols[skip];
}
