import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { parseSource, walk } from "../src/index.ts";

const LIST = new URL("../../../tools/.tmp/corpus.txt", import.meta.url);

test("every annotated header in the local Keil pack corpus parses", async (t) => {
  if (!existsSync(LIST)) {
    t.skip("no corpus list; regenerate with tools/corpus_list.sh");
    return;
  }
  const files = readFileSync(LIST, "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  assert.ok(files.length > 1000, `expected a corpus of annotated files, found ${files.length}`);

  let bound = 0;
  let controls = 0;
  let failures = 0;
  let spanErrors = 0;
  for (const file of files) {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
    } catch {
      text = new TextDecoder("gbk").decode(readFileSync(file));
    }
    const r = parseSource(text);
    if (!r.region) failures++;
    walk(r.nodes, (node) => {
      if (node.kind !== "control") return;
      controls++;
      if (node.target.kind === "unbound") return;
      bound++;
      const { line, endLine, valueStart, valueEnd, valueRaw } = node.target;
      if (node.target.kind !== "define" || line === undefined || endLine !== line) return;
      const lineText = r.lines[line] as string;
      if (lineText.slice(valueStart, valueEnd) !== valueRaw) spanErrors++;
    });
  }
  assert.equal(spanErrors, 0, "every single-line define target must expose a value span that re-slices to its value");
  assert.equal(failures, 0, "every corpus file must contain a wizard region");
  assert.ok(controls > 50000, `expected a large control count, got ${controls}`);
  assert.ok(bound / controls > 0.97, `only ${bound}/${controls} controls bound to a code symbol`);
});
