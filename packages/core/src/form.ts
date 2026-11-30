import { enums, rangeModifier, rangeViolation, readControl, scaleModifier } from "./accessor.ts";
import { editWrites, valueSpanKey } from "./edit.ts";
import type { FileEdit, WriteIntent } from "./edit.ts";
import type { ControlNode, Diagnostic, GroupNode, Node, ParsedSource } from "./types.ts";

export const controlId = (node: ControlNode): string => `${node.line}:${node.target.name}`;
export const groupId = (node: GroupNode): string => `${node.line}:${node.target?.name ?? node.letter}`;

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
  number: FormNumber | undefined;
  maxLength: number | undefined;
  options: FormOption[] | undefined;
  checked: boolean | undefined;
  disabled: boolean;
  /** Ids of the enable blocks this row sits inside, outermost first. */
  parents: string[];
  readOnly: string | undefined;
  violation: string | undefined;
  bitLabel: string | undefined;
}

export interface FormModel {
  title: string;
  items: FormItem[];
  diagnostics: Diagnostic[];
}


function bitLabel(node: ControlNode | GroupNode): string | undefined {
  if (node.bit !== undefined) return `bit ${node.bit}`;
  if (node.bitFrom !== undefined && node.bitTo !== undefined) return `bits ${node.bitFrom}..${node.bitTo}`;
  return undefined;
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
  };
}

function controlItem(node: ControlNode, depth: number, disabled: boolean, parents: string[]): FormItem {
  const readout = readControl(node);
  const options = enums(node).map((option) => ({ text: option.text.trim() || option.value, value: option.value, selected: readout.enumText === (option.text.trim() || option.value) }));
  const isText = node.letter === "y" || node.letter === "s" || node.letter === "a";
  const kind: FormItem["kind"] = options.length ? "dropdown" : isText ? "text" : node.letter === "q" ? "check" : "number";
  const checked = node.letter === "q" ? (readout.itemValue ?? 0) !== 0 : undefined;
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
    number: kind === "number" ? numberInfo(node) : undefined,
    maxLength: node.size,
    options: options.length ? options : undefined,
    checked,
    disabled,
    parents,
    readOnly: readout.readOnly,
    violation: readout.violation,
    bitLabel: bitLabel(node),
  };
}

function groupItem(node: GroupNode, depth: number, disabled: boolean, parents: string[]): FormItem {
  const readout = node.target ? readControl(node) : undefined;
  const inverted = node.inverted;
  const itemValue = readout?.itemValue;
  const checked = readout ? (itemValue === undefined ? !inverted : inverted ? itemValue === 0 : itemValue !== 0) : undefined;
  return {
    id: groupId(node),
    kind: node.letter === "e" ? "enable" : "heading",
    depth,
    label: node.title,
    help: node.tooltips,
    name: node.target?.name ?? "",
    line: node.target?.line,
    value: readout?.display ?? "",
    itemValue,
    displayNumber: readout?.displayNumber,
    number: undefined,
    maxLength: undefined,
    options: undefined,
    checked,
    disabled,
    parents,
    readOnly: readout?.readOnly,
    violation: readout?.violation,
    bitLabel: bitLabel(node),
  };
}

/** Flatten the annotation tree into the rows a form control needs, with enable state inherited. */
export function buildForm(parsed: ParsedSource, title = ""): FormModel {
  const items: FormItem[] = [];
  const visit = (nodes: Node[], depth: number, disabled: boolean, parents: string[]): void => {
    for (const node of nodes) {
      if (node.kind === "text") {
        items.push({ id: `${node.line}:note`, kind: "note", depth, label: node.note, help: [], name: "", line: node.line, value: "", itemValue: undefined, displayNumber: undefined, number: undefined, maxLength: undefined, options: undefined, checked: undefined, disabled, parents, readOnly: undefined, violation: undefined, bitLabel: undefined });
        continue;
      }
      if (node.kind === "group") {
        const item = groupItem(node, depth, disabled, parents);
        items.push(item);
        const nested = item.kind === "enable" ? [...parents, item.id] : parents;
        visit(node.children, item.kind === "enable" ? depth + 1 : depth, disabled || item.checked === false, nested);
        continue;
      }
      items.push(controlItem(node, depth, disabled, parents));
    }
  };
  visit(parsed.nodes, 0, false, []);
  return { title, items, diagnostics: parsed.diagnostics };
}

const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type Skin = "uvision" | "vscode" | "hybrid";

const SKINS: Record<Skin, string> = {
  uvision: `
    body { font: 13px/1.45 "Segoe UI", sans-serif; background: #f0f0f0; color: #101010; margin: 0; }
    .wrap { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #c8c8c8; }
    .head { padding: 12px 16px; border-bottom: 1px solid #dcdcdc; }
    .body { padding: 8px 14px 16px; }
    .row { display: flex; align-items: baseline; gap: 10px; padding: 3px 0; }
    .row .label { flex: 1 1 auto; }
    .row .ctrl { flex: 0 0 210px; display: flex; gap: 6px; justify-content: flex-end; }
    .heading { font-weight: 600; font-size: 14px; margin-top: 12px; border-bottom: 1px solid #e3e3e3; }
    .help { color: #5a5a5a; font-size: 12px; margin: 1px 0 4px; }
    input[type=number], input[type=text], select { font: inherit; padding: 3px 6px; border: 1px solid #b9b9b9; background: #fff; }
    input[disabled], select[disabled] { background: #ededed; color: #7a7a7a; }
    .ro { color: #7a7a7a; }
    .note { color: #5a5a5a; font-style: italic; }
    .bad { color: #b00000; font-size: 12px; }
    .foot { display: flex; gap: 8px; justify-content: flex-end; padding: 10px 14px; border-top: 1px solid #dcdcdc; background: #f7f7f7; }
    button { font: inherit; padding: 4px 14px; }
  `,
  vscode: `
    body { font: 13px/1.5 var(--vscode-font-family, system-ui); background: var(--vscode-editor-background, #1e1e1e); color: var(--vscode-editor-foreground, #d4d4d4); margin: 0; }
    .wrap { max-width: 820px; margin: 0 auto; padding: 0 20px 28px; }
    .head { position: sticky; top: 0; background: var(--vscode-editor-background, #1e1e1e); padding: 14px 0 10px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .head h1 { font-size: 18px; font-weight: 600; margin: 0; }
    .head .sub { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; }
    .row { padding: 7px 0 9px; border-bottom: 1px solid rgba(128,128,128,.12); }
    .row .label { font-weight: 500; }
    .row .ctrl { margin-top: 5px; display: flex; gap: 8px; align-items: center; }
    .heading { font-size: 15px; font-weight: 600; margin-top: 16px; }
    .help { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; margin-top: 3px; }
    input[type=number], input[type=text], select { font: inherit; padding: 4px 8px; background: var(--vscode-input-background, #3c3c3c); color: inherit; border: 1px solid var(--vscode-input-border, transparent); }
    input[disabled], select[disabled] { opacity: .55; }
    .ro { color: var(--vscode-descriptionForeground, #9d9d9d); }
    .note { color: var(--vscode-descriptionForeground, #9d9d9d); }
    .bad { color: var(--vscode-errorForeground, #f48771); font-size: 12px; }
    .foot { position: sticky; bottom: 0; display: flex; gap: 8px; justify-content: flex-end; padding: 12px 0; background: var(--vscode-editor-background, #1e1e1e); border-top: 1px solid var(--vscode-widget-border, #3c3c3c); }
    button { font: inherit; padding: 5px 14px; background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); border: 0; }
    button.ghost { background: var(--vscode-button-secondaryBackground, #3a3d41); }
  `,
  hybrid: `
    body { font: 13px/1.45 var(--vscode-font-family, system-ui); background: var(--vscode-editor-background, #1e1e1e); color: var(--vscode-editor-foreground, #d4d4d4); margin: 0; }
    .wrap { max-width: 900px; margin: 0 auto; padding: 0 18px 24px; }
    .head { position: sticky; top: 0; z-index: 1; background: var(--vscode-editor-background, #1e1e1e); padding: 12px 0 8px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .head h1 { font-size: 17px; font-weight: 600; margin: 0 0 2px; }
    .head .sub { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; }
    .body { padding-top: 4px; }
    .row { display: flex; align-items: baseline; gap: 12px; padding: 3px 0; border-bottom: 1px solid rgba(128,128,128,.10); }
    .row .label { flex: 1 1 auto; }
    .row .ctrl { flex: 0 0 220px; display: flex; gap: 8px; justify-content: flex-end; align-items: baseline; }
    .heading { font-size: 14px; font-weight: 600; margin-top: 10px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .enable .label { font-weight: 500; }
    .help { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; margin: 1px 0 5px; }
    .bits, .ro, .hint { color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; }
    .note { color: var(--vscode-descriptionForeground, #9d9d9d); }
    .bad { color: var(--vscode-errorForeground, #f48771); font-size: 12px; }
    input[type=number], input[type=text], select { font: inherit; padding: 3px 7px; background: var(--vscode-input-background, #3c3c3c); color: var(--vscode-input-foreground, #d4d4d4); border: 1px solid var(--vscode-input-border, transparent); }
    input[type=number]:not(:disabled), input[type=text]:not(:disabled) { border-color: var(--vscode-input-border, #454545); }
    input[disabled], select[disabled] { opacity: .5; }
    .dirty { outline: 1px solid var(--vscode-focusBorder, #0e639c); }
    .foot { position: sticky; bottom: 0; display: flex; gap: 8px; align-items: center; justify-content: flex-end; padding: 10px 0; background: var(--vscode-editor-background, #1e1e1e); border-top: 1px solid var(--vscode-widget-border, #3c3c3c); }
    .foot .status { flex: 1 1 auto; color: var(--vscode-descriptionForeground, #9d9d9d); font-size: 12px; }
    button { font: inherit; padding: 5px 14px; background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); border: 0; }
    button.ghost { background: var(--vscode-button-secondaryBackground, #3a3d41); }
    button:disabled { opacity: .5; }
  `,
};

function rowHtml(item: FormItem, interactive: boolean): string {
  const pad = item.depth * 18;
  const id = interactive
    ? ` data-id="${escape(item.id)}"${item.parents.length ? ` data-parents="${escape(item.parents.join(" "))}"` : ""}${item.readOnly ? ' data-locked="1"' : ""}`
    : "";
  const help = item.help.length ? `<div class="help" style="padding-left:${pad}px">${item.help.map(escape).join("<br>")}</div>` : "";
  const bad = item.violation ? `<div class="bad" style="padding-left:${pad}px">${escape(item.violation)}</div>` : "";
  if (item.kind === "note") return `<div class="row note" style="padding-left:${pad}px"><span class="label">${escape(item.label)}</span></div>`;
  if (item.kind === "heading") return `<div class="row heading" style="padding-left:${pad}px"><span class="label">${escape(item.label)}</span></div>${help}`;

  const bits = item.bitLabel ? `<span class="bits">${escape(item.bitLabel)}</span>` : "";
  const off = item.disabled || item.readOnly ? "disabled" : "";
  let ctrl = "";
  if (item.checked !== undefined) {
    ctrl = `<input type="checkbox" data-role="check" ${item.checked ? "checked " : ""}${off}>`;
  } else if (item.options) {
    const opts = item.options.map((o) => `<option value="${escape(o.value)}" ${o.selected ? "selected" : ""}>${escape(o.text)}</option>`).join("");
    ctrl = `<select data-role="option" ${off}>${opts}</select>`;
  } else if (item.kind === "text") {
    ctrl = `<input type="text" data-role="value" value="${escape(item.value)}" ${item.maxLength ? `maxlength="${item.maxLength}" ` : ""}size="24" ${off}>`;
  } else {
    const n = item.number;
    ctrl = `<input type="number" data-role="value" value="${item.displayNumber ?? ""}" ${n?.min !== undefined ? `min="${n.min}" ` : ""}${n?.max !== undefined ? `max="${n.max}" ` : ""}${n?.step ? `step="${n.step}" ` : ""}style="width:120px" ${off}>`;
  }
  const why = item.readOnly ? `<span class="ro" title="${escape(item.readOnly)}">locked</span>` : "";
  const hint = item.number?.scale ? `<span class="hint" title="stored as value ${escape(item.number.scale)}">/ ${escape(item.number.scale)}</span>` : "";
  const cls = item.kind === "enable" ? "row enable" : "row";
  return `<div class="${cls}"${id} style="padding-left:${pad}px"><span class="label">${escape(item.label)}</span><span class="ctrl">${ctrl}${bits}${hint}${why}</span></div>${help}${bad}`;
}

const CLIENT = `
(() => {
  const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
  const pending = new Map();
  const status = document.getElementById("status");
  const apply = document.getElementById("apply");
  const revert = document.getElementById("revert");
  const startValues = new Map();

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
    };
    input.addEventListener(role === "value" ? "input" : "change", onEvent);
    if (row.classList.contains("enable")) {
      input.addEventListener("change", () => {
        for (const child of document.querySelectorAll('[data-parents~="' + id + '"]')) {
          const childInput = child.querySelector("[data-role]");
          if (childInput) childInput.disabled = !input.checked || child.dataset.locked === "1";
        }
      });
    }
  }

  function paint() {
    const n = pending.size;
    apply.disabled = n === 0;
    apply.textContent = n === 0 ? "Apply" : "Apply " + n + " change" + (n === 1 ? "" : "s");
    status.textContent = n === 0 ? "" : n + " change" + (n === 1 ? "" : "s") + " not written yet";
  }

  apply.addEventListener("click", () => {
    if (!vscode) return;
    vscode.postMessage({ command: "apply", changes: [...pending].map(([id, value]) => ({ id, value })) });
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
  });
  paint();
})();
`;

/** Standalone HTML for the same markup the webview uses, so the preview is the product. */
export function renderFormHtml(model: FormModel, opts: { variant?: Skin; subtitle?: string; interactive?: boolean } = {}): string {
  const variant = opts.variant ?? "hybrid";
  const interactive = opts.interactive ?? false;
  const rows = model.items.map((item) => rowHtml(item, interactive)).join("\n");
  const locked = model.items.filter((i) => i.readOnly && i.kind !== "note" && i.kind !== "heading").length;
  const foot = `<div class="foot"><span class="status" id="status"></span><button class="ghost" id="revert">Revert</button><button id="apply" ${interactive ? "disabled" : ""}>Apply</button></div>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${escape(model.title)}</title>
<style>${SKINS[variant]}</style></head>
<body><div class="wrap">
<div class="head"><h1>${escape(model.title)}</h1><div class="sub">${escape(opts.subtitle ?? "")} · ${model.items.length} items · ${locked} locked</div></div>
<div class="body">
${rows}
</div>
${foot}
</div>${interactive ? `<script>${CLIENT}</script>` : ""}</body></html>`;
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
  /** Controls sharing one value (the bit fields of a define) have to be written as one edit. */
  const groups = new Map<string, { ids: string[]; intents: WriteIntent[] }>();

  for (const change of changes) {
    const node = index.get(change.id);
    if (!node) {
      rejected.push({ id: change.id, reason: "this row is no longer in the file, reopen the wizard" });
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
        const num = Number(change.value);
        intent = Number.isFinite(num) ? numericEdit(node, num) : `"${change.value}" is not a number`;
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
    edits.push(edit);
  }
  return { edits, rejected, notes };
}
