import type { Target, TargetKind } from "./types.ts";
import { isAnnotationLine } from "./annotation.ts";

const DIRECTIVE_RE = /^#\s*(if|ifdef|ifndef|else|elif|endif|include|undef|pragma|error|warning|line|import|embed)\b/;
const DEFINE_RE = /^#\s*define\s+([A-Za-z_][A-Za-z0-9_%]*)([ \t]*)([^\r\n]*)$/;
const ASSIGN_RE = /^([A-Za-z_][A-Za-z0-9_.\[\]]*(?:\s*\[[^\]]*\])*)\s*=\s*(.+?)\s*;?\s*$/;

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

function isSkippable(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (isAnnotationLine(line)) return true;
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
  for (let i = from; i < to; i++) {
    const line = lines[i] ?? "";
    if (isSkippable(line)) continue;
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
    const assign = ASSIGN_RE.exec(trimmed.replace(/;\s*$/, ";"));
    if (assign) {
      found.push({
        kind: "assignment",
        name: (assign[1] as string).trim(),
        line: i,
        endLine: i,
        valueStart: line.indexOf((assign[2] as string).trim()),
        valueEnd: line.indexOf((assign[2] as string).trim()) + (assign[2] as string).trim().length,
        valueRaw: (assign[2] as string).trim(),
        multiline: false,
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
    if (isSkippable(line) && !/^\s*#\s*(if|ifdef|ifndef)/.test(line.trim())) continue;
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
    symbol.kind === "assignment"
      ? "assignment statement target: value writing is not supported yet"
      : symbol.kind === "bare-define"
        ? "#define without a value"
        : symbol.multiline
          ? "multi-line value"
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
