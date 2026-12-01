# CMSIS Configuration Wizard

<img src="packages/vscode/images/icon.png" width="56" align="left" alt="">

在 VS Code 里打开 Keil / CMSIS `Configuration Wizard` 注释区的表单，改完只把被改的那个 token 写回原文件。

uVision 在上下文菜单里给的那张配置表单，VS Code 一直没有对应界面；手写这些注释又很容易错 —— 改一个 `0x01000000` 要自己数位宽，位域共用一个 `#define` 要自己读整字。这个扩展把围栏读成表单，写回时只动值那一段字节。

## 装

上架后在扩展市场搜 `CMSIS Configuration Wizard`（发布者 `CareyChan06`）；或者装本地产物：

```
code --install-extension cmsis-config-wizard-0.1.12.vsix
```

## 用

1. 打开一个带围栏的 `.c` / `.h`
2. 命令面板 `Configuration Wizard: 打开当前文件的向导`，或 C/C++ 编辑器的标题栏按钮、编辑器右键菜单
3. 在表单里改，按右下角「写回」，在面板内的确认页核对 `行号 / 标题 / 旧值 → 新值`，Enter 应用、Esc 取消

围栏认的是 `<<< … >>>` 本身，不管注释写法，围栏里的注解行也不挑注释风格；注解要独占一行（写在代码行尾的 `/* <o>Mode <0-3> */` 不算注解）。

```c
/*==================== <<< Use Configuration Wizard in Context Menu >>> ====================*/
/* <o>Stack size <0-1024> */
/*
 * <h>Board
 *   <o>Tick <1-100>
 */
// <<< end of configuration section >>>
```

## 支持的注解

`<h>` `<e>` `<c>` `<q>` `<o>` `<s>` `<a>` `<y>` `<n>` `<i>` `<d>`，加 `!` 取反、`<o.4>` / `<o.3..5>` 位域；范围 `<1-100>`、缩放 `<#*8>` `<#/4>` `<#/0x100000>`、格式 `<f.d>` `<f.h>` `<f.o>` `<f.b>`、选项列表 `<0=> Off <EXT=> External`；关闭标签 `</h>` `</e>` `</c>`，具名标识符 `<o Name>`，一行多个项（`<q.0> Ir <q.1> Is`）。

目标可以是 `#define`，也可以是代码里的赋值、常量声明，以及整行只有一个字面量的 code symbol。

## 写回守的规矩

这是这个插件的全部价值，其余都是包装：

- 只替换目标值那一段字节 —— 进制、digit 宽度、零填充、`U` / `L` 后缀、十六进制字母大小写、列对齐、行尾与 BOM 都跟着原文件走。
- 同一个 `#define` 上的多个位域合成一次写：先读整字再改域，互不覆盖。
- `<#*4>` / `</4>` 这类缩放若有舍入，确认页先把换算过程写出来再让你决定。
- 超出注解声明范围的值、小数（`1.5`）、混着字母（`12abc`）、被清空的框，一律拒绝并写明原因 —— 框是空的不会写 0。
- 确认期间文件被别的途径改了，这次写入作废，不会写旧内容。
- 不生成备份文件，撤销靠编辑器的 `Ctrl+Z`。
- 读不出的行会保留并写明原因，不会静默消失。

## 只读边界跟 uVision 一样宽，不更宽

注释掉的 `#define`、没有值的 `#define FLAG`、单行 `{ … }` 数组、`symbol`、`expression`、跨行的非字符串值 —— 这些不放控件，值按原样写成文字，右边一个标签说是哪种只读，整句理由写在行下面。越过它们去绑远处的代码就是绑错。

完整清单和理由在 [packages/vscode/README.md](packages/vscode/README.md)，那份是扩展详情页，也是这个仓库最详细的一份说明。

## 在这台机器上的实测

- 1226 个真实头文件、62,699 个控件：全部绑上目标（0 个 unbound），其中 62,072 个可写，剩下 627 个是有意只读的表达式与 symbol；span 错误 0、写回拒绝 0，无多余字节改动。
- 2730 个带围栏的文件上，20,890 个数字框自检：没有一个在读回时变成别的数。529 个拒绝里 212 个是文件本来就超出自己的范围、2 个步进对不上、315 个属于解码坏了的文件。
- 编码单独数过：2647 个纯 ASCII、18 个非 ASCII 但 UTF-8 读得干净、67 个读不出（含 2 份本来就存着替换字符的 `linker.ld`）—— 这 67 个整份拒绝写回，并在打开时弹一次文件级说明。GBK / GB2312 的中文注解在选对编码之后一切照旧。
- 代码开关：6 份文件里 612 个 `<c>` / `<!c>`，块长从 1 行到 136 行，612 个全部判定出状态，注释 → 取消注释 612/612 字节级还原。

复现这些数字：`npm run corpus`。

## 界面

面板里的标题、按钮、错误说法、确认弹窗都跟着 VS Code 的显示语言：中文一种，其它语言一种（英文）。出错时那一行整行描红边、下面一行用界面语言说是哪一种，底部 `N 处错误` 本身就是跳到第一处的按钮；锚点栏会把有问题的那一节标出来。按当前编码读不出来的文件，一打开就弹「这份文件不能写回」，点「知道了」面板就关闭，不动文件。

## 代码结构

- `packages/core` —— 纯 TypeScript，不依赖 `vscode`：注解解析、绑定、表单模型、HTML 渲染、写回计划与撤销。可以单独测。
- `packages/vscode` —— 只做外壳：webview 面板、消息、把改动写进文档、`%…%` 本地化字符串。

```
npm run check     # 类型检查（含测试文件）
npm test          # 核心 120 条 + 扩展 12 条
npm run corpus    # 在真实语料上跑一遍绑定与写回自检
npm run package   # 产出 packages/vscode/cmsis-config-wizard-<version>.vsix
```

版本历史在 [packages/vscode/CHANGELOG.md](packages/vscode/CHANGELOG.md)，当前 0.1.12。

## 参考

`spec/` 下面放的是写解析器时对照的规范存档，不是本项目写的东西，版权归原文：

- Open-CMSIS-Pack 规范「Configuration Wizard」一章：<https://open-cmsis-pack.github.io/Open-CMSIS-Pack-Spec/main/html/configWizard.html>。`open-cmsis-pack-configWizard.mhtml` 是那一页的整页存档，`configWizard.html` 和 `configWizard.txt` 是同一页的 HTML 与纯文本提取；注解语法、修饰符和位域写法都按这一章实现。
- `keil-uv4-configwizard.html` 是 µVision User's Guide「Configuration Wizard」章节的 HTML 存档（页面自带标题就是《µVision User's Guide: Configuration Wizard》），留着对照 uVision 自己在那个界面里的实际行为。
