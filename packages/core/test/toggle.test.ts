import assert from "node:assert/strict";
import test from "node:test";

import { applyEdits, buildForm, editToggle, parseSource, planChanges, readToggle, renderFormHtml, walk } from "../src/index.ts";
import type { GroupNode, ParsedSource, ToggleReadout } from "../src/index.ts";

const MARKER = "// <<< Use Configuration Wizard in Context Menu >>>";
const END = "// <<< end of configuration section >>>";

function toggle(parsed: ParsedSource, title: string): GroupNode {
  let hit: GroupNode | undefined;
  walk(parsed.nodes, (node) => {
    if (node.kind === "group" && node.letter === "c" && node.title === title) hit = node;
  });
  assert.ok(hit, `no code toggle titled ${title}`);
  return hit;
}

function read(parsed: ParsedSource, title: string): ToggleReadout {
  const out = readToggle(parsed, toggle(parsed, title));
  if ("error" in out) assert.fail(`refused: ${out.error}`);
  return out;
}

/** The file as it reads once the box has been set to `live`. */
function setLive(lines: string[], title: string, live: boolean): string {
  const parsed = parseSource(lines.join("\n"));
  const edits = editToggle(parsed, toggle(parsed, title), live);
  if ("error" in edits) assert.fail(`refused: ${edits.error}`);
  return applyEdits(parsed, edits);
}

const BLOCK = [MARKER, "// <c1>Return frame is SKIPPED", "// <i> When a frame is skipped.", "#define SKIP_ME 1", "// </c>", END];

test("a live block reads as checked and a commented one as unchecked", () => {
  assert.equal(read(parseSource(BLOCK.join("\n")), "Return frame is SKIPPED").checked, true);

  const off = BLOCK.map((l) => (l === "#define SKIP_ME 1" ? `//${l}` : l));
  const readout = read(parseSource(off.join("\n")), "Return frame is SKIPPED");
  assert.equal(readout.checked, false);
  assert.equal(readout.mixed, undefined);
});

test("the skip of a code toggle counts lines, which is how it steps past its own description", () => {
  assert.deepEqual(read(parseSource(BLOCK.join("\n")), "Return frame is SKIPPED").lines, [3]);

  const deeper = [MARKER, "// <c2>Block", "a();", "b();", "c();", "// </c>", END];
  assert.deepEqual(read(parseSource(deeper.join("\n")), "Block").lines, [4], "the range starts two lines below the annotation");
});

test("annotation lines inside the range are never commented over", () => {
  assert.equal(
    setLive(BLOCK, "Return frame is SKIPPED", false),
    BLOCK.map((l) => (l === "#define SKIP_ME 1" ? `//${l}` : l)).join("\n"),
  );
});

test("commenting puts the slashes at the first character, indentation and all", () => {
  const source = [MARKER, "// <c>Body", "    init_trace();", "body();", "", "// </c>", END];
  const after = setLive(source, "Body", false);
  assert.equal(after, [MARKER, "// <c>Body", "    //init_trace();", "//body();", "//", "// </c>", END].join("\n"));
  assert.equal(setLive(after.split("\n"), "Body", true), source.join("\n"), "and taking them off again gives the file back");
});

test("<!c> means the box is checked when the code is commented out", () => {
  const commented = [MARKER, "// <!c>Workaround", "//foo();", "// </c>", END];
  assert.equal(read(parseSource(commented.join("\n")), "Workaround").checked, true);
  assert.equal(setLive(commented, "Workaround", true), [MARKER, "// <!c>Workaround", "foo();", "// </c>", END].join("\n"), "unchecking it puts the code back");

  const parsed = parseSource(commented.join("\n"));
  const row = buildForm(parsed).items.find((i) => i.label === "Workaround");
  const plan = planChanges(parsed, [{ id: row?.id as string, value: false }]);
  assert.equal(applyEdits(parsed, plan.edits), [MARKER, "// <!c>Workaround", "foo();", "// </c>", END].join("\n"), "the checkbox is inverted on the way back out");
});

test("a half-commented block is reported as inconsistent, then converged on one state", () => {
  const source = [MARKER, "// <c>Pair", "a();", "//b();", "// </c>", END];
  const readout = read(parseSource(source.join("\n")), "Pair");
  assert.equal(readout.mixed, "1 of 2 lines in the block are commented");
  assert.equal(buildForm(parseSource(source.join("\n"))).items.find((i) => i.label === "Pair")?.violation, readout.mixed, "the row shows it where a range violation shows");
  assert.equal(setLive(source, "Pair", false), [MARKER, "// <c>Pair", "//a();", "//b();", "// </c>", END].join("\n"));
});

test("a toggle with nothing to comment is locked with the reason", () => {
  const unclosed = parseSource([MARKER, "// <c>Gone", "a();"].join("\n"));
  const row = buildForm(unclosed).items.find((i) => i.label === "Gone");
  assert.equal(row?.kind, "enable");
  assert.match(row?.readOnly as string, /no <\/c>/);
  assert.ok(unclosed.diagnostics.some((d) => d.code === "unclosed-block"));

  const past = parseSource([MARKER, "// <c2>Gone", "a();", "b();", "// </c>", END].join("\n"));
  assert.match(buildForm(past).items.find((i) => i.label === "Gone")?.readOnly as string, /covers no lines/);
});

test("a code toggle nested in another is called out", () => {
  const parsed = parseSource([MARKER, "// <c>Outer", "a();", "// <c>Inner", "b();", "// </c>", "// </c>", END].join("\n"));
  assert.ok(parsed.diagnostics.some((d) => d.code === "nested-code-toggle" && d.line === 3));
});

test("toggling from the form writes the block in one apply", () => {
  const source = [MARKER, "// <h>Logs", "// <c1>Frame skipped", "// <i> note", "#define SKIP_ME 1", "// </c>", "// </h>", END];
  const parsed = parseSource(source.join("\n"));
  const row = buildForm(parsed).items.find((i) => i.label === "Frame skipped");
  assert.equal(row?.kind, "enable", "the row is a checkbox, not a heading");
  const plan = planChanges(parsed, [{ id: row?.id as string, value: false }]);
  assert.deepEqual(plan.rejected, []);
  assert.equal(plan.edits.length, 1);
  assert.equal(plan.edits[0]?.title, "Frame skipped");
  assert.equal(applyEdits(parsed, plan.edits), source.map((l) => (l === "#define SKIP_ME 1" ? `//${l}` : l)).join("\n"));
});

test("a code toggle gates the rows nested under it, the way <e> does", () => {
  const parsed = parseSource([MARKER, "// <c>Off", "// <i> note", "#define A 1", "// <o>Level <0-9>", "#define LEVEL 3", "// </c>", END].join("\n"));
  const items = buildForm(parsed).items;
  const box = items.find((i) => i.label === "Off");
  const level = items.find((i) => i.label === "Level");
  assert.equal(box?.checked, true, "a live block reads as checked");
  assert.deepEqual(level?.parents, [box?.id]);
  assert.equal(level?.disabled, false);
  assert.ok(renderFormHtml(buildForm(parsed), { interactive: true }).includes(`data-parents="${box?.id}"`), "so the panel can grey the rows when the box goes off");
});
