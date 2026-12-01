import { basename } from "node:path";

import {
  ExtensionContext,
  Range,
  TextDocument,
  Uri,
  ViewColumn,
  WebviewPanel,
  Disposable,
  WorkspaceEdit,
  commands,
  env,
  window,
  workspace,
} from "vscode";

import { buildForm, explain, noteText, parseSource, pickLocale, planChanges, previewEdits, renderFormHtml, say } from "@cmsis-wizard/core";
import type { ChangePlan, EchoMode, FormChange, Locale, ParsedSource } from "@cmsis-wizard/core";

/** The panel speaks the language the editor was started in, out of the two the core ships. */
const panelLocale = (): Locale => pickLocale(env.language);

/** The one display preference: how often a number box gets the same value read in the other base. */
function echoMode(): EchoMode {
  const value = workspace.getConfiguration("cmsisWizard").get<string>("valueEcho", "auto");
  return value === "always" || value === "never" ? value : "auto";
}

async function writeBack(doc: TextDocument, plan: ChangePlan): Promise<boolean> {
  const edit = new WorkspaceEdit();
  for (const change of plan.edits) {
    edit.replace(doc.uri, new Range(change.line, change.start, change.line, change.end), change.text);
  }
  if (!(await workspace.applyEdit(edit))) {
    window.showErrorMessage(say(panelLocale())("write.cancelled"));
    return false;
  }
  const count = plan.edits.length;
  let saved = false;
  try {
    saved = await doc.save();
  } catch {
    saved = false;
  }
  // A read-only pack file is common, and VS Code reports the save failure itself.
  const s = say(panelLocale());
  window.setStatusBarMessage(saved ? s("write.done", count) : s("write.unsaved", count), saved ? 6000 : 12000);
  return true;
}

/** One panel per document: reopening the wizard on the same file reveals it instead of stacking another. */
const panels = new Map<string, WizardPanel>();

class WizardPanel {
  private readonly panel: WebviewPanel;
  private readonly subscriptions: Disposable[] = [];
  private applying = false;
  private seq = 0;
  private pending: { id: number; resolve: (accepted: boolean) => void } | undefined;

  private constructor(private readonly doc: TextDocument) {
    this.panel = window.createWebviewPanel("cmsisWizard", `Wizard · ${basename(doc.fileName)}`, ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
    });
    this.subscriptions.push(
      this.panel.webview.onDidReceiveMessage((message) => this.onMessage(message)),
      this.panel.onDidDispose(() => {
        panels.delete(this.doc.uri.toString());
        this.cancelConfirm();
        for (const s of this.subscriptions) s.dispose();
      }),
      workspace.onDidChangeTextDocument((event) => {
        if (this.applying || event.document.uri.toString() !== this.doc.uri.toString()) return;
        this.render();
      }),
    );
    this.render();
  }

  static open(doc: TextDocument): void {
    const key = doc.uri.toString();
    const existing = panels.get(key);
    if (existing?.owns(doc)) {
      existing.panel.reveal(ViewColumn.Active);
      return;
    }
    // The same file closed and reopened hands back a different buffer, so the old panel goes with it.
    existing?.dispose();
    const panel = new WizardPanel(doc);
    panels.set(key, panel);
    panel.panel.reveal(ViewColumn.Active);
  }

  owns(doc: TextDocument): boolean {
    return this.doc === doc;
  }

  dispose(): void {
    this.panel.dispose();
  }

  /** A re-render replaces the webview document, which destroys an open confirmation. */
  private cancelConfirm(): void {
    const open = this.pending;
    this.pending = undefined;
    open?.resolve(false);
  }

  private askConfirm(parsed: ParsedSource, plan: ChangePlan): Promise<boolean> {
    const id = ++this.seq;
    this.cancelConfirm();
    const locale = panelLocale();
    const payload = {
      command: "confirm" as const,
      id,
      count: plan.edits.length,
      file: basename(this.doc.fileName),
      // The core states its rounding notes in English; the confirmation says them in the panel's language.
      rows: previewEdits(parsed, plan.edits).map((row) => (row.note ? { ...row, note: noteText(row.note, locale) } : row)),
      notes: plan.notes.map((one) => noteText(one, locale)),
    };
    // Registered before the request is sent: the answer can arrive as soon as the webview has it.
    return new Promise((resolve) => {
      this.pending = { id, resolve };
      void this.panel.webview.postMessage(payload);
    });
  }

  private render(): void {
    this.cancelConfirm();
    const parsed = parseSource(this.doc.getText());
    if (!parsed.region) {
      this.panel.webview.html = `<p>${say(panelLocale())("no-region")}</p>`;
      return;
    }
    this.panel.webview.html = renderFormHtml(buildForm(parsed, basename(this.doc.fileName)), {
      variant: "hybrid",
      subtitle: this.doc.fileName,
      interactive: true,
      echo: echoMode(),
      locale: panelLocale(),
    });
  }

  /** A refusal belongs on the row it happened to, where the value was typed, not in a toast that quotes an id. */
  private showRejections(rejected: { id: string; reason: string }[]): void {
    void this.panel.webview.postMessage({
      command: "rejections",
      rejected: rejected.map((r) => ({ id: r.id, reason: r.reason, text: explain(r.reason, "typed", panelLocale()).text })),
    });
  }

  private async onMessage(message: { command?: string; changes?: unknown; id?: number; accepted?: boolean }): Promise<void> {
    if (message.command === "refresh") {
      this.render();
      return;
    }
    if (message.command === "close") {
      // The panel said it out loud and asked to be dismissed: this file has nothing the wizard can edit.
      this.dispose();
      return;
    }
    if (message.command === "validate") {
      // Ask the core what it would refuse about the values typed so far, and let the panel say it out loud.
      const plan = planChanges(parseSource(this.doc.getText()), Array.isArray(message.changes) ? (message.changes as FormChange[]) : []);
      this.showRejections(plan.rejected);
      return;
    }
    if (message.command === "confirm-answer") {
      const open = this.pending;
      if (open && open.id === message.id) {
        this.pending = undefined;
        open.resolve(message.accepted === true);
      }
      return;
    }
    if (message.command !== "apply" || !Array.isArray(message.changes)) return;
    if (this.pending) return;
    const parsed = parseSource(this.doc.getText());
    const plan = planChanges(parsed, message.changes as FormChange[]);
    if (plan.rejected.length) {
      // The same channel as the live check: the rows light up and the footer counts them, so the reason
      // sits next to the value it is about instead of in a toast that quotes an internal id.
      this.showRejections(plan.rejected);
      return;
    }
    if (plan.edits.length === 0) {
      if (plan.notes.length) window.setStatusBarMessage(`Configuration Wizard：${plan.notes.join("；")}`, 9000);
      return;
    }
    if (!(await this.askConfirm(parsed, plan))) return;

    this.applying = true;
    const ok = await writeBack(this.doc, plan);
    this.applying = false;
    if (!ok) return;
    this.render();
  }
}

export function activate(context: ExtensionContext): void {
  context.subscriptions.push(
    commands.registerCommand("cmsisWizard.open", async (uri?: Uri) => {
      const s = say(panelLocale());
      const doc = uri ? await workspace.openTextDocument(uri) : window.activeTextEditor?.document;
      if (!doc) {
        window.showInformationMessage(s("open-first"));
        return;
      }
      if (!parseSource(doc.getText()).region) {
        window.showInformationMessage(s("no-region-file", basename(doc.fileName)));
        return;
      }
      WizardPanel.open(doc);
    }),
  );
}
