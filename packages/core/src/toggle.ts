import type { FileEdit } from "./edit.ts";
import type { GroupNode, ParsedSource } from "./types.ts";

/**
 * `<c>` / `<!c>` hold no value: they comment or uncomment the code lines between the
 * annotation and `</c>`, so the block is a range of physical lines rather than a span.
 */
export interface ToggleBlock {
  from: number;
  to: number;
  /** The lines the toggle touches. Annotation lines inside the range stay intact. */
  lines: number[];
}

/**
 * `//` goes at the first character of the line, which for an indented line is after its
 * indent. A blank line has no such character, so the marker lands at its end.
 */
function markerColumn(line: string): number {
  const found = line.search(/\S/);
  return found < 0 ? line.length : found;
}

function isCommented(line: string): boolean {
  const at = markerColumn(line);
  return at < line.length && line.startsWith("//", at);
}

export function toggleBlock(parsed: ParsedSource, node: GroupNode): ToggleBlock | { error: string } {
  if (node.endLine === undefined) return { error: "the code toggle has no </c>, so its line range is unknown" };
  // The skip value counts lines here, not values: that is how `<c1>` steps past its own `<i>` line.
  const from = node.line + 1 + (node.skip ?? 0);
  const to = node.endLine - 1;
  if (to < from) return { error: `the code toggle covers no lines: its range starts on line ${from + 1}, past the </c> on line ${node.endLine + 1}` };
  const annotated = new Set(parsed.annotations.map((a) => a.line));
  const lines: number[] = [];
  for (let i = from; i <= to; i++) if (!annotated.has(i)) lines.push(i);
  if (!lines.length) return { error: "the code toggle covers only annotation lines" };
  return { from, to, lines };
}

export interface ToggleReadout {
  lines: number[];
  /** What the checkbox shows: for `<c>` the code is live, for `<!c>` it is commented. */
  checked: boolean;
  /** Half-commented blocks are what uVision paints red; the write still converges on one state. */
  mixed: string | undefined;
}

export function readToggle(parsed: ParsedSource, node: GroupNode): ToggleReadout | { error: string } {
  const block = toggleBlock(parsed, node);
  if ("error" in block) return block;
  const commented = block.lines.filter((i) => isCommented(parsed.lines[i] as string)).length;
  const allCommented = commented === block.lines.length;
  const allLive = commented === 0;
  return {
    lines: block.lines,
    checked: node.inverted ? allCommented : allLive,
    mixed: allLive || allCommented ? undefined : `${commented} of ${block.lines.length} lines in the block are commented`,
  };
}

/** Comment or uncomment every line of the block. `live` is the checkbox state with `!` applied. */
export function editToggle(parsed: ParsedSource, node: GroupNode, live: boolean): FileEdit[] | { error: string } {
  const block = toggleBlock(parsed, node);
  if ("error" in block) return block;
  const edits: FileEdit[] = [];
  for (const line of block.lines) {
    const text = parsed.lines[line] as string;
    const at = markerColumn(text);
    if (isCommented(text) === !live) continue;
    edits.push(
      live
        ? { line, start: at, end: at + 2, original: "//", text: "", name: node.title, title: node.title, note: undefined }
        : { line, start: at, end: at, original: "", text: "//", name: node.title, title: node.title, note: undefined },
    );
  }
  return edits;
}
