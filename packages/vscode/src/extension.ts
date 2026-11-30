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
  window,
  workspace,
} from "vscode";

import { buildForm, parseSource, planChanges, previewEdits, renderFormHtml } from "@cmsis-wizard/core";
import type { ChangePlan, FormChange, ParsedSource } from "@cmsis-wizard/core";

function changeSummary(parsed: ParsedSource, plan: ChangePlan): string[] {
  const lines: string[] = [];
  for (const line of previewEdits(parsed, plan.edits)) {
    lines.push(`${line.name}:  ${line.before.trim()}   →   ${line.after.trim()}`);
    if (line.note) lines.push(`   ! ${line.note}`);
  }
  for (const note of plan.notes) lines.push(`   ! ${note}`);
  return lines;
}

async function confirmWrite(parsed: ParsedSource, plan: ChangePlan): Promise<boolean> {
  const body = changeSummary(parsed, plan);
  const shown = body.slice(0, 12).join("\n");
  const rest = body.length > 12 ? `\n… 另有 ${body.length - 12} 行` : "";
  const answer = await window.showWarningMessage(
    `写回 ${plan.edits.length} 处改动：\n\n${shown}${rest}`,
    { modal: true, detail: "写回后文件是已保存状态，但在该标签页关闭前仍可用 Ctrl+Z 撤销。" },
    "应用",
  );
  return answer === "应用";
}

async function writeBack(doc: TextDocument, plan: ChangePlan): Promise<boolean> {
  const edit = new WorkspaceEdit();
  for (const change of plan.edits) {
    edit.replace(doc.uri, new Range(change.line, change.start, change.line, change.end), change.text);
  }
  if (!(await workspace.applyEdit(edit))) {
    window.showErrorMessage("向导写回被取消。");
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
  window.setStatusBarMessage(
    saved ? `Configuration Wizard：已写回 ${count} 处` : `Configuration Wizard：${count} 处只改到编辑器，文件未保存（只读？）`,
    saved ? 6000 : 12000,
  );
  return true;
}

class WizardPanel {
  private readonly panel: WebviewPanel;
  private readonly subscriptions: Disposable[] = [];
  private applying = false;

  private constructor(private readonly doc: TextDocument) {
    this.panel = window.createWebviewPanel("cmsisWizard", `Wizard · ${basename(doc.fileName)}`, ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
    });
    this.subscriptions.push(
      this.panel.webview.onDidReceiveMessage((message) => this.onMessage(message)),
      this.panel.onDidDispose(() => {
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
    const panel = new WizardPanel(doc);
    panel.panel.reveal(ViewColumn.Active);
  }

  private render(): void {
    const parsed = parseSource(this.doc.getText());
    if (!parsed.region) {
      this.panel.webview.html = "<p>这个文件里没有 Configuration Wizard 区域。</p>";
      return;
    }
    this.panel.webview.html = renderFormHtml(buildForm(parsed, basename(this.doc.fileName)), {
      variant: "hybrid",
      subtitle: this.doc.fileName,
      interactive: true,
    });
  }

  private async onMessage(message: { command?: string; changes?: unknown }): Promise<void> {
    if (message.command !== "apply" || !Array.isArray(message.changes)) return;
    const parsed = parseSource(this.doc.getText());
    const plan = planChanges(parsed, message.changes as FormChange[]);
    if (plan.rejected.length) {
      window.showErrorMessage(`向导拒绝写回：\n${plan.rejected.map((r) => `${r.id}: ${r.reason}`).join("\n")}`);
      return;
    }
    if (plan.edits.length === 0) return;
    if (!(await confirmWrite(parsed, plan))) return;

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
      const doc = uri ? await workspace.openTextDocument(uri) : window.activeTextEditor?.document;
      if (!doc) {
        window.showInformationMessage("先打开一个 .c / .h 文件，再运行 Configuration Wizard。");
        return;
      }
      if (!parseSource(doc.getText()).region) {
        window.showInformationMessage(`${basename(doc.fileName)} 里没有 Configuration Wizard 区域（找不到 <<< Use Configuration Wizard in Context Menu >>>）。`);
        return;
      }
      WizardPanel.open(doc);
    }),
  );
}
