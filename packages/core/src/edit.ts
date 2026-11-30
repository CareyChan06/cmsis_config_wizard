import { planEnumWrite, planWrite, readControl } from "./accessor.ts";
import type { ControlNode, GroupNode, Modifier, ParsedSource, Target } from "./types.ts";

/** Replace characters `start..end` of `line` (all 0-based) with `text`. */
export interface FileEdit {
  line: number;
  start: number;
  end: number;
  /** Text that must currently sit at that span; the write is refused if it moved. */
  original: string;
  text: string;
  name: string;
  title: string;
  note: string | undefined;
}

export interface EditFailure {
  error: string;
}

function spanOf(target: Target | undefined): { line: number; start: number; end: number; original: string } | undefined {
  if (!target) return undefined;
  if (target.line === undefined || target.endLine === undefined || target.line !== target.endLine) return undefined;
  if (target.valueStart === undefined || target.valueEnd === undefined || target.valueRaw === undefined) return undefined;
  return { line: target.line, start: target.valueStart, end: target.valueEnd, original: target.valueRaw };
}

function failure(node: ControlNode | GroupNode, reason: string): EditFailure {
  return { error: node.target?.readOnlyReason ?? reason };
}

function edit(node: ControlNode | GroupNode, span: { line: number; start: number; end: number; original: string }, text: string, note: string | undefined): FileEdit {
  return { ...span, text, name: node.target?.name ?? "", title: node.title, note };
}

/** Rewrite a control's value in place, keeping the literal's own syntax. */
export function editValue(node: ControlNode | GroupNode, newValue: number | string): FileEdit | EditFailure {
  const span = spanOf(node.target);
  if (!span) return failure(node, "the target has no single-line value span");
  const readout = readControl(node);
  if (readout.readOnly !== undefined) return { error: readout.readOnly };
  const plan = planWrite(node, span.original, newValue);
  return edit(node, span, plan.raw, plan.lossy);
}

/** Select an option-list entry: identifiers go in verbatim, numbers keep the current syntax. */
export function editOption(node: ControlNode | GroupNode, option: Extract<Modifier, { kind: "enum" }>): FileEdit | EditFailure {
  const span = spanOf(node.target);
  if (!span) return failure(node, "the target has no single-line value span");
  const plan = planEnumWrite(node, option);
  return edit(node, span, plan.raw, plan.lossy);
}

function overlaps(a: FileEdit, b: FileEdit): boolean {
  return a.line === b.line && a.start < b.end && b.start < a.end;
}

/** Why an edit may not be written, or undefined when it is safe. */
export function checkEdit(parsed: ParsedSource, edit: FileEdit): string | undefined {
  const line = parsed.lines[edit.line];
  if (line === undefined) return `line ${edit.line + 1} does not exist`;
  if (edit.start < 0 || edit.end > line.length || edit.start > edit.end) return `span ${edit.start}..${edit.end} is outside line ${edit.line + 1}`;
  if (line.slice(edit.start, edit.end) !== edit.original) return `line ${edit.line + 1} no longer holds "${edit.original}" where the edit expects it`;
  return undefined;
}

/** Apply edits and return the new text, keeping every line ending and the BOM. */
export function applyEdits(parsed: ParsedSource, edits: FileEdit[]): string {
  const sorted = [...edits].sort((a, b) => a.line - b.line || a.start - b.start);

  for (const edit of sorted) {
    const problem = checkEdit(parsed, edit);
    if (problem) throw new Error(problem);
  }
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1] as FileEdit;
    const cur = sorted[i] as FileEdit;
    if (overlaps(prev, cur)) throw new Error(`two edits cover the same value at line ${prev.line + 1}`);
  }

  const lines = parsed.lines.slice();
  for (let i = sorted.length - 1; i >= 0; i--) {
    const e = sorted[i] as FileEdit;
    lines[e.line] = (lines[e.line] as string).slice(0, e.start) + e.text + (lines[e.line] as string).slice(e.end);
  }

  let text = "";
  for (let i = 0; i < lines.length; i++) text += (lines[i] as string) + (parsed.eols[i] ?? "");
  return (parsed.bom ? String.fromCodePoint(0xfeff) : "") + text;
}

export interface EditPreviewLine {
  line: number;
  before: string;
  after: string;
  name: string;
  title: string;
  note: string | undefined;
}

/** Before/after rendering of each touched line, for the confirmation step. */
export function previewEdits(parsed: ParsedSource, edits: FileEdit[]): EditPreviewLine[] {
  const byLine = new Map<number, FileEdit[]>();
  for (const edit of edits) {
    const list = byLine.get(edit.line) ?? [];
    list.push(edit);
    byLine.set(edit.line, list);
  }
  const out: EditPreviewLine[] = [];
  for (const line of [...byLine.keys()].sort((a, b) => a - b)) {
    const list = byLine.get(line) as FileEdit[];
    const before = parsed.lines[line] ?? "";
    let after = before;
    for (const edit of [...list].sort((a, b) => b.start - a.start)) {
      after = after.slice(0, edit.start) + edit.text + after.slice(edit.end);
    }
    for (const edit of list) out.push({ line, before, after, name: edit.name, title: edit.title, note: edit.note });
  }
  return out;
}
