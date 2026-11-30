import type { ControlNode, GroupNode, Modifier, Node } from "./types.ts";
import { formatInteger, parseLiteral, parseNumber, type IntegerSyntax, type Literal } from "./values.ts";

export interface FieldSpec {
  from: number;
  width: number;
}

export interface ControlReadout {
  /** The value as the user thinks about it: scaled, field-extracted, never reformatted. */
  displayNumber: number | undefined;
  name: string;
  literal: Literal;
  codeValue: number | undefined;
  itemValue: number | undefined;
  display: string;
  enumText: string | undefined;
  violation: string | undefined;
  readOnly: string | undefined;
  field: FieldSpec | undefined;
}

export interface WritePlan {
  raw: string;
  codeValue: number | undefined;
  lossy: string | undefined;
}

const MODIFIERS = (node: Node): Modifier[] => (node.kind === "control" ? node.modifiers : []);

export function fieldOf(node: ControlNode | GroupNode): FieldSpec | undefined {
  if (node.bit !== undefined) return { from: node.bit, width: 1 };
  if (node.bitFrom !== undefined && node.bitTo !== undefined) return { from: node.bitFrom, width: node.bitTo - node.bitFrom + 1 };
  return undefined;
}

// Arithmetic, not bitwise: wizard macros routinely exceed 2**31 and JS bitwise
// operators truncate to 32 bits, which would silently drop the top address bits.
export function fieldValue(value: number, field: FieldSpec): number {
  return Math.floor(value / 2 ** field.from) % 2 ** field.width;
}

export function withFieldValue(value: number, field: FieldSpec, next: number): number {
  const span = 2 ** field.width;
  const power = 2 ** field.from;
  const cleared = value - fieldValue(value, field) * power;
  return cleared + (((next % span) + span) % span) * power;
}



export function scaleModifier(node: Node): Extract<Modifier, { kind: "scale" }> | undefined {
  return MODIFIERS(node).find((m): m is Extract<Modifier, { kind: "scale" }> => m.kind === "scale");
}

export function rangeModifier(node: Node): Extract<Modifier, { kind: "range" }> | undefined {
  return MODIFIERS(node).find((m): m is Extract<Modifier, { kind: "range" }> => m.kind === "range");
}

export function formatModifier(node: Node): Extract<Modifier, { kind: "format" }> | undefined {
  return MODIFIERS(node).find((m): m is Extract<Modifier, { kind: "format" }> => m.kind === "format");
}

export function enums(node: Node): Extract<Modifier, { kind: "enum" }>[] {
  return MODIFIERS(node).filter((m): m is Extract<Modifier, { kind: "enum" }> => m.kind === "enum");
}

/** Display value shown by the wizard, given what is written in the code. */
export function toDisplay(codeValue: number, scale: Extract<Modifier, { kind: "scale" }> | undefined): number {
  if (!scale) return codeValue;
  switch (scale.op) {
    case "/":
      return codeValue * scale.operand;
    case "*":
      return codeValue / scale.operand;
    case "+":
      return codeValue - scale.operand;
    case "-":
      return codeValue + scale.operand;
  }
}

/** Code value written for a display value, reporting rounding loss. */
export function fromDisplay(display: number, scale: Extract<Modifier, { kind: "scale" }> | undefined): { code: number; lossy: string | undefined } {
  if (!scale) return { code: display, lossy: undefined };
  let code: number;
  switch (scale.op) {
    case "/":
      code = display / scale.operand;
      break;
    case "*":
      code = display * scale.operand;
      break;
    case "+":
      code = display + scale.operand;
      break;
    case "-":
      code = display - scale.operand;
      break;
  }
  const truncated = Math.trunc(code);
  const lossy = truncated !== code ? `${display} scaled by ${scale.op}${scale.operand} is ${code}, stored as ${truncated}` : undefined;
  return { code: truncated, lossy };
}

export function matchEnum(node: Node, itemValue: number | undefined, rawValue: string | undefined): Extract<Modifier, { kind: "enum" }> | undefined {
  return enums(node).find((option) => {
    const numeric = parseNumber(option.value);
    if (numeric && itemValue !== undefined) return numeric.value === itemValue;
    return rawValue !== undefined && option.value === rawValue;
  });
}

export function rangeViolation(node: Node, display: number | undefined): string | undefined {
  const range = rangeModifier(node);
  if (!range || display === undefined || !Number.isFinite(display)) return undefined;
  if (display < range.min.value || display > range.max.value) {
    return `${display} is outside the range ${range.min.raw}..${range.max.raw}`;
  }
  const step = range.step?.value;
  if (step && (display - range.min.value) % step !== 0) {
    return `${display} does not follow the step of ${range.step?.raw}`;
  }
  return undefined;
}

function render(node: Node, value: number, literal: Literal, bitWidth: number, isField: boolean): string {
  const format = formatModifier(node);
  if (format) {
    const magnitude = Math.abs(value);
    const sign = value < 0 ? "-" : "";
    switch (format.base) {
      case "h":
        return `${sign}0x${magnitude.toString(16).padStart(Math.ceil(bitWidth / 4), "0")}`;
      case "o":
        return `${sign}0${magnitude.toString(8)}`;
      case "b":
        return `${sign}0b${magnitude.toString(2).padStart(bitWidth, "0")}`;
      default:
        return String(value);
    }
  }
  // A bit or bit-field control shows the field value, not the whole macro padded
  // to the literal's digit width.
  if (isField || literal.kind !== "integer") return String(value);
  return formatInteger(value, literal.syntax);
}

export function readControl(node: ControlNode | GroupNode): ControlReadout {
  const name = node.target?.name ?? "";
  const rawValue = node.target?.valueRaw;
  if (node.target?.readOnlyReason || rawValue === undefined || !node.target) {
    return {
      name,
      literal: { kind: "expression", raw: rawValue ?? "", reason: node.target?.readOnlyReason ?? "no value" },
      codeValue: undefined,
      itemValue: undefined,
      displayNumber: undefined,
      display: rawValue ?? "",
      enumText: undefined,
      violation: undefined,
      readOnly: node.target?.readOnlyReason ?? "no value",
      field: fieldOf(node),
    };
  }

  const literal = parseLiteral(rawValue);
  const field = fieldOf(node);

  if (literal.kind === "string") {
    return { name, literal, codeValue: undefined, itemValue: undefined, displayNumber: undefined, display: literal.value, enumText: undefined, violation: undefined, readOnly: undefined, field };
  }

  if (literal.kind !== "integer") {
    const option = matchEnum(node, undefined, literal.raw);
    const writable = node.letter === "y" || option !== undefined;
    return {
      name,
      literal,
      codeValue: undefined,
      itemValue: undefined,
      displayNumber: undefined,
      display: option ? option.text.trim() || option.value : literal.raw,
      enumText: option ? option.text.trim() || option.value : undefined,
      violation: undefined,
      readOnly: writable ? undefined : literal.kind === "expression" ? literal.reason : `cannot edit a ${literal.kind} value from the wizard`,
      field,
    };
  }

  const scale = scaleModifier(node);
  const itemValue = field ? fieldValue(literal.value, field) : literal.value;
  // The scale sits on top of the field: `<o.2..4> <1-8><#-1>` stores 2 and shows 3,
  // which is the inverse of what planWrite does to a typed value.
  const displayValue = toDisplay(itemValue, scale);
  const option = matchEnum(node, itemValue, literal.raw);
  const width = field ? field.width : Math.max(literal.syntax.digits.length * (literal.syntax.base === 16 ? 4 : literal.syntax.base === 2 ? 1 : 3.32), 1);

  return {
    name,
    literal,
    codeValue: literal.value,
    itemValue,
    displayNumber: displayValue,
    display: option ? option.text.trim() || option.value : render(node, displayValue, literal, width, field !== undefined),
    enumText: option?.text.trim() || option?.value,
    violation: rangeViolation(node, displayValue),
    readOnly: undefined,
    field,
  };
}

/**
 * Compute the literal text a control's value would be rewritten to, keeping the
 * original base, digit width, zero padding and integer suffix.
 */
export function planWrite(node: ControlNode | GroupNode, currentRaw: string, newValue: number | string): WritePlan {
  const literal = parseLiteral(currentRaw);

  if (typeof newValue === "string") {
    if (literal.kind === "string") {
      const quoted = `"${newValue.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
      return { raw: `${literal.prefix}${quoted}`, codeValue: undefined, lossy: undefined };
    }
    return { raw: newValue, codeValue: undefined, lossy: undefined };
  }

  if (literal.kind !== "integer") {
    return { raw: String(newValue), codeValue: undefined, lossy: `rewriting a ${literal.kind} literal as a number` };
  }

  const scale = scaleModifier(node);
  const field = fieldOf(node);
  const { code: scaledCode, lossy } = fromDisplay(newValue, scale);
  const code = field ? withFieldValue(literal.value, field, scaledCode) : scaledCode;
  return { raw: formatInteger(code, literal.syntax), codeValue: code, lossy };
}

/** An enum option written back: identifiers are written verbatim, numbers keep the original syntax. */
export function planEnumWrite(node: ControlNode | GroupNode, option: Extract<Modifier, { kind: "enum" }>, currentRaw = node.target?.valueRaw ?? ""): WritePlan {
  const literal = parseLiteral(currentRaw);
  const numeric = parseNumber(option.value);
  if (!numeric) return { raw: option.value, codeValue: undefined, lossy: undefined };
  if (literal.kind !== "integer") return { raw: option.value, codeValue: numeric.value, lossy: undefined };
  const field = fieldOf(node);
  const code = field ? withFieldValue(literal.value, field, numeric.value) : numeric.value;
  return { raw: formatInteger(code, literal.syntax), codeValue: code, lossy: undefined };
}
