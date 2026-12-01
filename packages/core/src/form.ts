import { enums, rangeModifier, rangeViolation, readControl, scaleModifier } from "./accessor.ts";
import type { ControlReadout } from "./accessor.ts";
import { editWrites, valueSpanKey } from "./edit.ts";
import type { FileEdit, WriteIntent } from "./edit.ts";
import { editToggle, readToggle } from "./toggle.ts";
import { pluralWord, say, UI } from "./i18n.ts";
import type { Locale } from "./i18n.ts";
import { parseNumber } from "./values.ts";
import type { ControlNode, Diagnostic, GroupNode, Node, ParsedSource } from "./types.ts";

/** Row identity: one annotation line can hold several items bound to the same symbol. */
export const controlId = (node: ControlNode): string => `${node.line}:${node.column}:${node.target.name}`;
export const groupId = (node: GroupNode): string => `${node.line}:${node.column}:${node.target?.name ?? node.letter}`;

export interface FormOption {
  text: string;
  value: string;
  selected: boolean;
}

export interface FormNumber {
  min: number | undefined;
  max: number | undefined;
  step: number | undefined;
  scale: string | undefined;
  /** The range as the annotation writes it, which is what an editing hint has to quote. */
  limit: string | undefined;
  stepRaw: string | undefined;
}

export interface FormItem {
  id: string;
  kind: "heading" | "enable" | "check" | "dropdown" | "number" | "text" | "note";
  depth: number;
  label: string;
  help: string[];
  /** Symbol the write-back would touch, and where it lives. */
  name: string;
  line: number | undefined;
  value: string;
  itemValue: number | undefined;
  /** What a number input should hold: scaled and field-extracted, never a formatted string. */
  displayNumber: number | undefined;
  /** The same number as the file would write it, which is what the number box holds. */
  numberText: string | undefined;
  number: FormNumber | undefined;
  maxLength: number | undefined;
  options: FormOption[] | undefined;
  checked: boolean | undefined;
  disabled: boolean;
  /** Ids of the enable blocks this row sits inside, outermost first. */
  parents: string[];
  readOnly: string | undefined;
  violation: string | undefined;
  /** Parser complaints anchored to this row, in the `parse:<code>:<message>` shape `explain` reads. */
  errors: string[];
  /** The same number read in the base the box does not show, so a hex box still has a decimal reading. */
  valueHint: string | undefined;
}

export interface FormModel {
  title: string;
  items: FormItem[];
  diagnostics: Diagnostic[];
  /** Reasons that belong to the whole file, not to a row: only an encoding that could not be read. */
  fileProblems: string[];
}


/**
 * What the number box holds: the value in the base the file writes it in, padded like the file when the
 * box stands for the whole literal. A bit field is the file's base without the word's padding, because
 * padding a field to `0x00000001` says nothing about the bit.
 */
function boxText(readout: ControlReadout): string | undefined {
  const value = readout.displayNumber;
  if (value === undefined) return undefined;
  const syntax = readout.literal.kind === "integer" ? readout.literal.syntax : undefined;
  let text = readout.display;
  if (readout.field && syntax) {
    const magnitude = Math.abs(value);
    const sign = value < 0 ? "-" : "";
    const upper = /[A-F]/.test(syntax.digits);
    if (syntax.base === 16) text = `${sign}0x${upper ? magnitude.toString(16).toUpperCase() : magnitude.toString(16)}`;
    else if (syntax.base === 2) text = `${sign}0b${magnitude.toString(2)}`;
    else text = String(value);
  }
  // The box goes back to the core's number parser, which has no C octal: `<f.o>` shows `017`, which the
  // parser reads as 17. Notation that does not read back to the same value stays plain decimal.
  const back = parseNumber(text);
  return back && back.value === value ? text : String(value);
}

/** The box's own number read the other way round, only when the box is not already plain decimal. */
function otherBaseReading(box: string | undefined): string | undefined {
  if (box === undefined || /^-?\d+$/.test(box)) return undefined;
  const parsed = parseNumber(box);
  return parsed ? String(parsed.value) : undefined;
}

function numberInfo(node: ControlNode): FormNumber | undefined {
  const range = rangeModifier(node);
  const scale = scaleModifier(node);
  if (!range && !scale) return undefined;
  return {
    min: range?.min.value,
    max: range?.max.value,
    step: range?.step?.value,
    scale: scale ? `${scale.op}${scale.operand}` : undefined,
    limit: range ? `${range.min.raw}…${range.max.raw}` : undefined,
    stepRaw: range?.step?.raw,
  };
}

function controlItem(node: ControlNode, depth: number, disabled: boolean, parents: string[]): FormItem {
  const readout = readControl(node);
  const options = enums(node).map((option) => ({ text: option.text.trim() || option.value, value: option.value, selected: readout.enumText === (option.text.trim() || option.value) }));
  const isText = node.letter === "y" || node.letter === "s" || node.letter === "a";
  const kind: FormItem["kind"] = options.length ? "dropdown" : isText ? "text" : node.letter === "q" ? "check" : "number";
  const checked = node.letter === "q" ? (readout.itemValue ?? 0) !== 0 : undefined;
  const box = kind === "number" ? boxText(readout) : undefined;
  return {
    id: controlId(node),
    kind,
    depth,
    label: node.title,
    help: node.tooltips,
    name: node.target.name,
    line: node.target.line,
    value: readout.display ?? "",
    itemValue: readout.itemValue,
    displayNumber: readout.displayNumber,
    numberText: box,
    number: kind === "number" ? numberInfo(node) : undefined,
    maxLength: node.size,
    options: options.length ? options : undefined,
    checked,
    disabled,
    parents,
    readOnly: readout.readOnly,
    violation: readout.violation,
    errors: [],
    valueHint: otherBaseReading(box),
  };
}

function groupItem(parsed: ParsedSource, node: GroupNode, depth: number, disabled: boolean, parents: string[]): FormItem {
  const readout = node.target ? readControl(node) : undefined;
  const toggle = node.letter === "c" ? readToggle(parsed, node) : undefined;
  const state = toggle !== undefined && "error" in toggle ? undefined : toggle;
  const blocked = toggle !== undefined && "error" in toggle ? toggle.error : undefined;
  const inverted = node.inverted;
  const itemValue = readout?.itemValue;
  const checked = state ? state.checked : readout ? (itemValue === undefined ? !inverted : inverted ? itemValue === 0 : itemValue !== 0) : undefined;
  return {
    id: groupId(node),
    kind: node.letter === "e" || node.letter === "c" ? "enable" : "heading",
    depth,
    label: node.title,
    help: node.tooltips,
    name: node.target?.name ?? "",
    line: node.target?.line,
    value: readout?.display ?? "",
    itemValue,
    displayNumber: readout?.displayNumber,
    numberText: undefined,
    number: undefined,
    maxLength: undefined,
    options: undefined,
    checked,
    disabled,
    parents,
    readOnly: blocked ?? readout?.readOnly,
    violation: state ? state.mixed : readout?.violation,
    errors: [],
    valueHint: undefined,
  };
}

/** Flatten the annotation tree into the rows a form control needs, with enable state inherited. */
export function buildForm(parsed: ParsedSource, title = ""): FormModel {
  const items: FormItem[] = [];
  const visit = (nodes: Node[], depth: number, disabled: boolean, parents: string[]): void => {
    for (const node of nodes) {
      if (node.kind === "text") {
        items.push({ id: `${node.line}:note`, kind: "note", depth, label: node.note, help: [], name: "", line: node.line, value: "", itemValue: undefined, displayNumber: undefined, numberText: undefined, number: undefined, maxLength: undefined, options: undefined, checked: undefined, disabled, parents, readOnly: undefined, violation: undefined, errors: [], valueHint: undefined });
        continue;
      }
      if (node.kind === "group") {
        const item = groupItem(parsed, node, depth, disabled, parents);
        items.push(item);
        const nested = item.kind === "enable" ? [...parents, item.id] : parents;
        visit(node.children, item.kind === "enable" ? depth + 1 : depth, disabled || item.checked === false, nested);
        continue;
      }
      items.push(controlItem(node, depth, disabled, parents));
    }
  };
  visit(parsed.nodes, 0, false, []);
  // A parser complaint has a line but no control of its own, so it hangs on the first row at or after
  // that line, which is the row a person is looking at when they wonder where the annotation went.
  // An encoding that could not be read is the exception: nothing under it is trustworthy, so naming a row
  // would blame one section for the whole file. It goes to the front of the panel instead.
  const fileProblems: string[] = [];
  for (const one of parsed.diagnostics) {
    if (one.code === "bad-decode") {
      fileProblems.push(`parse:${one.code}:${one.message}`);
      continue;
    }
    const host = items.find((i) => Number.parseInt(i.id, 10) >= one.line) ?? items[items.length - 1];
    host?.errors.push(`parse:${one.code}:${one.message}`);
  }
  return { title, items, diagnostics: parsed.diagnostics, fileProblems };
}

const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type Skin = "uvision" | "vscode" | "hybrid";

/** How a number box gets its second reading: only where the box is not the file's number, everywhere, or never. */
export type EchoMode = "auto" | "always" | "never";

/**
 * The part of a button's look that is the same in every skin: it answers the pointer. The colour it moves
 * to is each skin's own business, because one skin is light and the other two follow the editor theme.
 */
const INTERACTION_CSS = `
    button { cursor: pointer; transition: background .08s linear, filter .08s linear, transform .06s linear; }
    /* Pressed keeps the hover colour and darkens it, and moves down a pixel: colour says "clickable", the move says "you clicked". */
    button:active { filter: brightness(.85); transform: translateY(1px); }
  `;

const SKINS: Record<Skin, string> = {
  uvision: `
    body { font: 13px/1.45 "Segoe UI", sans-serif; background: #f0f0f0; color: #101010; margin: 0; }
    .wrap { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #c8c8c8; }
    .head { padding: 12px 16px; border-bottom: 1px solid #dcdcdc; }
    .head h1 { font-size: 18px; font-weight: 600; margin: 0; }
    .head .sub { color: #6b6b6b; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .head .hcount { color: #6b6b6b; font-size: 12px; margin-top: 4px; }
    .body { padding: 8px 14px 16px; }
    .row { display: flex; align-items: baseline; gap: 10px; padding: 3px 0; }
    .row, .help { padding-left: var(--pad, 7px); }
    .row .label { flex: 1 1 auto; min-width: 0; }
    .row .ctrl { flex: 0 1 auto; min-width: 210px; display: flex; gap: 6px; justify-content: flex-end; }
    .row.ctl { align-items: center; box-sizing: border-box; min-height: 30px; }
    .hint { white-space: nowrap; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .heading { font-weight: 600; font-size: 14px; margin-top: 12px; border-bottom: 1px solid #e3e3e3; }
    .help { color: #5a5a5a; font-size: 12px; margin: 1px 0 4px; }
    input[type=number], input[type=text], select { font: inherit; padding: 3px 6px; border: 1px solid #b9b9b9; background: #fff; }
    input[disabled], select[disabled] { background: #ededed; color: #7a7a7a; }
    .hint { color: #7a7a7a; }
    .ro { font-size: 11px; color: #7a7a7a; border: 1px solid #c8c8c8; padding: 1px 5px; }
    .roval { font-family: Consolas, monospace; font-size: 12px; color: #5a5a5a; overflow-wrap: anywhere; }
    /* A row the file or the parser disagrees with is ringed, and says which just below itself. */
    .row.badrow { box-shadow: inset 0 0 0 1px #b5342c; }
    .why { color: #b5342c; font-size: 12px; margin: 1px 0 3px; }
    /* What a box allows is worth reading while it is being typed in, and nowhere else. */
    .range { display: none; }
    .row:focus-within .range { display: inline; }
    .prob { color: #b5342c; }
    .row.flash { outline: 1px solid #b5342c; outline-offset: 3px; }
    .layout { display: flex; gap: 16px; align-items: flex-start; }
    .main { flex: 1 1 auto; min-width: 0; }
    .rail { position: sticky; top: 8px; flex: 0 0 150px; max-height: 90vh; overflow: auto; font-size: 12px; border-left: 1px solid #dcdcdc; padding-left: 8px; }
    .rail a { display: flex; align-items: baseline; gap: 6px; color: #5a5a5a; text-decoration: none; padding: 2px 0; line-height: 20px; }
    .rail a .pend { flex: 0 0 auto; min-width: 12px; text-align: right; color: #0a64b4; font-variant-numeric: tabular-nums; }
    .rail a .pend.bad { color: #b5342c; font-weight: 600; }
    .rail a .txt { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rail a.lvl1 .txt { padding-left: 4ch; }
    .rail a:hover { color: #101010; text-decoration: underline; }
    .rail a.active { color: #101010; font-weight: 600; }
    .heading { scroll-margin-top: 8px; }
    .note { color: #5a5a5a; font-style: italic; font-size: 11px; }
    .row.note::after { background: transparent; }
    .foot { display: flex; gap: 8px; align-items: center; justify-content: flex-end; padding: 10px 14px; border-top: 1px solid #dcdcdc; background: #f7f7f7; }
    .foot .status { flex: 1 1 auto; color: #5a5a5a; font-size: 12px; }
    button { font: inherit; padding: 4px 14px; }
    /* This skin keeps the platform button, so the hover is a shade of its own grey, not the editor blue. */
    button:hover { background: #e6e6e6; }
  `,
  vscode: `
    body { font: 13px/1.5 var(--vscode-font-family, system-ui); background: var(--vscode-editor-background, #1e1e1e); color: var(--vscode-editor-foreground, #d4d4d4); margin: 0; }
    .wrap { max-width: 820px; margin: 0 auto; padding: 0 20px 28px; }
    .head { position: sticky; top: 0; background: var(--vscode-editor-background, #1e1e1e); padding: 14px 0 10px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .head h1 { font-size: 18px; font-weight: 600; margin: 0; }
    .head .sub { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .head .hcount { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; margin-top: 4px; }
    .row { padding: 7px 0 9px var(--pad, 7px); position: relative; }
    /* Indent a description by margin, not padding, so the line it carries starts at its text. */
    .help { margin-left: var(--pad, 7px); }
    .row::after { content: ""; position: absolute; left: var(--pad, 7px); right: 0; bottom: 0; height: 1px; background: rgba(128,128,128,.16); }
    /* A row that has a description or a warning reads as one block with it, so the line goes under that. */
    .row.cont::after { background: transparent; }
    .row .label { font-weight: 500; }
    .row .ctrl { margin-top: 5px; min-height: 29px; display: flex; gap: 8px; align-items: center; }
    .hint { white-space: nowrap; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .heading { font-size: 15px; font-weight: 600; margin-top: 16px; }
    .help { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; margin-top: 3px; padding-bottom: 4px; border-bottom: 1px solid rgba(128,128,128,.16); }
    input[type=number], input[type=text], select { font: inherit; padding: 4px 8px; background: var(--vscode-input-background, #3c3c3c); color: inherit; border: 1px solid var(--vscode-input-border, transparent); }
    input[disabled], select[disabled] { opacity: .55; }
    .hint { color: var(--vscode-descriptionForeground, #9d9d9d); }
    /* A locked row names its lock in a chip, with the file's own text standing in for the box. */
    .ro { font-size: 11px; color: var(--vscode-descriptionForeground, #9d9d9d); border: 1px solid var(--vscode-widget-border, #3c3c3c); padding: 1px 5px; }
    .roval { font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; color: var(--vscode-descriptionForeground, #9d9d9d); overflow-wrap: anywhere; }
    /* A row the file or the parser disagrees with is ringed, and says which just below itself. */
    .row.badrow { box-shadow: inset 0 0 0 1px var(--vscode-inputValidation-errorBorder, #be1100); }
    .why { color: var(--vscode-errorForeground, #f48771); font-size: 12px; margin: 3px 0 0 var(--pad, 7px); }
    .why.last { padding-bottom: 4px; border-bottom: 1px solid rgba(128,128,128,.16); }
    .why.last.tail { padding-bottom: 0; border-bottom: 0; }
    /* What a box allows is worth reading while it is being typed in, and nowhere else. */
    .range { display: none; }
    .row:focus-within .range { display: inline; }
    .prob { background: none; color: var(--vscode-errorForeground, #f48771); }
    .prob:hover { background: none; text-decoration: underline; }
    .row.flash { outline: 1px solid var(--vscode-errorForeground, #f48771); outline-offset: 3px; }
    .layout { display: flex; gap: 20px; align-items: flex-start; }
    .main { flex: 1 1 auto; min-width: 0; }
    .rail { position: sticky; top: calc(var(--head-h, 62px) + 10px); flex: 0 0 168px; max-height: calc(100vh - var(--head-h, 62px) - 64px); overflow: auto; font-size: 12px; padding-left: 10px; border-left: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .rail a { display: flex; align-items: baseline; gap: 6px; color: var(--vscode-descriptionForeground, #9d9d9d); text-decoration: none; padding: 2px 0; line-height: 20px; }
    .rail a .pend { flex: 0 0 auto; min-width: 12px; text-align: right; color: var(--vscode-focusBorder, #0e639c); font-variant-numeric: tabular-nums; }
    .rail a .pend.bad { color: var(--vscode-errorForeground, #f48771); font-weight: 600; }
    .rail a .txt { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rail a.lvl1 .txt { padding-left: 4ch; }
    .rail a:hover { color: var(--vscode-textLink-foreground, #3794ff); text-decoration: underline; }
    .rail a.active { color: var(--vscode-foreground, #d4d4d4); }
    .heading { scroll-margin-top: calc(var(--head-h, 62px) + 10px); }
    .note { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 11px; }
    /* A line that belongs to no item needs no divider, or it reads as an item without a control. */
    .row.note::after { background: transparent; }
    .prob { font-size: 12px; padding: 3px 6px; }
    .foot { position: sticky; bottom: 0; display: flex; gap: 8px; align-items: center; justify-content: flex-end; padding: 12px 0; background: var(--vscode-editor-background, #1e1e1e); border-top: 1px solid var(--vscode-widget-border, #3c3c3c); }
    button { font: inherit; padding: 5px 14px; background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); border: 0; }
    button.ghost { background: var(--vscode-button-secondaryBackground, #3a3d41); }
    /* The editor's own buttons move to these two colours on hover, so the panel's do the same. */
    button:hover { background: var(--vscode-button-hoverBackground, #1177bb); }
    button.ghost:hover { background: var(--vscode-button-secondaryHoverBackground, #45494e); }
  `,
  hybrid: `
    body { --r: 5px; font: 13px/1.45 var(--vscode-font-family, system-ui); background: var(--vscode-editor-background, #1e1e1e); color: var(--vscode-editor-foreground, #d4d4d4); margin: 0; }
    .wrap { max-width: 900px; margin: 0 auto; padding: 0 18px 24px; }
    .head { position: sticky; top: 0; z-index: 1; display: flex; align-items: flex-start; gap: 12px; background: var(--vscode-editor-background, #1e1e1e); padding: 12px 0 8px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .head .hmain { flex: 1 1 auto; min-width: 0; }
    .head h1 { font-size: 17px; font-weight: 600; margin: 0 0 2px; }
    .head .sub { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .head .hcount { flex: 0 0 auto; font-size: 12px; color: var(--vscode-descriptionForeground, #9d9d9d); padding: 3px 0; }
    .head #refresh { flex: 0 0 auto; padding: 3px 10px; font-size: 12px; }
    .body { padding-top: 4px; }
    .layout { display: flex; gap: 20px; align-items: flex-start; }
    .main { flex: 1 1 auto; min-width: 0; }
    .rail { position: sticky; top: calc(var(--head-h, 62px) + 10px); flex: 0 0 168px; max-height: calc(100vh - var(--head-h, 62px) - 64px); overflow: auto; font-size: 12px; padding: 2px 0 2px 10px; border-left: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .rail a { display: flex; align-items: baseline; gap: 6px; color: var(--vscode-descriptionForeground, #9d9d9d); text-decoration: none; padding: 2px 8px; margin-right: 4px; line-height: 20px; border-radius: var(--r); }
    .rail a .pend { flex: 0 0 auto; min-width: 12px; text-align: right; color: var(--vscode-focusBorder, #0e639c); font-variant-numeric: tabular-nums; }
    .rail a .pend.bad { color: var(--vscode-errorForeground, #f48771); font-weight: 600; }
    .rail a .txt { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rail a.lvl1 .txt { padding-left: 4ch; }
    .rail a:hover { color: var(--vscode-foreground, #d4d4d4); background: var(--vscode-list-hoverBackground, rgba(128,128,128,.11)); }
    .rail a.active { color: var(--vscode-foreground, #d4d4d4); background: var(--vscode-list-inactiveSelectionBackground, rgba(128,128,128,.17)); }
    .sect { background: var(--vscode-editorWidget-background, #252526); border: 1px solid var(--vscode-widget-border, #3c3c3c); border-radius: var(--r); padding: 2px 7px 3px; margin: 10px 0; }
    .row { display: flex; align-items: baseline; gap: 12px; padding: 3px 7px 3px var(--pad, 7px); position: relative; border-radius: var(--r); }
    /* The divider starts where the row's text starts, so a nested block reads as a shorter stack. */
    .row::after { content: ""; position: absolute; left: var(--pad, 7px); right: 0; bottom: 0; height: 1px; background: rgba(128,128,128,.16); }
    /* A row that has a description or a warning reads as one block with it, so the line goes under that. */
    .row.cont::after { background: transparent; }
    .row .label { flex: 1 1 auto; min-width: 0; }
    .row .ctrl { flex: 0 1 auto; min-width: 220px; display: flex; gap: 8px; justify-content: flex-end; align-items: baseline; }
    .row.ctl { align-items: center; box-sizing: border-box; min-height: 36px; }
    .heading { font-size: 14px; font-weight: 600; margin-top: 10px; scroll-margin-top: calc(var(--head-h, 62px) + 10px); }
    .sect .heading { margin-top: 5px; }
    .row.heading::after { background: var(--vscode-widget-border, #3c3c3c); }
    /* Whatever follows a section is its own card, so the row closing one needs no line. */
    .row.tail::after { background: transparent; }
    .enable .label { font-weight: 500; }
    .help { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; margin: 1px 0 4px var(--pad, 7px); padding-bottom: 4px; border-bottom: 1px solid rgba(128,128,128,.16); }
    .hint { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; }
    /* A locked row names its lock in a chip, with the file's own text standing in for the box. */
    .ro { font-size: 11px; color: var(--vscode-descriptionForeground, #9d9d9d); border: 1px solid var(--vscode-widget-border, #3c3c3c); border-radius: var(--r); padding: 1px 5px; }
    .roval { font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; color: var(--vscode-descriptionForeground, #9d9d9d); overflow-wrap: anywhere; }
    /* A row the file or the parser disagrees with is ringed, and says which just below itself. */
    .why { color: var(--vscode-errorForeground, #f48771); font-size: 12px; margin: 1px 0 4px var(--pad, 7px); }
    .why.last { padding-bottom: 4px; border-bottom: 1px solid rgba(128,128,128,.16); }
    /* What a box allows is worth reading while it is being typed in, and nowhere else. */
    .range { display: none; }
    .row:focus-within .range { display: inline; }
    .prob { font-size: 12px; padding: 3px 6px; background: none; color: var(--vscode-errorForeground, #f48771); }
    .prob:hover { background: none; text-decoration: underline; }
    .hint { white-space: nowrap; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .note { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 11px; }
    /* A line that belongs to no item needs no divider, or it reads as an item without a control. */
    .row.note::after { background: transparent; }
    /* A description closing a card needs no line of its own. */
    .help.tail { margin-bottom: 5px; padding-bottom: 0; border-bottom: 0; }
    .why.last.tail { margin-bottom: 5px; padding-bottom: 0; border-bottom: 0; }
    input[type=number], input[type=text], select { font: inherit; padding: 4px 8px; border-radius: var(--r); background: var(--vscode-input-background, #3c3c3c); color: var(--vscode-input-foreground, #d4d4d4); border: 1px solid var(--vscode-input-border, transparent); }
    input[type=number]:not(:disabled), input[type=text]:not(:disabled) { border-color: var(--vscode-input-border, #454545); }
    input[disabled], select[disabled] { opacity: .5; }
    /* The user agent gives a checkbox a 3px margin, which pulls it out of the control column. */
    input[type=checkbox] { margin: 0; }
    .row.dirty { box-shadow: inset 0 0 0 1px var(--vscode-focusBorder, #0e639c); }
    /* A problem outranks a pending change, so its ring comes after and wins. */
    .row.badrow { box-shadow: inset 0 0 0 1px var(--vscode-inputValidation-errorBorder, #be1100); }
    .row.flash { outline: 1px solid var(--vscode-errorForeground, #f48771); outline-offset: 3px; }
    .foot { position: sticky; bottom: 0; display: flex; gap: 8px; align-items: center; justify-content: flex-end; padding: 10px 0; background: var(--vscode-editor-background, #1e1e1e); border-top: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .foot .status { flex: 1 1 auto; color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; }
    button { font: inherit; padding: 5px 14px; border-radius: var(--r); background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); border: 0; }
    button.ghost { background: var(--vscode-button-secondaryBackground, #3a3d41); }
    /* The editor's own buttons move to these two colours on hover, so the panel's do the same. */
    button:hover { background: var(--vscode-button-hoverBackground, #1177bb); }
    button.ghost:hover { background: var(--vscode-button-secondaryHoverBackground, #45494e); }
    button:disabled { opacity: .5; }
  `,
};

interface Complaint {
  /** Which `why.*` sentence and which `chip.*` name to use. */
  key: string;
  chip: string;
  args: (string | number | undefined)[];
}

/**
 * Sort the core's English reason into one entry of the string table.
 *
 * `origin` says who the bad value belongs to. The same range complaint means "the file already says
 * this" when the renderer finds it and "you typed this" when the core refused a box, and only the
 * first one may blame the file.
 */
function classify(
  reason: string,
  origin: "file" | "typed",
  s: (key: string, ...args: (string | number | undefined)[]) => string,
  word: (n: number, one: string, many: string) => string,
): Complaint | undefined {
  const line = /^line (\d+) `([\s\S]*?)` has no/.exec(reason);
  if (line) return { key: "novalue-line", chip: "novalue-line", args: [line[1], (line[2] as string).trim() || s("blank")] };
  if (reason === "no code symbol follows the annotation") return { key: "unbound-annotation", chip: "unbound-annotation", args: [] };
  if (/#define without a value|^no value$|^empty value$/.test(reason)) return { key: "no-value", chip: "no-value", args: [] };
  const span = /^the value spans lines (\d+)\.\.(\d+)/.exec(reason);
  if (span) return { key: "span-lines", chip: "span-lines", args: [span[1], span[2]] };
  if (/^value expression/.test(reason)) return { key: "expression", chip: "expression", args: [] };
  if (/cannot edit a symbol value/.test(reason)) return { key: "symbol", chip: "symbol", args: [] };
  if (/cannot edit a char value/.test(reason)) return { key: "char", chip: "char", args: [] };
  if (/cannot edit a array value/.test(reason)) return { key: "array", chip: "array", args: [] };
  if (/has no <\/c>/.test(reason)) return { key: "no-close", chip: "no-close", args: [] };
  if (/covers no lines/.test(reason)) return { key: "covers-none", chip: "covers-none", args: [] };
  if (/covers only annotation lines/.test(reason)) return { key: "covers-annotations", chip: "covers-annotations", args: [] };

  const outside = /^(\S+) is outside the range (.+)\.\.(.+)$/.exec(reason);
  if (outside) return { key: `range.${origin}`, chip: "range", args: [outside[1], outside[2], outside[3]] };
  const step = /^(\S+) does not follow the step of (.+)$/.exec(reason);
  if (step) return { key: `step.${origin}`, chip: "step", args: [step[1], step[2]] };
  const mixed = /^(\d+) of (\d+) lines in the block are commented$/.exec(reason);
  if (mixed) return { key: "mixed", chip: "mixed", args: [mixed[2], mixed[1]] };

  // What a typed value can be refused for.
  if (/^the box is empty/.test(reason)) return { key: "empty-box", chip: "empty-box", args: [] };
  const whole = /^"([\s\S]*)" is not a whole number/.exec(reason);
  if (whole) return { key: "not-whole", chip: "not-whole", args: [whole[1]] };
  const numb = /^"([\s\S]*)" is not a number$/.exec(reason);
  if (numb) return { key: "not-number", chip: "not-number", args: [numb[1]] };
  if (/no longer in the file/.test(reason)) return { key: "stale", chip: "stale", args: [] };
  if (/decoded with the wrong encoding/.test(reason)) return { key: "bad-decode", chip: "bad-decode", args: [] };
  if (/only takes a checkbox value$/.test(reason)) return { key: "checkbox-only", chip: "checkbox-only", args: [] };
  if (/no single-line value span|spans more than one line/.test(reason)) return { key: "no-span", chip: "no-span", args: [] };

  // What the parser could not make sense of, tagged with its code where buildForm attaches it.
  const parse = /^parse:([a-z-]+):([\s\S]*)$/.exec(reason);
  if (parse) {
    const message = parse[2] as string;
    if (parse[1] === "bad-decode") {
      const n = Number(/holds (\d+) character/.exec(message)?.[1]);
      return { key: "bad-decode.parse", chip: "bad-decode", args: Number.isNaN(n) ? [s("some")] : [n, word(n, "character", "characters")] };
    }
    const token = /^(\S+) /.exec(message)?.[1] ?? "";
    if (/^(literal-token|unclosed-block|stray-close|mismatched-close|unbound|nested-code-toggle)$/.test(parse[1] as string)) return { key: parse[1] as string, chip: parse[1] as string, args: [token] };
    if (parse[1] === "late-marker") return { key: "late-marker", chip: "late-marker", args: [] };
  }
  return undefined;
}

/**
 * The core's English reason in the two forms the panel has room for: a short name for the kind of
 * problem, and one sentence worth reading. A read-only row prints both; a ringed row prints the
 * sentence and keeps the English behind it in the tooltip.
 */
export function explain(reason: string, origin: "file" | "typed" = "file", locale: Locale = "zh"): { chip: string; text: string } {
  const s = say(locale);
  const found = classify(reason, origin, s, (n, one, many) => pluralWord(locale, n, one, many));
  if (!found) return { chip: s("chip.unknown"), text: reason };
  return { chip: s(`chip.${found.chip}`), text: s(`why.${found.key}`, ...found.args) };
}

function rowHtml(item: FormItem, interactive: boolean, link: { anchor?: string; section?: string }, tail = false, echoMode: EchoMode = "auto", locale: Locale = "zh"): string {
  const s = say(locale);
  // 7px of breathing room so the changed-row ring never touches the label or the control, plus
  // four characters of the row font per nesting level, which is how deep a level should read.
  const pad = item.depth ? `calc(${item.depth * 4}ch + 7px)` : "7px";
  const end = tail ? " tail" : "";
  const id = interactive
    ? ` data-id="${escape(item.id)}"${item.parents.length ? ` data-parents="${escape(item.parents.join(" "))}"` : ""}${item.readOnly ? ' data-locked="1"' : ""}`
    : "";
  const jump = link.anchor ? ` id="${link.anchor}"` : "";
  const sect = link.section ? ` data-section="${escape(link.section)}"` : "";
  // A locked row answers for itself on the block's first line, above whatever `<i>` text the annotation carries.
  const lock = item.readOnly === undefined ? undefined : { reason: item.readOnly, note: explain(item.readOnly, "file", locale) };
  const lines = lock ? [escape(lock.note.text), ...item.help.map(escape)] : item.help.map(escape);
  // A divider closes an item, so it belongs to the last block of that item, which is its description.
  const help = lines.length ? `<div class="help${tail ? " tail" : ""}" style="--pad:${pad}">${lines.join("<br>")}</div>` : "";
  // Everything wrong with this row: what the file holds that breaks its own annotation, plus whatever the
  // parser could not make sense of at this line. The ring marks the row, the block under it says which.
  const problems = [...(item.violation ? [item.violation] : []), ...item.errors];
  const why = problems.length
    ? `<div class="why${lines.length ? "" : " last"}${tail && !lines.length ? " tail" : ""}" style="--pad:${pad}">${problems.map((p) => `<div class="wline" title="${escape(p)}">${escape(explain(p, "file", locale).text)}</div>`).join("")}</div>`
    : "";
  const bad = problems.length ? " badrow" : "";
  const attrs = problems.length ? ` data-problems="${escape(JSON.stringify(problems.map((p) => ({ text: explain(p, "file", locale).text, raw: p }))))}"` : "";
  const blocks = `${why}${help}`;
  const cont = lines.length || problems.length ? " cont" : "";
  if (item.kind === "note") return `<div class="row note${end}${bad}"${attrs} style="--pad:${pad}"><span class="label">${escape(item.label)}</span></div>${blocks}`;
  if (item.kind === "heading") return `<div class="row heading${end}${cont}${bad}"${jump}${attrs} style="--pad:${pad}"><span class="label">${escape(item.label)}</span></div>${blocks}`;

  const off = item.disabled ? "disabled" : "";
  let ctrl = "";
  if (lock) {
    // No widget: a greyed-out box only hints that something is broken. The file's own text stands where the
    // value was and the chip names the kind of lock, so the reason is visible without hovering.
    ctrl = `${item.value.trim() ? `<span class="roval">${escape(item.value)}</span>` : ""}<span class="ro" title="${escape(lock.reason)}">${lock.note.chip}</span>`;
  } else if (item.checked !== undefined) {
    ctrl = `<input type="checkbox" data-role="check" ${item.checked ? "checked " : ""}${off}>`;
  } else if (item.options) {
    const opts = item.options.map((o) => `<option value="${escape(o.value)}" ${o.selected ? "selected" : ""}>${escape(o.text)}</option>`).join("");
    ctrl = `<select data-role="option" ${off}>${opts}</select>`;
  } else if (item.kind === "text") {
    ctrl = `<input type="text" data-role="value" value="${escape(item.value)}" ${item.maxLength ? `maxlength="${item.maxLength}" ` : ""}size="24" ${off}>`;
  } else {
    // A text box, not type=number: the box holds the file's own notation, and a number input cannot
    // hold 0xDD at all. The declared range is checked by the core, not by the browser.
    ctrl = `<input type="text" data-role="value" value="${escape(item.numberText ?? "")}" style="width:120px" ${off}>`;
  }
  const scaleNote = item.number?.scale ? `<span class="hint" title="${escape(s("scale.tip", item.number.scale))}">${escape(s("scale.stored", item.number.scale))}</span>` : "";
  // auto keeps the second reading only where the box number is not what the file holds, which is a scaled row.
  const other = item.valueHint && (echoMode === "always" || (echoMode === "auto" && item.number?.scale !== undefined)) ? item.valueHint : undefined;
  const echo = other ? `<span class="hint" title="${escape(s("echo.tip"))}">= ${escape(other)}</span>` : "";
  // The two readings describe the box, and a locked row has no box.
  const hint = lock ? "" : `${echo}${scaleNote}`;
  // What the annotation allows only has to be read while someone is typing, so it waits for the box's focus.
  // It sits left of the box, in the space the box already leaves, so the box never moves.
  const allowed = item.number?.limit ? `${item.number.limit}${item.number.stepRaw ? s("range.step", item.number.stepRaw) : ""}` : undefined;
  const limit = allowed && !lock ? `<span class="hint range">${escape(s("range.limit", allowed))}</span>` : "";
  // `ctl` marks a row that holds a widget, which is the row that needs a height all its own.
  const cls = `${item.kind === "enable" ? "row ctl enable" : "row ctl"}${end}${cont}${bad}`;
  return `<div class="${cls}"${id}${sect}${attrs} style="--pad:${pad}"><span class="label">${escape(item.label)}</span><span class="ctrl">${hint}${limit}${ctrl}</span></div>${blocks}`;
}

const MODAL_CSS = `
    .scrim { position: fixed; inset: 0; z-index: 20; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { display: flex; flex-direction: column; width: min(680px, 100%); max-height: 100%; border-radius: var(--r, 5px); background: var(--vscode-editorWidget-background, #252526); border: 1px solid var(--vscode-widget-border, #3c3c3c); box-shadow: 0 10px 28px rgba(0,0,0,.55); }
    .mhead { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 12px 14px 10px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .mtitle { font-size: 17px; font-weight: 500; color: var(--vscode-foreground, #d4d4d4); }
    .msub { font-size: 13px; color: var(--vscode-descriptionForeground, #9d9d9d); margin-top: 3px; }
    .mx { background: none; border: 0; padding: 2px 6px; color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 16px; line-height: 1.2; }
    .mx:hover { color: var(--vscode-foreground, #d4d4d4); background: none; }
    .mbody { flex: 1 1 auto; overflow: auto; padding: 4px 14px 8px; }
    .mfoot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-top: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .mhint { flex: 1 1 auto; font-size: 12px; color: var(--vscode-descriptionForeground, #9d9d9d); }
    .mbtns { flex: 0 0 auto; display: flex; gap: 8px; }
    .chg { padding: 6px 0 5px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .chg:last-child { border-bottom: 0; }
    .chgmeta { display: flex; align-items: baseline; gap: 8px; font-size: 13px; color: var(--vscode-descriptionForeground, #9d9d9d); }
    .chgmeta .ln { font-family: var(--vscode-editor-font-family, monospace); font-variant-numeric: tabular-nums; flex: 0 0 auto; }
    .chgmeta .what { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .chgmeta .vals { flex: 0 0 auto; font-family: var(--vscode-editor-font-family, monospace); font-variant-numeric: tabular-nums; }
    .vals .was { text-decoration: line-through; color: var(--vscode-editorWhitespaceForeground, rgba(128,128,128,.6)); }
    .vals .arr { margin: 0 4px; }
    .vals .now { color: var(--vscode-charts-green, #89d185); }
    /* Ten of 2980 corpus code lines carry a trailing comment long enough to run past the card at 13px,
       and a horizontal scrollbar would slide the row above it out of view too, so the line wraps instead. */
    .code { font-family: var(--vscode-editor-font-family, monospace); font-size: 13px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--vscode-editor-foreground, #d4d4d4); margin-top: 2px; }
    .code .add { background: var(--vscode-diffEditor-insertedTextBackground, rgba(155,185,85,.2)); }
    .code .del { background: var(--vscode-diffEditor-removedTextBackground, rgba(255,0,0,.24)); text-decoration: line-through; color: var(--vscode-editorWhitespaceForeground, rgba(128,128,128,.75)); }
    .warn { font-size: 12px; line-height: 1.6; color: var(--vscode-editorWarning-foreground, #cca700); }
    .more { font-size: 12px; color: var(--vscode-descriptionForeground, #9d9d9d); padding: 6px 0; }
    /* A file-level problem needs less width than a diff list. */
    .card.narrow { width: min(520px, 100%); }
    .filewarn { margin: 10px 0; padding: 8px 10px; border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100); border-radius: var(--r, 5px); }
    .filewarn .warn { color: var(--vscode-errorForeground, #f48771); }
  `;

const CLIENT = `
(() => {
  const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
  // The render ships the panel's whole vocabulary as JSON, so the strings here never carry a language.
  const S = JSON.parse(document.getElementById("ui-strings").textContent);
  const F = (k, ...args) => {
    let text = String(S[k] === undefined ? k : S[k]);
    for (let i = 0; i < args.length; i++) text = text.split("{" + i + "}").join(args[i] === undefined ? "" : String(args[i]));
    return text;
  };
  // Only English agrees a count with the word after it; Chinese counts on its own.
  const word = (n, one, many) => (S.lang === "en" ? (n === 1 ? one : many) : "");
  const pending = new Map();
  const status = document.getElementById("status");
  const apply = document.getElementById("apply");
  const revert = document.getElementById("revert");
  const startValues = new Map();
  const problems = document.getElementById("problems");

  const inputOf = (id) => document.querySelector('[data-id="' + id + '"] [data-role]');

  for (const row of document.querySelectorAll("[data-id]")) {
    const input = row.querySelector("[data-role]");
    if (!input || input.disabled) continue;
    const id = row.dataset.id;
    const role = input.dataset.role;
    const read = () => (role === "check" ? input.checked : input.value);
    startValues.set(id, read());
    const onEvent = () => {
      const now = read();
      if (now === startValues.get(id)) pending.delete(id);
      else pending.set(id, now);
      row.classList.toggle("dirty", pending.has(id));
      paint();
      ask();
    };
    input.addEventListener(role === "value" ? "input" : "change", onEvent);
    if (row.classList.contains("enable")) {
      input.addEventListener("change", () => {
        for (const child of document.querySelectorAll('[data-parents~="' + id + '"]')) {
          const childInput = child.querySelector("[data-role]");
          if (childInput) childInput.disabled = !input.checked;
        }
      });
    }
  }

  // A row's problems: what the render found, plus whatever the core refused about a value typed since.
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const live = new Map();
  const stored = (row) => {
    try { return JSON.parse(row.getAttribute("data-problems") || "[]"); } catch { return []; }
  };
  const problemsOn = (row) => {
    const all = stored(row).concat(live.get(row.dataset.id) || []);
    return all.filter((p, i) => all.findIndex((q) => q.raw === p.raw) === i);
  };
  const problemRows = () => Array.from(document.querySelectorAll("[data-problems], [data-id]")).filter((row) => problemsOn(row).length);

  // The ring marks a row and the block under it says which. The render already wrote both for what it
  // found; what the core refuses about a typed value arrives later and is written the same way.
  const blocksOf = (row) => {
    const out = [];
    for (let n = row.nextElementSibling; n && (n.classList.contains("why") || n.classList.contains("help")); n = n.nextElementSibling) out.push(n);
    return out;
  };
  function repaintMarks() {
    let total = 0;
    for (const row of document.querySelectorAll("[data-problems], [data-id]")) {
      const list = problemsOn(row);
      total += list.length;
      row.classList.toggle("badrow", list.length > 0);
      const blocks = blocksOf(row);
      const why = blocks.find((b) => b.classList.contains("why"));
      const help = blocks.find((b) => b.classList.contains("help"));
      if (!list.length) {
        if (!why) continue;
        why.remove();
        // With its only block gone, the row has to draw its own closing line again.
        row.classList.toggle("cont", blocks.length > 1);
        continue;
      }
      const html = list.map((p) => '<div class="wline" title="' + esc(p.raw) + '">' + esc(p.text === undefined ? p.raw : p.text) + "</div>").join("");
      if (why) {
        why.innerHTML = html;
        continue;
      }
      const block = document.createElement("div");
      block.className = "why";
      block.style.setProperty("--pad", row.style.getPropertyValue("--pad") || "7px");
      block.innerHTML = html;
      if (!help) block.classList.add("last");
      if (row.classList.contains("tail")) block.classList.add("tail");
      row.parentNode.insertBefore(block, help || row.nextSibling);
      row.classList.add("cont");
    }
    if (problems) {
      problems.hidden = total === 0;
      problems.textContent = F("foot.errors", total);
    }
    // The rail marks a section the same way, so a long form says where the trouble is, not only that it is.
    const bad = new Map();
    for (const row of problemRows()) {
      // A row belongs to the heading above it; a heading with a problem of its own marks itself.
      const section = row.dataset.section || row.id;
      if (section) bad.set(section, (bad.get(section) || 0) + problemsOn(row).length);
    }
    for (const link of document.querySelectorAll(".rail [data-jump]")) {
      const n = bad.get(link.dataset.jump) || 0;
      if (n) link.setAttribute("data-bad", String(n));
      else link.removeAttribute("data-bad");
      // The same sentence the row uses, so the rail never marks something it cannot explain.
      const label = link.dataset.label || link.getAttribute("title") || "";
      link.setAttribute("title", n ? label + " · " + F("rail.bad", n, word(n, "problem", "problems")) : label);
    }
    paint();
  }

  function paint() {
    const n = pending.size;
    // A value the core would turn down cannot reach the file, so the button that would send it stays shut.
    apply.disabled = n === 0 || live.size > 0;
    apply.textContent = n === 0 ? S["foot.apply"] : F("foot.applyCount", n, word(n, "change", "changes"));
    status.textContent = live.size ? F("status.refused", live.size) : n === 0 ? "" : F("status.pending", n, word(n, "change", "changes"));

    const counts = new Map();
    for (const id of pending.keys()) {
      const row = document.querySelector('[data-id="' + id + '"]');
      const section = row ? row.dataset.section : undefined;
      if (section) counts.set(section, (counts.get(section) || 0) + 1);
    }
    // One slot, two meanings. A section that already has trouble shows that count; the edits waiting
    // in it only get the slot while the section itself is clean.
    for (const badge of document.querySelectorAll("[data-pend-for]")) {
      const link = badge.parentElement;
      const bad = link && link.dataset.bad ? Number(link.dataset.bad) : 0;
      const k = counts.get(badge.dataset.pendFor) || 0;
      badge.textContent = bad ? String(bad) : k ? String(k) : "";
      badge.classList.toggle("bad", bad > 0);
    }
  }

  // The core is the only thing allowed to judge a value, so a typed value goes back to it for an
  // opinion. Nothing is written by this round trip: it only says which row would be refused, and why.
  let askTimer;
  function ask() {
    if (!vscode) return;
    clearTimeout(askTimer);
    askTimer = setTimeout(() => {
      vscode.postMessage({ command: "validate", changes: [...pending].map(([id, value]) => ({ id, value })) });
    }, 200);
  }

  // The core answers a typed value with a refusal, which lands on the row it happened to; the count in
  // the footer is the only place the number of them is written down.
  function showRejections(rejected) {
    live.clear();
    for (const one of rejected || []) {
      const row = document.querySelector('[data-id="' + one.id + '"]');
      if (!row) continue;
      const list = live.get(row.dataset.id) || [];
      list.push({ text: one.text || one.reason, raw: one.reason });
      live.set(row.dataset.id, list);
    }
    repaintMarks();
  }

  if (problems) {
    problems.addEventListener("click", () => {
      const row = problemRows()[0];
      if (!row) return;
      row.scrollIntoView({ block: "center" });
      row.classList.add("flash");
      setTimeout(() => row.classList.remove("flash"), 1400);
    });
  }
  repaintMarks();

  apply.addEventListener("click", () => {
    if (!vscode) return;
    vscode.postMessage({ command: "apply", changes: [...pending].map(([id, value]) => ({ id, value })) });
  });
  document.getElementById("refresh").addEventListener("click", () => {
    if (vscode) vscode.postMessage({ command: "refresh" });
  });
  revert.addEventListener("click", () => {
    for (const [id, value] of startValues) {
      const input = inputOf(id);
      if (!input) continue;
      if (input.dataset.role === "check") input.checked = value;
      else input.value = value;
      const row = input.closest("[data-id]");
      if (row) row.classList.remove("dirty");
    }
    pending.clear();
    paint();
    ask();
  });
  const head = document.querySelector(".head");
  const headHeight = () => (head ? head.offsetHeight : 62);
  const setHeadVar = () => document.documentElement.style.setProperty("--head-h", headHeight() + "px");
  setHeadVar();
  addEventListener("resize", setHeadVar);
  if (head && typeof ResizeObserver === "function") new ResizeObserver(setHeadVar).observe(head);

  const jumps = Array.from(document.querySelectorAll(".rail [data-jump]"))
    .map((link) => ({ link: link, row: document.getElementById(link.dataset.jump) }))
    .filter((j) => j.row);
  for (const j of jumps) {
    j.link.addEventListener("click", (e) => { e.preventDefault(); j.row.scrollIntoView({ block: "start" }); });
  }
  const spy = () => {
    const edge = headHeight() + 16;
    let active;
    for (const j of jumps) if (j.row.getBoundingClientRect().top <= edge) active = j.link;
    for (const j of jumps) j.link.classList.toggle("active", j.link === active);
  };
  addEventListener("scroll", spy, { passive: true });
  spy();

  let confirming = null;
  const CONFIRM_LIMIT = 12;

  // A span with nothing in it removed text rather than replaced it, so the code line shows
  // what used to be there, struck through, at the spot it came off.
  const codeHtml = (row) => {
    let out = "";
    let at = 0;
    for (const s of row.spans) {
      out += esc(row.after.slice(at, s.start));
      if (s.start === s.end && s.was) out += '<span class="del">' + esc(s.was) + "</span>";
      else out += '<span class="add">' + esc(row.after.slice(s.start, s.end)) + "</span>";
      at = s.end;
    }
    return out + esc(row.after.slice(at));
  };
  const changeHtml = (row) =>
    '<div class="chg"><div class="chgmeta"><span class="ln">L' + (row.line + 1) + '</span>' +
    '<span class="what" title="' + esc(row.title) + '">' + esc(row.title) + "</span>" +
    '<span class="vals"><span class="was">' + esc(row.spans.map((s) => s.was).join(" ")) + '</span><span class="arr">→</span>' +
    '<span class="now">' + esc(row.spans.map((s) => s.now).join(" ")) + "</span></span></div>" +
    '<div class="code">' + codeHtml(row) + "</div>" +
    (row.note ? '<div class="warn">! ' + esc(row.note) + "</div>" : "") + "</div>";

  function answerConfirm(accepted) {
    if (!confirming) return;
    const id = confirming.id;
    confirming = null;
    const host = document.querySelector(".scrim");
    if (host) host.remove();
    document.removeEventListener("keydown", confirmKeys, true);
    if (vscode) vscode.postMessage({ command: "confirm-answer", id: id, accepted: accepted });
  }
  function confirmKeys(e) {
    if (e.key === "Escape") { e.preventDefault(); answerConfirm(false); }
    else if (e.key === "Enter") { e.preventDefault(); answerConfirm(true); }
  }
  function showConfirm(msg) {
    answerConfirm(false);
    // A file-level notice is not a second dialog waiting for an answer.
    document.querySelectorAll(".scrim").forEach((d) => d.remove());
    const rows = Array.isArray(msg.rows) ? msg.rows : [];
    confirming = { id: msg.id };
    const n2 = pending.size || msg.count || rows.length;
    const shown = rows.slice(0, CONFIRM_LIMIT);
    // Each change line already says its own rounding caveat underneath, so the bottom list only carries the
    // notes whose change is not on screen: past the limit, or a write that turned out to change nothing.
    const extraNotes = (msg.notes || []).filter((n) => !shown.some((r) => r.note && n.endsWith(r.note)));
    const host = document.createElement("div");
    host.className = "scrim";
    host.innerHTML =
      '<div class="card" role="dialog" aria-modal="true">' +
      // The panel counts rows, a code toggle writes one edit per line: say both rather than picking one.
      '<div class="mhead"><div><div class="mtitle">' + F("modal.title", n2, word(n2, "change", "changes")) + '</div>' +
      '<div class="msub">' + esc(msg.file || "") + (rows.length === pending.size ? "" : " · " + F("modal.lines", rows.length)) + "</div></div>" +
      '<button class="mx" data-act="no" title="' + esc(S["modal.closeTip"]) + '">×</button></div>' +
      '<div class="mbody">' + shown.map(changeHtml).join("") +
      (rows.length > CONFIRM_LIMIT ? '<div class="more">' + F("modal.more", rows.length - CONFIRM_LIMIT) + "</div>" : "") +
      extraNotes.map((n) => '<div class="warn">! ' + esc(n) + "</div>").join("") + "</div>" +
      '<div class="mfoot"><span class="mhint">' + esc(S["modal.hint"]) + "</span>" +
      '<span class="mbtns"><button class="ghost" data-act="no">' + esc(S["modal.no"]) + '</button><button data-act="yes">' + esc(S["modal.yes"]) + '</button></span></div></div>';
    document.body.appendChild(host);
    host.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]");
      if (act) answerConfirm(act.dataset.act === "yes");
      else if (e.target === host) answerConfirm(false);
    });
    document.addEventListener("keydown", confirmKeys, true);
    const yes = host.querySelector('[data-act="yes"]');
    if (yes) yes.focus();
  }
  addEventListener("message", (e) => {
    const msg = e.data;
    if (msg && msg.command === "confirm") showConfirm(msg);
    if (msg && msg.command === "rejections") showRejections(msg.rejected);
  });

  // A file the decoder could not read has no editable meaning here: say it once, then get out of the way.
  const notice = document.getElementById("file-notice");
  if (notice) {
    let up = true;
    const closePanel = () => {
      if (!up) return;
      up = false;
      notice.remove();
      if (vscode) vscode.postMessage({ command: "close" });
    };
    notice.addEventListener("click", (e) => {
      if (e.target.closest("[data-act]")) closePanel();
    });
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        closePanel();
      }
    }, true);
    const ok = notice.querySelector("[data-act]");
    if (ok) ok.focus();
  }

  paint();
})();
`;

interface Jump {
  anchor: string;
  label: string;
  depth: number;
}

/** Anchor every <h>, and remember which heading each row falls under so pending edits can be counted per section. */
function sectionMap(items: FormItem[]): { links: { anchor?: string; section?: string }[]; rail: Jump[] } {
  const links: { anchor?: string; section?: string }[] = [];
  const rail: Jump[] = [];
  const stack: { depth: number; anchor: string }[] = [];
  items.forEach((item, index) => {
    if (item.kind === "heading") {
      while (stack.length && (stack[stack.length - 1] as { depth: number }).depth >= item.depth) stack.pop();
      const anchor = `sec-${index}`;
      stack.push({ depth: item.depth, anchor });
      rail.push({ anchor, label: item.label, depth: item.depth });
      links.push({ anchor });
      return;
    }
    links.push({ section: (stack[stack.length - 1] as { anchor: string } | undefined)?.anchor });
  });
  return { links, rail };
}

/** A side rail only pays for its width once the form is clearly longer than a screen. */
const RAIL_MIN_HEADINGS = 3;
const RAIL_MIN_ITEMS = 40;

/** Standalone HTML for the same markup the webview uses, so the preview is the product. */
/**
 * Pack paths run past 140 characters, and a truncated end is exactly the part that says which pack
 * the file belongs to, so the cut goes in the middle: `C:/Users/Administrator/AppData … RTE/Device/STM32F107VC`.
 */
function middleOut(path: string, budget = 74): string {
  if (path.length <= budget) return path;
  const sep = path.includes("\\") ? "\\" : "/";
  const parts = path.split(sep);
  const lead: string[] = [];
  let used = 0;
  for (const part of parts) {
    if (used + part.length + 3 > budget * 0.45) break;
    lead.push(part);
    used += part.length + 1;
  }
  const tail: string[] = [];
  let left = budget - used - 3;
  for (let i = parts.length - 1; i >= lead.length; i--) {
    const part = parts[i];
    if (!part && part !== "") continue;
    if (left - (part ?? "").length - 1 < 0) break;
    tail.unshift(part ?? "");
    left -= (part ?? "").length + 1;
  }
  if (!tail.length) return path;
  const shorter = `${lead.join(sep)}${sep} … ${sep}${tail.join(sep)}`;
  return shorter.length < path.length ? shorter : path;
}

export function renderFormHtml(model: FormModel, opts: { variant?: Skin; subtitle?: string; interactive?: boolean; echo?: EchoMode; locale?: Locale } = {}): string {
  const variant = opts.variant ?? "hybrid";
  const interactive = opts.interactive ?? false;
  const echoMode = opts.echo ?? "auto";
  const locale = opts.locale ?? "zh";
  const s = say(locale);
  const { links, rail } = sectionMap(model.items);
  // Which section a problem sits in, so the rail can say the same thing the row says.
  const faultsFor = new Map<string, number>();
  model.items.forEach((item, index) => {
    const n = (item.violation ? 1 : 0) + item.errors.length;
    if (!n) return;
    const link = links[index] as { anchor?: string; section?: string };
    const section = link.section ?? link.anchor;
    if (section) faultsFor.set(section, (faultsFor.get(section) ?? 0) + n);
  });

  const railOn = rail.length >= RAIL_MIN_HEADINGS && model.items.length >= RAIL_MIN_ITEMS;
  // Each <h> opens a card and the next heading closes it, so a section reads as one block however
  // long it is. Rows that come before any heading stay unframed. The row closing a group gets
  // `tail`, because the card border already separates it from whatever comes next.
  const groups: { card: boolean; at: number[] }[] = [];
  model.items.forEach((item, index) => {
    const open = groups[groups.length - 1];
    if (item.kind === "heading") groups.push({ card: true, at: [index] });
    else if (open) (open as { at: number[] }).at.push(index);
    else groups.push({ card: false, at: [index] });
  });
  const rows = groups
    .map((g) => {
      const html = g.at
        .map((index, position) => rowHtml(model.items[index] as FormItem, interactive, links[index] as { anchor?: string; section?: string }, position === g.at.length - 1, echoMode, locale))
        .join("\n");
      return g.card ? `<div class="sect">${html}</div>` : html;
    })
    .join("\n");
  const railHtml = railOn
    ? `<nav class="rail" id="rail">${rail
        .map((e) => {
          const bad = faultsFor.get(e.anchor) ?? 0;
          return `<a class="lvl${e.depth}" data-jump="${escape(e.anchor)}" href="#${escape(e.anchor)}" data-label="${escape(e.label)}" title="${escape(bad ? `${e.label} · ${s("rail.bad", bad, pluralWord(locale, bad, "problem", "problems"))}` : e.label)}"${bad ? ` data-bad="${bad}"` : ""}><span class="pend${bad ? " bad" : ""}" data-pend-for="${escape(e.anchor)}">${bad || ""}</span><span class="txt">${escape(e.label)}</span></a>`;
        })
        .join("")}</nav>`
    : "";
  const locked = model.items.filter((i) => i.readOnly && i.kind !== "note" && i.kind !== "heading").length;
  // The header counts the things you can set: a section title and a free-standing `<n>` line are not items.
  const controls = model.items.filter((i) => i.kind !== "note" && i.kind !== "heading").length;
  const faults = model.items.reduce((n, i) => n + (i.violation ? 1 : 0) + i.errors.length, 0);
  // The count is the jump: one button in the footer's left slot, no separate "jump to" link.
  const foot = `<div class="foot"><button class="prob" id="problems"${faults ? "" : " hidden"} title="${escape(s("foot.errorsTip"))}">${escape(s("foot.errors", faults, pluralWord(locale, faults, "error", "errors")))}</button><span class="status" id="status"></span><button class="ghost" id="revert">${escape(s("foot.revert"))}</button><button id="apply" ${interactive ? "disabled" : ""}>${escape(s("foot.apply"))}</button></div>`;
  // Three levels, not one run-on line: what the file is, where it is, and how big the form is.
  // The second level is the directory only — the name is already the title, and a 140-character path
  // pushed the counts off the end of the sentence. The whole path stays in the tooltip.
  const where = opts.subtitle ?? "";
  const cut = Math.max(where.lastIndexOf("/"), where.lastIndexOf("\\"));
  const dir = cut > 0 ? where.slice(0, cut) : where;
  const head = `<div class="head"><div class="hmain"><h1>${escape(model.title)}</h1>${
    where ? `<div class="sub" title="${escape(where)}">${escape(middleOut(dir))}</div>` : ""
  }</div><div class="hcount">${escape(s("head.items", controls, locked))}</div>${interactive ? `<button class="ghost" id="refresh" title="${escape(s("head.refreshTip"))}">${escape(s("head.refresh"))}</button>` : ""}</div>`;
  // A file the decoder could not read has nothing safe to write, and no row is at fault, so it is said
  // once for the whole file: in the panel a dialog that closes the wizard when acknowledged, in a plain
  // export a banner, because there is nobody there to acknowledge it.
  const fileSaid = model.fileProblems.map((one) => `<div class="warn">! ${escape(explain(one, "file", locale).text)}</div>`).join("");
  const fileNotice = !model.fileProblems.length
    ? ""
    : interactive
      ? `<div class="scrim" id="file-notice"><div class="card narrow" role="alertdialog" aria-modal="true"><div class="mhead"><div><div class="mtitle">${escape(s("notice.title"))}</div><div class="msub">${escape(model.title)}</div></div></div><div class="mbody">${fileSaid}</div><div class="mfoot"><span class="mhint">${escape(s("notice.closes"))}</span><span class="mbtns"><button data-act="close">${escape(s("notice.ok"))}</button></span></div></div></div>`
      : `<div class="filewarn"><div class="mtitle">${escape(s("notice.title"))}</div>${fileSaid}</div>`;
  return `<!DOCTYPE html>
<html lang="${escape(s("lang"))}"><head><meta charset="utf-8"><title>${escape(model.title)}</title>
<style>${INTERACTION_CSS}${SKINS[variant]}${MODAL_CSS}</style></head>
<body><div class="wrap">
${head}
<div class="body${railOn ? " layout" : ""}">${railHtml}<div class="main">
${rows}
</div></div>
${foot}
${fileNotice}
</div>${interactive ? `<script id="ui-strings" type="application/json">${JSON.stringify(UI[locale])}</script><script>${CLIENT}</script>` : ""}</body></html>`;
}

export interface FormChange {
  id: string;
  value: string | number | boolean;
}

export interface ChangePlan {
  edits: FileEdit[];
  rejected: { id: string; reason: string }[];
  notes: string[];
}

/** Map form row ids back to the tree nodes they came from. */
export function nodeIndex(parsed: ParsedSource): Map<string, ControlNode | GroupNode> {
  const map = new Map<string, ControlNode | GroupNode>();
  const visit = (nodes: Node[]): void => {
    for (const node of nodes) {
      if (node.kind === "control") map.set(controlId(node), node);
      else if (node.kind === "group") {
        map.set(groupId(node), node);
        visit(node.children);
      }
    }
  };
  visit(parsed.nodes);
  return map;
}

function numericEdit(node: ControlNode | GroupNode, value: number): WriteIntent | string {
  const problem = rangeViolation(node, value);
  return problem ?? { node, value };
}

/** Turn what the user typed into the form into file edits, or say why it was refused. */
export function planChanges(parsed: ParsedSource, changes: FormChange[]): ChangePlan {
  const index = nodeIndex(parsed);
  const edits: FileEdit[] = [];
  const rejected: { id: string; reason: string }[] = [];
  const notes: string[] = [];
  // Nothing is writable while the text is a bad decode: the row's columns are offsets into a string whose
  // bytes were replaced, so a correct-looking edit would land on the wrong bytes.
  if (parsed.encoding === "bad-decode") {
    for (const change of changes) rejected.push({ id: change.id, reason: "the file was decoded with the wrong encoding, so its byte positions cannot be trusted" });
    return { edits, rejected, notes };
  }
  /** Controls sharing one value (the bit fields of a define) have to be written as one edit. */
  const groups = new Map<string, { ids: string[]; intents: WriteIntent[] }>();

  for (const change of changes) {
    const node = index.get(change.id);
    if (!node) {
      rejected.push({ id: change.id, reason: "this row is no longer in the file, reopen the wizard" });
      continue;
    }
    // A code toggle writes no value: it puts or takes `//` on a range of lines, one edit per line.
    if (node.kind === "group" && node.letter === "c") {
      if (typeof change.value !== "boolean") {
        rejected.push({ id: change.id, reason: "a code toggle only takes a checkbox value" });
        continue;
      }
      const lineEdits = editToggle(parsed, node, node.inverted ? !change.value : change.value);
      if ("error" in lineEdits) rejected.push({ id: change.id, reason: lineEdits.error });
      else edits.push(...lineEdits);
      continue;
    }
    let intent: WriteIntent | string;
    if (typeof change.value === "boolean") {
      const on = node.inverted ? !change.value : change.value;
      intent = { node, value: on ? 1 : 0 };
    } else if (typeof change.value === "number") {
      intent = numericEdit(node, change.value);
    } else {
      const option = enums(node).find((o) => o.value === change.value);
      if (option) intent = { node, option };
      else if (node.kind === "control" && (node.letter === "y" || node.letter === "s" || node.letter === "a")) intent = { node, value: change.value };
      else {
        // A number box the browser could not parse reports itself as empty, and Number("") is 0, so an
        // empty or loose string has to be refused here rather than reach the file as zero.
        const typed = change.value.trim();
        const parsed = parseNumber(typed);
        if (!typed) intent = "the box is empty, so there is nothing to write";
        else if (parsed) intent = numericEdit(node, parsed.value);
        else if (Number.isFinite(Number(typed))) intent = `"${typed}" is not a whole number, which is what the file holds`;
        else intent = `"${typed}" is not a number`;
      }
    }
    if (typeof intent === "string") {
      rejected.push({ id: change.id, reason: intent });
      continue;
    }
    const key = valueSpanKey(node);
    if (key === undefined) {
      rejected.push({ id: change.id, reason: node.target?.readOnlyReason ?? "this value spans more than one line" });
      continue;
    }
    const group = groups.get(key) ?? { ids: [], intents: [] };
    group.ids.push(change.id);
    group.intents.push(intent);
    groups.set(key, group);
  }

  for (const group of groups.values()) {
    const edit = editWrites(group.intents);
    if ("error" in edit) {
      for (const id of group.ids) rejected.push({ id, reason: edit.error });
      continue;
    }
    if (edit.note) notes.push(`${edit.name}: ${edit.note}`);
    // A bit field flipped to what it already holds would be announced as a write that changes nothing.
    if (edit.text === edit.original) continue;
    edits.push(edit);
  }
  return { edits, rejected, notes };
}
