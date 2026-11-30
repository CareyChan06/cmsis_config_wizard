export type * from "./types.ts";
export { END_MARKER, parseSource, splitLines, START_MARKER } from "./model.ts";
export { isAnnotationLine, parseModifier, parseTag, tokenize } from "./annotation.ts";
export { scanSymbols } from "./binding.ts";

export function walk(nodes: import("./types.ts").Node[], visit: (node: import("./types.ts").Node, depth: number) => void, depth = 0): void {
  for (const node of nodes) {
    visit(node, depth);
    if (node.kind === "group") walk(node.children, visit, depth + 1);
  }
}
