export type Locale = "zh" | "en";

/**
 * Everything the panel says, in the two languages it ships with. `{0}` `{1}` are filled in at the call
 * site, which keeps the webview's copy of the table plain JSON. Where a language needs a form of the
 * number itself (English plurals), the caller passes the word it wants as another argument and the other
 * language's template simply ignores it.
 */
const ZH = {
  lang: "zh-CN",

  "head.items": "{0} 项 · {1} 项只读",
  "head.refresh": "重新读取",
  "head.refreshTip": "重新读取这个文件；面板里还没写回的输入会被丢弃",
  "rail.bad": "{0} 处问题",

  "foot.errors": "{0} 处错误",
  "foot.errorsTip": "跳到第一处",
  "foot.revert": "撤销改动",
  "foot.apply": "应用",
  "foot.applyCount": "应用 {0} 项改动",

  "status.refused": "{0} 处待写入的值会被拒绝",
  "status.pending": "{0} 项改动还没写回",

  "range.limit": "有效范围 {0}",
  "range.step": "，步进 {0}",
  "scale.stored": "存 {0}",
  "scale.tip": "你写的数会先按 {0} 换算，再进文件",
  "echo.tip": "框里那个数按另一进制读",

  "modal.title": "写回 {0} 项改动",
  "modal.lines": "{0} 行",
  "modal.closeTip": "取消 (Esc)",
  "modal.more": "另有 {0} 行，应用时一并写回",
  "modal.hint": "写回即保存文件；关闭该标签页前仍可用 Ctrl+Z 撤销。",
  "modal.no": "取消",
  "modal.yes": "应用",

  "no-region": "这个文件里没有 Configuration Wizard 区域。",
  "open-first": "先打开一个 .c / .h 文件，再运行 Configuration Wizard。",
  "no-region-file": "{0} 里没有 Configuration Wizard 区域（找不到 <<< Use Configuration Wizard in Context Menu >>>）。",
  "write.done": "Configuration Wizard：已写回 {0} 处",
  "write.unsaved": "Configuration Wizard：{0} 处只改到编辑器，文件未保存（只读？）",
  "write.cancelled": "向导写回被取消。",

  "chip.novalue-line": "无值行",
  "why.novalue-line": "它下面那行（第 {0} 行）只有 {1}，没有可改的数值",
  "chip.unbound-annotation": "没绑定",
  "why.unbound-annotation": "注解后面找不到代码符号，没有可改的值",
  "chip.no-value": "没有值",
  "why.no-value": "这个宏后面没有写值",
  "chip.span-lines": "跨行值",
  "why.span-lines": "这个值写在第 {0} 到 {1} 行，一次替换装不下",
  "chip.expression": "表达式",
  "why.expression": "值是表达式，改写它等于替你改代码",
  "chip.symbol": "宏名",
  "why.symbol": "它的值是另一个宏的名字，改它得先动那个宏",
  "chip.char": "字符",
  "why.char": "值是字符常量，向导不改写",
  "chip.array": "数组",
  "why.array": "值是数组，一次替换装不下",
  "chip.no-close": "代码块",
  "why.no-close": "这一段没写 </c>，判不出要改哪些行",
  "chip.covers-none": "代码块",
  "why.covers-none": "跳过之后到 </c> 之间已经没有代码行",
  "chip.covers-annotations": "代码块",
  "why.covers-annotations": "这一段里只有注解行，没有代码可改",
  "chip.range": "超范围",
  "why.range.file": "文件里写的是 {0}，不在注解允许的 {1}…{2} 里",
  "why.range.typed": "{0} 不在注解允许的 {1}…{2} 里",
  "chip.step": "步进",
  "why.step.file": "文件里写的是 {0}，跟注解标的步进 {1} 对不上",
  "why.step.typed": "{0} 跟注解标的步进 {1} 对不上",
  "chip.mixed": "混排",
  "why.mixed": "块里 {0} 行有 {1} 行被注释掉了，开关状态不一致",
  "chip.empty-box": "空框",
  "why.empty-box": "框里是空的，没有要写的内容",
  "chip.not-whole": "非整数",
  "why.not-whole": "{0} 不是整数，文件里存的是整数",
  "chip.not-number": "不是数",
  "why.not-number": "{0} 打不出一个数",
  "chip.stale": "过期",
  "why.stale": "这一项已经不在文件里了，重开向导再看",
  "chip.bad-decode": "编码",
  "why.bad-decode": "文件按当前编码没读对，字节位置不可信；先用「通过指定编码重新打开」换成正确编码（比如 GBK）",
  "why.bad-decode.parse": "文件按当前编码有 {0} 个字符读不出来，整份都不安全可写；先用「通过指定编码重新打开」换成正确编码（比如 GBK）",
  "notice.title": "这份文件不能写回",
  "notice.ok": "知道了",
  "notice.closes": "点「知道了」这个窗口就关掉，向导跟着关闭；文件本身不动。",
  "chip.checkbox-only": "内部",
  "why.checkbox-only": "代码开关只接受勾选值",
  "chip.no-span": "跨行值",
  "why.no-span": "这个值跨了好几行，一次替换装不下",
  "chip.literal-token": "读不懂",
  "why.literal-token": "{0} 既不是注解项也不是修饰符，按普通文字留着",
  "chip.unclosed-block": "没闭合",
  "why.unclosed-block": "这一节的 <{0}> 一直没关掉，后面的层级和分组可能不准",
  "chip.stray-close": "多关",
  "why.stray-close": "{0} 没有对应的开",
  "chip.mismatched-close": "错关",
  "why.mismatched-close": "{0} 关的是另一种块",
  "chip.nested-code-toggle": "嵌套",
  "why.nested-code-toggle": "{0} 套在另一个代码开关里，规范说别这样写",
  "chip.late-marker": "围栏晚",
  "why.late-marker": "围栏写得太靠后，uVision 只看文件前面一小段",
  "chip.unknown": "问题",

  "note.scaled": "{0} 按 {1} 换算后是 {2}，实际存成 {3}",
  "note.literal": "把 {0} 字面量按数字重写",
  "note.sep": "；",
  "blank": "空白",
  "some": "一些",
};

const EN: typeof ZH = {
  lang: "en",

  "head.items": "{0} items · {1} read-only",
  "head.refresh": "Refresh",
  "head.refreshTip": "Read the file again; anything typed but not written is dropped",
  "rail.bad": "{0} {1}",

  "foot.errors": "{0} {1}",
  "foot.errorsTip": "Jump to the first one",
  "foot.revert": "Revert",
  "foot.apply": "Apply",
  "foot.applyCount": "Apply {0} {1}",

  "status.refused": "{0} of the values waiting to be written would be refused",
  "status.pending": "{0} {1} not written yet",

  "range.limit": "valid range {0}",
  "range.step": ", step {0}",
  "scale.stored": "stored {0}",
  "scale.tip": "what you type is scaled by {0} before it reaches the file",
  "echo.tip": "the box's number read in the other base",

  "modal.title": "Write {0} {1}",
  "modal.lines": "{0} lines",
  "modal.closeTip": "Cancel (Esc)",
  "modal.more": "{0} more lines, written together with these",
  "modal.hint": "Writing saves the file; Ctrl+Z undoes it while the tab stays open.",
  "modal.no": "Cancel",
  "modal.yes": "Apply",

  "no-region": "This file has no Configuration Wizard region.",
  "open-first": "Open a .c / .h file first, then run Configuration Wizard.",
  "no-region-file": "{0} has no Configuration Wizard region (no <<< Use Configuration Wizard in Context Menu >>>).",
  "write.done": "Configuration Wizard: wrote {0} changes",
  "write.unsaved": "Configuration Wizard: {0} changes reached the editor but not the file (read-only?)",
  "write.cancelled": "Configuration Wizard: the write was cancelled.",

  "chip.novalue-line": "No value",
  "why.novalue-line": "the line under it (line {0}) holds only {1}, which is not a value to change",
  "chip.unbound-annotation": "Unbound",
  "why.unbound-annotation": "no code symbol follows the annotation, so there is no value to change",
  "chip.no-value": "No value",
  "why.no-value": "the define has no value written after it",
  "chip.span-lines": "Multi-line",
  "why.span-lines": "the value runs over lines {0} to {1}, too much for one replacement",
  "chip.expression": "Expression",
  "why.expression": "the value is an expression, and rewriting it is rewriting your code",
  "chip.symbol": "Macro",
  "why.symbol": "its value is another macro's name, so changing it means changing that macro",
  "chip.char": "Char",
  "why.char": "the value is a character constant, which the wizard never rewrites",
  "chip.array": "Array",
  "why.array": "the value is an array, too much for one replacement",
  "chip.no-close": "Code block",
  "why.no-close": "the block has no </c>, so the lines to change cannot be worked out",
  "chip.covers-none": "Code block",
  "why.covers-none": "after the skip there is no code line left before </c>",
  "chip.covers-annotations": "Code block",
  "why.covers-annotations": "the block holds only annotation lines, no code to change",
  "chip.range": "Out of range",
  "why.range.file": "the file holds {0}, outside the {1}…{2} the annotation allows",
  "why.range.typed": "{0} is outside the {1}…{2} the annotation allows",
  "chip.step": "Step",
  "why.step.file": "the file holds {0}, which does not follow the step of {1}",
  "why.step.typed": "{0} does not follow the step of {1}",
  "chip.mixed": "Mixed",
  "why.mixed": "{1} of the {0} lines in the block are commented, so the switch reads neither way",
  "chip.empty-box": "Empty",
  "why.empty-box": "the box is empty, so there is nothing to write",
  "chip.not-whole": "Not whole",
  "why.not-whole": "{0} is not a whole number, and the file stores one",
  "chip.not-number": "Not a number",
  "why.not-number": "{0} does not give a number",
  "chip.stale": "Stale",
  "why.stale": "this row is no longer in the file; reopen the wizard to see it",
  "chip.bad-decode": "Encoding",
  "why.bad-decode": "the file was decoded with the wrong encoding, so its byte positions cannot be trusted; reopen it with the right encoding (GBK, for example)",
  "why.bad-decode.parse": "{0} {1} of this file could not be decoded, so none of it is safe to write; reopen it with the right encoding (GBK, for example)",
  "notice.title": "This file cannot be written back",
  "notice.ok": "OK",
  "notice.closes": "OK closes this window and the wizard with it; the file itself is left alone.",
  "chip.checkbox-only": "Internal",
  "why.checkbox-only": "a code toggle only takes a checkbox value",
  "chip.no-span": "Multi-line",
  "why.no-span": "the value runs over several lines, too much for one replacement",
  "chip.literal-token": "Unreadable",
  "why.literal-token": "{0} is neither an annotation item nor a modifier, so it stays as plain text",
  "chip.unclosed-block": "Unclosed",
  "why.unclosed-block": "the <{0}> opened here is never closed, so the levels and groups below it may be wrong",
  "chip.stray-close": "Extra close",
  "why.stray-close": "{0} has no matching opening tag",
  "chip.mismatched-close": "Wrong close",
  "why.mismatched-close": "{0} closes a different kind of block",
  "chip.nested-code-toggle": "Nested",
  "why.nested-code-toggle": "{0} sits inside another code toggle, which the spec says not to write",
  "chip.late-marker": "Late fence",
  "why.late-marker": "the fence is written too far down the file, and uVision only looks at the first part of it",
  "chip.unknown": "Problem",

  "note.scaled": "{0} scaled by {1} is {2}, stored as {3}",
  "note.literal": "rewriting a {0} literal as a number",
  "note.sep": "; ",
  "blank": "blank",
  "some": "some",
};

export type Strings = typeof ZH;
export const UI: Record<Locale, Strings> = { zh: ZH, en: EN };

/**
 * Look one entry up and fill in its placeholders. A key the table does not have comes back as its own
 * name, which is what makes a missing translation obvious on screen and in a test.
 */
export function say(locale: Locale): (key: string, ...args: (string | number | undefined)[]) => string {
  const entries = UI[locale] as unknown as Record<string, string | undefined>;
  return (key, ...args) => fmt(entries[key] ?? key, ...args);
}

/**
 * Only English agrees a count with the word after it. Chinese counts on its own, so it gets nothing
 * and its template has no placeholder for it.
 */
export function pluralWord(locale: Locale, n: number, one: string, many: string): string {
  return locale === "en" ? (n === 1 ? one : many) : "";
}

/** Fill in the `{0}` placeholders of a table entry. */
export function fmt(template: string, ...args: (string | number | undefined)[]): string {
  return template.replace(/\{(\d+)\}/g, (all, index: string) => String(args[Number(index)] ?? ""));
}

/** The display language of the host, narrowed to the two the panel knows. */
export function pickLocale(language: string | undefined): Locale {
  return (language ?? "").toLowerCase().startsWith("zh") ? "zh" : "en";
}

/**
 * A note from the write path, which says what a scale did to a value or that a literal had to change
 * kind. The core states those in English, and the panel says them again in its own language.
 */
export function noteText(note: string, locale: Locale = "zh"): string {
  const s = say(locale);
  const owner = /^([^:;]{1,40}: )/.exec(note);
  const one = (piece: string): string => {
    const scaled = /^(\S+) scaled by (\S+) is (\S+), stored as (\S+)$/.exec(piece);
    if (scaled) return s("note.scaled", scaled[1] as string, scaled[2] as string, scaled[3] as string, scaled[4] as string);
    const kind = /^rewriting a (\S+) literal as a number$/.exec(piece);
    if (kind) return s("note.literal", kind[1] as string);
    return piece;
  };
  return (owner?.[0] ?? "") + note.slice(owner ? owner[0].length : 0).split("; ").map(one).join(s("note.sep"));
}

