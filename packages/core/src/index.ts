export type * from "./types.ts";
export { END_MARKER, parseSource, splitLines, START_MARKER } from "./model.ts";
export { commentTexts, parseModifier, parseTag, readComment, tokenize } from "./annotation.ts";
export { scanSymbols } from "./binding.ts";
export { formatInteger, parseLiteral, parseNumber } from "./values.ts";
export type { IntegerSyntax, Literal } from "./values.ts";
export { buildForm, explain, nodeIndex, planChanges, renderFormHtml } from "./form.ts";
export { noteText, pickLocale, say, UI } from "./i18n.ts";
export type { Locale, Strings } from "./i18n.ts";
export type { ChangePlan, EchoMode, FormChange, FormItem, FormModel, FormNumber, FormOption, Skin } from "./form.ts";
export {
  enums,
  fieldOf,
  formatModifier,
  rangeModifier,
  scaleModifier,
  fieldValue,
  fromDisplay,
  matchEnum,
  planEnumWrite,
  planWrite,
  rangeViolation,
  readControl,
  toDisplay,
  withFieldValue,
} from "./accessor.ts";
export type { ControlReadout, FieldSpec, WritePlan } from "./accessor.ts";
export { applyEdits, checkEdit, editOption, editValue, editWrites, previewEdits, valueSpanKey } from "./edit.ts";
export type { EditFailure, EditPreviewLine, EditPreviewSpan, FileEdit, WriteIntent } from "./edit.ts";
export { editToggle, readToggle } from "./toggle.ts";
export type { ToggleReadout } from "./toggle.ts";

export function walk(nodes: import("./types.ts").Node[], visit: (node: import("./types.ts").Node, depth: number) => void, depth = 0): void {
  for (const node of nodes) {
    visit(node, depth);
    if (node.kind === "group") walk(node.children, visit, depth + 1);
  }
}
