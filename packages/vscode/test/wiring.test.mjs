import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const Module = require("node:module");

const MARKER = "// <<< Use Configuration Wizard in Context Menu >>>";
const END = "// <<< end of configuration section >>>";
const SOURCE = [MARKER, "// <q>Flag", "#define FLAG 1", "// <o>Stack <0-1024>", "#define STACK     0x0400U", END].join("\n");

class Range {
  constructor(line, start, endLine, end) {
    this.line = line;
    this.start = start;
    this.endLine = endLine;
    this.end = end;
  }
}

class WorkspaceEdit {
  constructor() {
    this.replacements = [];
  }
  replace(uri, range, text) {
    this.replacements.push({ range, text });
  }
}

/** Run the built extension against a stand-in for the VS Code host. */
function withHost({ confirmAccepted = true, confirmCalls = [], rejectCalls = [], saveResult = true, source = SOURCE, language = "zh-cn" } = {}) {
  let current = source;
  const calls = { applied: [], status: [], info: [], error: [], saved: 0, html: "", messageHandler: null, panels: [], revealed: 0 };
  const document = {
    uri: { toString: () => "file:///tmp/wired.h" },
    fileName: "/tmp/wired.h",
    getText: () => current,
    save: async () => {
      calls.saved++;
      return saveResult;
    },
  };

  const vscode = {
    env: { language },
    ViewColumn: { Active: -1 },
    Range,
    WorkspaceEdit,
    Disposable: class {
      dispose() {}
    },
    commands: {
      registerCommand: (name, fn) => {
        calls.commandName = name;
        calls.command = fn;
        return { dispose() {} };
      },
    },
    window: {
      activeTextEditor: { document },
      createWebviewPanel: () => {
        const panel = {
          webview: {
            set html(value) {
              calls.html = value;
            },
            get html() {
              return calls.html;
            },
            onDidReceiveMessage: (handler) => {
              calls.messageHandler = handler;
              return { dispose() {} };
            },
            postMessage: (message) => {
              if (message.command === "rejections") {
                rejectCalls.push(message);
                return true;
              }
              if (message.command !== "confirm") return true;
              confirmCalls.push(message);
              if (confirmAccepted !== "silent") calls.messageHandler({ command: "confirm-answer", id: message.id, accepted: confirmAccepted });
              return true;
            },
          },
          reveal() {
            calls.revealed++;
          },
          onDidDispose: (handler) => {
            panel.disposed = handler;
            return { dispose() {} };
          },
          dispose() {
            calls.disposed = (calls.disposed ?? 0) + 1;
            panel.disposed?.();
          },
        };
        calls.panels.push(panel);
        return panel;
      },
      showInformationMessage: async (message) => calls.info.push(message),
      showErrorMessage: async (message) => calls.error.push(message),
      setStatusBarMessage: (message) => {
        calls.status.push(message);
        return { dispose() {} };
      },
    },
    workspace: {
      openTextDocument: async () => document,
      getConfiguration: () => ({ get: (_key, fallback) => fallback }),
      applyEdit: async (edit) => {
        calls.applied.push(edit);
        return true;
      },
      onDidChangeTextDocument: (handler) => {
        calls.documentChanged = handler;
        return { dispose() {} };
      },
    },
  };

  const original = Module._load;
  Module._load = (request, parent, isMain) => (request === "vscode" ? vscode : original(request, parent, isMain));
  delete require.cache[require.resolve("../dist/extension.js")];
  const extension = require("../dist/extension.js");
  extension.activate({ subscriptions: [], extensionUri: null, extensionPath: "/tmp" });
  Module._load = original;
  return { calls, document, setSource: (text) => (current = text) };
}

function idOf(html, name) {
  const hit = new RegExp(`data-id="([^"]*:${name})"`).exec(html);
  assert.ok(hit, `the rendered form has no row for ${name}`);
  return hit[1];
}

test("the command renders the wizard for the active editor", async () => {
  const { calls } = withHost();
  assert.equal(calls.commandName, "cmsisWizard.open");
  await calls.command();
  assert.match(calls.html, /data-id="1:\d+:FLAG"/);
  assert.match(calls.html, /data-id="3:\d+:STACK"/);
  assert.match(calls.html, /id="apply"/);
  assert.match(calls.html, /\.scrim \{/, "the confirmation dialog styles ship with the form");
  assert.match(calls.html, /command === "confirm"/, "the form listens for the confirmation request");
  assert.match(calls.html, /type="text" data-role="value" value="0x0400U"/, "the number box holds the value exactly as the file writes it");
});

test("a value the core would refuse is said out loud before anyone presses Apply", async () => {
  const rejectCalls = [];
  const { calls } = withHost({ rejectCalls });
  await calls.command();
  await calls.messageHandler({ command: "validate", changes: [{ id: idOf(calls.html, "STACK"), value: "0x1000" }] });

  assert.equal(rejectCalls.length, 1, "the panel gets an answer to its question");
  assert.equal(rejectCalls[0]?.rejected[0]?.id, idOf(calls.html, "STACK"));
  assert.match(String(rejectCalls[0]?.rejected[0]?.reason), /outside the range 0\.\.1024/);
  assert.equal(calls.applied.length, 0, "asking for an opinion writes nothing to the file");
});

test("applying a change rewrites the value span through a workspace edit", async () => {
  const confirmCalls = [];
  const { calls } = withHost({ confirmCalls });
  await calls.command();
  await calls.messageHandler({ command: "apply", changes: [{ id: idOf(calls.html, "STACK"), value: 512 }] });

  assert.equal(confirmCalls.length, 1, "the user is asked in the panel before the file changes");
  const ask = confirmCalls[0];
  assert.equal(ask.count, 1);
  assert.equal(ask.file, "wired.h");
  const row = ask.rows[0];
  assert.equal(row.title, "Stack");
  assert.equal(row.before, "#define STACK     0x0400U");
  assert.equal(row.after, "#define STACK     0x0200U");
  assert.deepEqual(row.spans, [{ start: 18, end: 25, was: "0x0400U", now: "0x0200U" }]);

  const edit = calls.applied[0];
  assert.equal(edit.replacements.length, 1);
  const replacement = edit.replacements[0];
  const lines = SOURCE.split("\n");
  assert.equal(replacement.range.line, 4);
  assert.equal(replacement.range.endLine, 4);
  assert.equal(lines[4].slice(replacement.range.start, replacement.range.end), "0x0400U");
  assert.equal(replacement.text, "0x0200U");
  assert.equal(calls.saved, 1);
  assert.match(calls.status[0] ?? "", /已写回 1 处/);
});

test("a value outside the declared range never reaches the file", async () => {
  const rejectCalls = [];
  const confirmCalls = [];
  const { calls } = withHost({ rejectCalls, confirmCalls });
  await calls.command();
  await calls.messageHandler({ command: "apply", changes: [{ id: idOf(calls.html, "STACK"), value: 9999 }] });
  assert.equal(calls.applied.length, 0);
  assert.equal(calls.saved, 0);
  assert.equal(confirmCalls.length, 0, "a refused value is never offered for confirmation");
  assert.equal(rejectCalls.length, 1, "the refusal goes back to the row it happened to");
  assert.equal(rejectCalls[0]?.rejected[0]?.id, idOf(calls.html, "STACK"));
  assert.match(String(rejectCalls[0]?.rejected[0]?.reason), /outside the range 0\.\.1024/);
  assert.equal(rejectCalls[0]?.rejected[0]?.text, "9999 不在注解允许的 0…1024 里", "and the row says it in Chinese, blaming the typed value not the file");
  assert.equal(calls.error.length, 0, "no toast quoting an internal id");
});

test("an English editor gets an English panel, buttons and refusals alike", async () => {
  const rejectCalls = [];
  const { calls } = withHost({ language: "en", rejectCalls });
  await calls.command();
  assert.match(calls.html, /<html lang="en">/);
  assert.match(calls.html, /<button class="ghost" id="revert">Revert<\/button><button id="apply"/, "the footer stops being bilingual");
  assert.match(calls.html, /items · \d+ read-only</);
  await calls.messageHandler({ command: "validate", changes: [{ id: idOf(calls.html, "STACK"), value: 9999 }] });
  assert.equal(rejectCalls[0]?.rejected[0]?.text, "9999 is outside the 0…1024 the annotation allows", "and a refusal is worded the same way");
});

test("cancelling the confirmation leaves the file alone", async () => {
  const { calls } = withHost({ confirmAccepted: false });
  await calls.command();
  await calls.messageHandler({ command: "apply", changes: [{ id: idOf(calls.html, "FLAG"), value: false }] });
  assert.equal(calls.applied.length, 0);
  assert.equal(calls.saved, 0);
});

test("a file without a wizard region says so instead of opening a panel", async () => {
  const { calls } = withHost({ source: "#define A 1\n" });
  await calls.command();
  assert.equal(calls.html, "", "no webview content was produced");
  assert.match(calls.info[0] ?? "", /没有 Configuration Wizard 区域/);
});

test("editing the file while the confirmation is open drops the write instead of hanging", async () => {
  const { calls, document } = withHost({ confirmAccepted: "silent" });
  await calls.command();
  const pending = calls.messageHandler({ command: "apply", changes: [{ id: idOf(calls.html, "STACK"), value: 512 }] });
  assert.equal(calls.applied.length, 0, "nothing is written while the user is deciding");

  calls.documentChanged({ document });
  await pending;
  assert.equal(calls.applied.length, 0, "the re-render cancelled the confirmation");
  assert.equal(calls.saved, 0);
});

test("opening the wizard twice on one file reveals the same panel instead of stacking another", async () => {
  const { calls } = withHost();
  await calls.command();
  await calls.command();
  assert.equal(calls.panels.length, 1, "one file owns at most one wizard panel");
  assert.equal(calls.revealed, 2);

  calls.panels[0].dispose();
  await calls.command();
  assert.equal(calls.panels.length, 2, "a closed panel is replaced when the command runs again");
});

test("the header refresh button re-reads the file into the same panel without writing", async () => {
  const { calls, setSource } = withHost();
  await calls.command();
  assert.match(calls.html, /id="refresh"/, "the header carries a refresh control");
  assert.match(calls.html, /postMessage\(\{ command: "refresh" \}\)/, "the form asks the extension to re-read");
  assert.match(calls.html, /<div class="head"><div class="hmain"><h1>wired\.h<\/h1><div class="sub" title="\/tmp\/wired\.h">\/tmp<\/div><\/div><div class="hcount">2 项 · 0 项只读<\/div>/, "the header says what, where, and how many, in that order, without repeating the name");

  setSource(SOURCE.replace(END, "// <q>Extra\n#define EXTRA 0\n" + END));
  await calls.messageHandler({ command: "refresh" });

  assert.match(calls.html, /<div class="hcount">3 项 · 0 项只读<\/div>/, "the re-rendered form sees the new row");
  assert.equal(calls.panels.length, 1, "the panel is re-rendered, not replaced");
  assert.equal(calls.applied.length, 0, "refreshing never writes to the file");
  assert.equal(calls.saved, 0);
});

test("a save that the editor refuses is reported instead of claimed as written", async () => {
  const { calls } = withHost({ saveResult: false });
  await calls.command();
  await calls.messageHandler({ command: "apply", changes: [{ id: idOf(calls.html, "STACK"), value: 512 }] });
  assert.equal(calls.applied.length, 1, "the buffer edit still happens");
  assert.match(calls.status[0] ?? "", /未保存/);
  assert.doesNotMatch(calls.status[0] ?? "", /已写回/);
});

test("acknowledging an undecodable file closes the wizard instead of leaving it up", async () => {
  const { calls } = withHost({ source: `${SOURCE}\n\uFFFD` });
  await calls.command();
  assert.match(calls.html, /<div class="scrim" id="file-notice">/, "the notice comes up with the page");
  assert.match(calls.html, /<button data-act="close">知道了<\/button>/);

  calls.messageHandler({ command: "close" });
  assert.equal(calls.disposed, 1, "and the host closes the panel when it is acknowledged");
  assert.equal(calls.applied.length, 0, "nothing was written on the way out");
});
