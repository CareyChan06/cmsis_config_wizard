import { enums, readControl, rangeModifier, scaleModifier } from "./accessor.ts";
import type { ControlNode, Diagnostic, GroupNode, Node, ParsedSource } from "./types.ts";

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
  number: FormNumber | undefined;
  maxLength: number | undefined;
  options: FormOption[] | undefined;
  checked: boolean | undefined;
  disabled: boolean;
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

function controlItem(node: ControlNode, depth: number, disabled: boolean): FormItem {
  const readout = readControl(node);
  const options = enums(node).map((option) => ({ text: option.text.trim() || option.value, value: option.value, selected: readout.enumText === (option.text.trim() || option.value) }));
  const isText = node.letter === "y" || node.letter === "s" || node.letter === "a";
  const kind: FormItem["kind"] = options.length ? "dropdown" : isText ? "text" : node.letter === "q" ? "check" : "number";
  const checked = node.letter === "q" ? (readout.itemValue ?? 0) !== 0 : undefined;
  return {
    id: `${node.line}:${node.target.name}`,
    kind,
    depth,
    label: node.title,
    help: node.tooltips,
    name: node.target.name,
    line: node.target.line,
    value: readout.display ?? "",
    itemValue: readout.itemValue,
    number: kind === "number" ? numberInfo(node) : undefined,
    maxLength: node.size,
    options: options.length ? options : undefined,
    checked,
    disabled,
    readOnly: readout.readOnly,
    violation: readout.violation,
    bitLabel: bitLabel(node),
  };
}

function groupItem(node: GroupNode, depth: number, disabled: boolean): FormItem {
  const readout = node.target ? readControl(node) : undefined;
  const inverted = node.inverted;
  const itemValue = readout?.itemValue;
  const checked = readout ? (itemValue === undefined ? !inverted : inverted ? itemValue === 0 : itemValue !== 0) : undefined;
  return {
    id: `${node.line}:${node.target?.name ?? node.letter}`,
    kind: node.letter === "e" ? "enable" : "heading",
    depth,
    label: node.title,
    help: node.tooltips,
    name: node.target?.name ?? "",
    line: node.target?.line,
    value: readout?.display ?? "",
    itemValue,
    number: undefined,
    maxLength: undefined,
    options: undefined,
    checked,
    disabled,
    readOnly: readout?.readOnly,
    violation: readout?.violation,
    bitLabel: bitLabel(node),
  };
}

/** Flatten the annotation tree into the rows a form control needs, with enable state inherited. */
export function buildForm(parsed: ParsedSource, title = ""): FormModel {
  const items: FormItem[] = [];
  const visit = (nodes: Node[], depth: number, disabled: boolean): void => {
    for (const node of nodes) {
      if (node.kind === "text") {
        items.push({ id: `${node.line}:note`, kind: "note", depth, label: node.note, help: [], name: "", line: node.line, value: "", itemValue: undefined, number: undefined, maxLength: undefined, options: undefined, checked: undefined, disabled, readOnly: undefined, violation: undefined, bitLabel: undefined });
        continue;
      }
      if (node.kind === "group") {
        const item = groupItem(node, depth, disabled);
        items.push(item);
        visit(node.children, item.kind === "enable" ? depth + 1 : depth, disabled || item.checked === false);
        continue;
      }
      items.push(controlItem(node, depth, disabled));
    }
  };
  visit(parsed.nodes, 0, false);
  return { title, items, diagnostics: parsed.diagnostics };
}

const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SKINS: Record<"uvision" | "vscode", string> = {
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
};

function rowHtml(item: FormItem): string {
  const pad = item.depth * 18;
  const help = item.help.length ? `<div class="help" style="padding-left:${pad}px">${item.help.map(escape).join("<br>")}</div>` : "";
  const bad = item.violation ? `<div class="bad" style="padding-left:${pad}px">${escape(item.violation)}</div>` : "";
  if (item.kind === "note") return `<div class="row note" style="padding-left:${pad}px"><span class="label">${escape(item.label)}</span></div>`;
  if (item.kind === "heading") return `<div class="row heading" style="padding-left:${pad}px"><span class="label">${escape(item.label)}</span></div>${help}`;

  const bits = item.bitLabel ? ` <span class="ro">${escape(item.bitLabel)}</span>` : "";
  let ctrl = "";
  if (item.checked !== undefined) {
    ctrl = `<input type="checkbox" ${item.checked ? "checked" : ""} ${item.disabled || item.readOnly ? "disabled" : ""}>`;
  } else if (item.options) {
    const opts = item.options.map((o) => `<option ${o.selected ? "selected" : ""}>${escape(o.text)}</option>`).join("");
    ctrl = `<select ${item.disabled || item.readOnly ? "disabled" : ""}>${opts}</select>`;
  } else if (item.kind === "text") {
    ctrl = `<input type="text" value="${escape(item.value)}" ${item.maxLength ? `maxlength="${item.maxLength}"` : ""} size="24" ${item.disabled || item.readOnly ? "disabled" : ""}>`;
  } else {
    const n = item.number;
    ctrl = `<input type="number" value="${escape(item.value)}" ${n?.min !== undefined ? `min="${n.min}"` : ""} ${n?.max !== undefined ? `max="${n.max}"` : ""} ${n?.step ? `step="${n.step}"` : ""} style="width:110px" ${item.disabled || item.readOnly ? "disabled" : ""}>`;
  }
  const why = item.readOnly && item.disabled === false ? `<span class="ro" title="${escape(item.readOnly)}">locked</span>` : "";
  const scaleHint = item.number?.scale ? `<span class="ro">/ ${escape(item.number.scale)}</span>` : "";
  return `<div class="row" style="padding-left:${pad}px"><span class="label">${escape(item.label)}${bits}${item.readOnly ? ` <span class="ro">(${escape(item.readOnly)})</span>` : ""}</span><span class="ctrl">${ctrl}${scaleHint}${why}</span></div>${help}${bad}`;
}

/** Standalone HTML for the same markup the webview uses, so the preview is the product. */
export function renderFormHtml(model: FormModel, opts: { variant?: "uvision" | "vscode"; subtitle?: string } = {}): string {
  const variant = opts.variant ?? "vscode";
  const rows = model.items.map(rowHtml).join("\n");
  const locked = model.items.filter((i) => i.readOnly && i.kind !== "note" && i.kind !== "heading").length;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${escape(model.title)}</title>
<style>${SKINS[variant]}</style></head>
<body><div class="wrap">
<div class="head"><h1>${escape(model.title)}</h1><div class="sub">${escape(opts.subtitle ?? "")} · ${model.items.length} items · ${locked} locked</div></div>
<div class="body">
${rows}
</div>
<div class="foot"><button class="ghost">Revert</button><button>Apply 0 changes</button></div>
</div></body></html>`;
}
