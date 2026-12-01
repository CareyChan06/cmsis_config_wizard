export type ItemLetter = "h" | "e" | "q" | "o" | "s" | "a" | "y" | "n" | "i" | "d" | "c";

export type Severity = "error" | "warning" | "info";

export interface Diagnostic {
  severity: Severity;
  code: string;
  line: number;
  message: string;
}

export interface NumberValue {
  raw: string;
  value: number;
}

export type Modifier =
  | { kind: "range"; syntax: "legacy" | "new"; min: NumberValue; max: NumberValue; step: NumberValue | undefined; raw: string }
  | { kind: "enum"; value: string; text: string; raw: string }
  | { kind: "scale"; op: "+" | "-" | "*" | "/"; operand: number; raw: string }
  | { kind: "format"; base: "d" | "h" | "o" | "b"; raw: string }
  | { kind: "unknown"; raw: string };

export interface Tag {
  raw: string;
  letter: ItemLetter;
  closing: boolean;
  inverted: boolean;
  /** Leading digits of the tag: which value of the following code line, counted from 0 (`<o2>` is the third). */
  skip: number | undefined;
  bit: number | undefined;
  bitFrom: number | undefined;
  bitTo: number | undefined;
  /** Dotted number of `<s.126>` / `<a.4>`: a length limit, not a bit. */
  size: number | undefined;
  identifier: string | undefined;
}

export interface Annotation {
  tag: Tag;
  text: string;
  modifiers: Modifier[];
  line: number;
  codeLine: number | undefined;
}

export type TargetKind = "define" | "bare-define" | "assignment" | "literal" | "unbound";

export interface Target {
  kind: TargetKind;
  name: string;
  line: number | undefined;
  endLine: number | undefined;
  valueStart: number | undefined;
  valueEnd: number | undefined;
  valueRaw: string | undefined;
  guarded: boolean;
  guardStart: number | undefined;
  blockEnd: number | undefined;
  readOnlyReason: string | undefined;
}

export interface ControlNode {
  kind: "control";
  letter: ItemLetter;
  bit: number | undefined;
  bitFrom: number | undefined;
  bitTo: number | undefined;
  size: number | undefined;
  inverted: boolean;
  title: string;
  tooltips: string[];
  modifiers: Modifier[];
  defaultValue: string | undefined;
  line: number;
  /** Offset of the tag in the annotation text: several items can sit on one line. */
  column: number;
  target: Target;
}

export interface GroupNode {
  kind: "group";
  letter: "h" | "e" | "c";
  inverted: boolean;
  /** For `<c>`, how many lines after the annotation the commented range starts on. */
  skip: number | undefined;
  bit: number | undefined;
  bitFrom: number | undefined;
  bitTo: number | undefined;
  title: string;
  tooltips: string[];
  defaultValue: string | undefined;
  line: number;
  /** Offset of the tag in the annotation text: several items can sit on one line. */
  column: number;
  endLine: number | undefined;
  target: Target | undefined;
  children: Node[];
}

export interface TextNode {
  kind: "text";
  note: string;
  line: number;
}

export type Node = GroupNode | ControlNode | TextNode;

export interface Region {
  markerLine: number;
  start: number;
  end: number;
  endLine: number | undefined;
}

export interface ParsedSource {
  lines: string[];
  eols: string[];
  bom: boolean;
  /** What the caller's decoder handed over. `lossy` means U+FFFD is in the text, so the bytes behind it are gone. */
  encoding: "utf-8" | "utf-8-bom" | "bad-decode";
  region: Region | undefined;
  nodes: Node[];
  annotations: Annotation[];
  diagnostics: Diagnostic[];
}
