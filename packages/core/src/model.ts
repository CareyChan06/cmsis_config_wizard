import { commentTexts, parseModifier, parseTag, tokenize } from "./annotation.ts";
import { bindByOffset, toTarget } from "./binding.ts";
import type { Annotation, ControlNode, Diagnostic, GroupNode, Modifier, Node, ParsedSource, Region, Tag, TextNode } from "./types.ts";

export const START_MARKER = "<<< Use Configuration Wizard in Context Menu >>>";
export const END_MARKER = "<<< end of configuration section >>>";
const MARKER_SCAN_LIMIT = 100;

export function splitLines(text: string): { lines: string[]; eols: string[] } {
  const lines: string[] = [];
  const eols: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") {
      const cr = i > 0 && text[i - 1] === "\r";
      lines.push(text.slice(start, cr ? i - 1 : i));
      eols.push(cr ? "\r\n" : "\n");
      start = i + 1;
    }
  }
  lines.push(text.slice(start));
  eols.push("");
  return { lines, eols };
}

function findRegion(lines: string[], diagnostics: Diagnostic[]): Region | undefined {
  let markerLine = -1;
  for (let i = 0; i < lines.length; i++) {
    if ((lines[i] ?? "").includes(START_MARKER)) {
      markerLine = i;
      break;
    }
  }
  if (markerLine < 0) return undefined;
  if (markerLine >= MARKER_SCAN_LIMIT) {
    diagnostics.push({
      severity: "warning",
      code: "late-marker",
      line: markerLine,
      message: `wizard marker is on line ${markerLine + 1}; uVision only honours markers within the first ${MARKER_SCAN_LIMIT} lines`,
    });
  }
  let endLine: number | undefined;
  for (let i = markerLine + 1; i < lines.length; i++) {
    if ((lines[i] ?? "").includes(END_MARKER)) {
      endLine = i;
      break;
    }
  }
  return { markerLine, start: markerLine, end: endLine ?? lines.length - 1, endLine };
}

type Sink = "title" | "tooltip" | "note" | "default";

export function parseSource(text: string): ParsedSource {
  const diagnostics: Diagnostic[] = [];
  const bom = text.charCodeAt(0) === 0xfeff;
  const body = bom ? text.slice(1) : text;
  const unreadable = (body.match(/\uFFFD/g) ?? []).length;
  const encoding: ParsedSource["encoding"] = unreadable ? "bad-decode" : bom ? "utf-8-bom" : "utf-8";
  const { lines, eols } = splitLines(body);
  const region = findRegion(lines, diagnostics);
  const nodes: Node[] = [];
  const annotations: Annotation[] = [];
  if (!region) {
    return { lines, eols, bom, encoding, region, nodes, annotations, diagnostics };
  }
  // A replacement character means the caller decoded the file with the wrong codec: the byte behind it is
  // gone, so every column on that line — and every line after it — may be off by one.
  if (unreadable) {
    diagnostics.push({
      severity: "warning",
      code: "bad-decode",
      line: region.markerLine,
      message: `the text holds ${unreadable} character${unreadable === 1 ? "" : "s"} the decoder could not read, so this file is not UTF-8`,
    });
  }

  const stack: GroupNode[] = [];
  let owner: GroupNode | ControlNode | undefined;
  let noteTarget: TextNode | undefined;
  let pendingEnum: Extract<Modifier, { kind: "enum" }> | undefined;
  let sink: Sink = "title";
  let dropText = false;

  const children = (): Node[] => (stack.length ? (stack[stack.length - 1] as GroupNode).children : nodes);

  const writeText = (piece: string): void => {
    const trimmed = piece.trim();
    if (pendingEnum) {
      pendingEnum.text += piece;
      return;
    }
    if (!trimmed || dropText) return;
    if (sink === "note" && noteTarget) {
      noteTarget.note += (noteTarget.note ? "\n" : "") + trimmed;
      return;
    }
    if (!owner) return;
    if (sink === "tooltip") {
      owner.tooltips.push(trimmed);
      return;
    }
    if (sink === "default") {
      owner.defaultValue = trimmed;
      return;
    }
    owner.title += (owner.title ? " " : "") + trimmed;
  };

  const firstLine = region.markerLine + 1;
  const lastLine = region.endLine !== undefined ? region.endLine - 1 : region.end;

  const bind = (tag: Tag, line: number) => {
    const { symbol, stop } = bindByOffset(lines, line + 1, lastLine + 1, tag.skip ?? 0, tag.identifier);
    return toTarget(symbol, lines, stop);
  };

  const openGroup = (tag: Tag, line: number, column: number): void => {
    const group: GroupNode = {
      kind: "group",
      letter: tag.letter as "h" | "e" | "c",
      inverted: tag.inverted,
      skip: tag.skip,
      bit: tag.bit,
      bitFrom: tag.bitFrom,
      bitTo: tag.bitTo,
      title: "",
      tooltips: [],
      defaultValue: undefined,
      line,
      column,
      endLine: undefined,
      target: tag.letter === "e" ? bind(tag, line) : undefined,
      children: [],
    };
    if (tag.letter === "e" && group.target?.kind === "unbound") {
      diagnostics.push({ severity: "warning", code: "unbound", line, message: `${tag.raw} has no code symbol to modify` });
    }
    // The spec says a code toggle must not be nested: the inner range is already commented by the outer one.
    if (tag.letter === "c" && stack.some((g) => g.letter === "c")) {
      diagnostics.push({ severity: "warning", code: "nested-code-toggle", line, message: `${tag.raw} nests inside another code toggle` });
    }
    children().push(group);
    stack.push(group);
    owner = group;
  };

  const openControl = (tag: Tag, line: number, column: number): void => {
    const control: ControlNode = {
      kind: "control",
      letter: tag.letter as "q" | "o" | "s" | "a" | "y",
      bit: tag.bit,
      bitFrom: tag.bitFrom,
      bitTo: tag.bitTo,
      size: tag.size,
      inverted: tag.inverted,
      title: "",
      tooltips: [],
      modifiers: [],
      defaultValue: undefined,
      line,
      column,
      target: bind(tag, line),
    };
    if (control.target.kind === "unbound") {
      diagnostics.push({ severity: "warning", code: "unbound", line, message: `${tag.raw} has no code symbol to modify` });
    }
    children().push(control);
    owner = control;
  };

  const closeGroup = (tag: Tag, line: number): void => {
    const top = stack[stack.length - 1];
    if (!top) {
      diagnostics.push({ severity: "info", code: "stray-close", line, message: `${tag.raw} closes nothing` });
      return;
    }
    if (top.letter !== tag.letter) {
      diagnostics.push({ severity: "info", code: "mismatched-close", line, message: `${tag.raw} closes a ${top.letter} block` });
    }
    top.endLine = line;
    stack.pop();
    owner = stack[stack.length - 1];
  };

  // The scan starts at the top of the file because a block comment may already be open at the marker line.
  const comments = commentTexts(lines, 0, lastLine + 1);

  for (let i = firstLine; i <= lastLine; i++) {
    const content = comments[i];
    if (content === undefined || !content.includes("<")) continue;
    const { tokens, gaps } = tokenize(content);
    sink = pendingEnum ? sink : "title";
    dropText = false;

    for (let g = 0; g < gaps.length; g++) {
      writeText((gaps[g] as { text: string }).text);
      const token = tokens[g];
      if (!token) break;

      const tag = parseTag(token.inner);
      if (tag) {
        annotations.push({ tag, text: content.slice(token.start), modifiers: [], line: i, codeLine: undefined });
        pendingEnum = undefined;
        dropText = false;
        if (tag.closing) {
          closeGroup(tag, i);
          dropText = true;
          continue;
        }
        switch (tag.letter) {
          case "h":
          case "e":
          case "c":
            openGroup(tag, i, token.start);
            sink = "title";
            break;
          case "q":
          case "o":
          case "s":
          case "a":
          case "y":
            openControl(tag, i, token.start);
            sink = "title";
            break;
          case "i":
            sink = "tooltip";
            break;
          case "d":
            sink = "default";
            break;
          case "n": {
            const note: TextNode = { kind: "text", note: "", line: i };
            children().push(note);
            noteTarget = note;
            sink = "note";
            break;
          }
        }
        continue;
      }

      const mod = parseModifier(token.inner, token.raw);
      if (mod) {
        dropText = false;
        if (owner && owner.kind === "control") owner.modifiers.push(mod);
        if (mod.kind === "enum") {
          pendingEnum = mod;
          sink = "title";
        }
        continue;
      }

      diagnostics.push({
        severity: "info",
        code: "literal-token",
        line: i,
        message: `${token.raw} is not an annotation item or modifier, kept as literal text`,
      });
      pendingEnum = undefined;
      writeText(token.raw);
    }
  }

  for (const group of stack) {
    diagnostics.push({ severity: "warning", code: "unclosed-block", line: group.line, message: `${group.letter} block opened here is never closed` });
  }

  return { lines, eols, bom, encoding, region, nodes, annotations, diagnostics };
}
