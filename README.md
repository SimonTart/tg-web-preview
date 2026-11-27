# TG Web Preview

在 [Telegram Web A 版](https://web.telegram.org/a/) 里直接预览聊天中的文件：代码高亮、GitHub 风格的 diff/patch、Markdown 渲染、纯文本，不用先下载到本地再打开。

- 每个文件消息旁会出现一个「预览」按钮，点击后在页面右侧抽屉中打开，不开新标签页
- **Diff / Patch**：默认左右对照（可切换统一视图），行号、增删高亮、行内词级差异、文件头（重命名 / 新增 / 删除 / 权限变更 / 二进制）、文件列表、单个 hunk 折叠展开、`git format-patch` 提交信息卡片
- **Markdown**：GFM（表格、任务列表、删除线、自动链接）、代码块高亮和复制、标题锚点跳转；外链图片自动加载；所有 HTML 都经 DOMPurify 清理，不执行任何脚本
- **代码**：约 40 种常见语言高亮（highlight.js），按扩展名识别
- **其他文本**：纯文本显示；自动识别 UTF-8 / UTF-16 / GB18030；没有扩展名的 diff 也能识别
- **二进制文件**：提示不支持预览
- 没下载过的文件会自动下载，没有大小限制；下载时显示进度，超大文件使用虚拟滚动或分块渲染，不会卡死页面
- 颜色跟随 Telegram 深浅色主题；样式放在 Shadow DOM 里，不影响 Telegram 页面
- 按 Esc 或点击遮罩关闭

## 安装

1. 在 Chrome / Edge 等 Chromium 浏览器中安装 [Tampermonkey](https://www.tampermonkey.net/)。
2. 打开扩展管理页（`chrome://extensions`），打开右上角的「开发者模式」。Chrome 138 以后的版本还需要在 Tampermonkey 的「详细信息」里打开「允许运行用户脚本」（Allow User Scripts）。不打开的话 Tampermonkey 无法运行任何脚本。
3. 点击下面的安装链接，Tampermonkey 会弹出安装页面，点「安装」：

   **https://cdn.jsdelivr.net/gh/SimonTart/tg-web-preview@v0.1.0/dist/tg-web-preview.user.js**

4. 打开或刷新 https://web.telegram.org/a/ 。

脚本头部的 `@updateURL` / `@downloadURL` 指向 `@main` 分支上的构建产物，Tampermonkey 会按它的检查周期自动更新。jsDelivr 对分支地址有缓存（最长约 12 小时），所以新版本可能要过一段时间才会推送到你这里。

> 首次在 Markdown 中加载外链图片时，Tampermonkey 可能弹窗询问是否允许访问该域名（脚本声明了 `@connect *`），选择「总是允许」即可。

## 使用

- 打开任意包含文件的聊天，文件大小那一行末尾会出现「👁 预览」小按钮。
- 点击后右侧抽屉打开。如果文件还没下载，脚本会让 Telegram 自己下载它（与你点文件图标效果相同），并显示进度。下载完成后，这次「保存到磁盘」会被拦截，内容直接显示在预览里，不会弹出另存为。
- 工具栏：
  - Diff：`差异 / 源文件` 切换，`左右对照 / 统一` 切换（会被记住），自动换行开关
  - Markdown：`渲染 / 源码` 切换
  - 通用：复制全文、保存原文件、全屏（快捷键 `F`）、关闭（`Esc`）
- 点击 diff 里蓝色的 `@@ … @@` 行可以折叠或展开这个 hunk；文件头左侧的箭头可以折叠整个文件；顶部有「全部折叠 / 全部展开」。
- Tampermonkey 菜单里还有两个命令：
  - **预览本地文件…**：选择本机文件直接预览
  - **运行选择器诊断**：在控制台输出选择器命中情况和最近日志

## 已知限制

- **只支持 Telegram Web A 版**（`/a/`），不支持 K 版（`/k/`）。
- **页面结构依赖**：按钮插入和下载触发依赖 Telegram Web A 的 DOM 类名（`.File`、`.file-title`、`.file-icon-container` 等）。这些类名来自阅读开源的 telegram-tt 代码，**还没在真实账号页面上逐一验证**。Telegram 改版后可能失效，所有选择器集中在 `src/config/selectors.ts`，每项都有多个候选。
- **取文件方式依赖 Telegram 的下载流程**：脚本 hook 了页面里的 `HTMLAnchorElement.prototype.click` 和 `window.open`。只有文件名与正在预览的文件一致的那次下载会被拦截，其他下载照常进行。这要求脚本运行在页面上下文（脚本已声明 `@sandbox JavaScript` 和 `unsafeWindow`）。如果拦截失败，预览窗口会提示你手动下载后，选择或拖入本地文件。
- 部分文件（`.html`、`.svg`、`.xml` 等）在 Telegram 中下载前会弹出「可能泄露 IP」的确认框。需要你在 45 秒内点确认，否则预览会提示超时，可以点「重试」。
- 以图片或视频形式发送的文件，Telegram 会用自带查看器打开，不会走下载流程。这类文件本来就是二进制，脚本也只会提示不支持预览。
- 预览期间如果关闭抽屉，脚本会尝试取消 Telegram 的下载。之后 60 秒内同名文件的「保存」会被忽略，避免突然弹出另存为。
- Markdown 外链图片通过 `GM_xmlhttpRequest` 获取（Telegram 的 CSP 禁止页面直接加载外部图片）。**这会让图片所在的服务器看到你的 IP**。相对路径的图片无法解析，会显示占位。
- 超过 3 MB 的 Markdown 默认先显示源码；超过 4000 行的文本使用虚拟滚动（此时不支持自动换行）；单个文件改动超过 3000 行的 diff 需要点击「加载差异」；超过 300 KB 的 diff 文件、超过 512 KB 的代码文件不做语法高亮。
- 无法像 GitHub 那样展开 hunk 之间未改动的上下文（patch 里本来就没有这些内容）。
- 构建产物把 marked、DOMPurify、highlight.js、diff 等依赖打包进单个约 530 KB 的 `.user.js`，运行时不访问任何 CDN。

## 在 Web A 控制台验证选择器（只读）

登录 Telegram Web A，打开一个有文件消息的聊天，按 F12 打开 DevTools 的 Console，粘贴运行下面的代码。它只读取 DOM，不点击、不修改任何东西：

```js
(() => {
  const S = {
    fileRoot: ['.File'],
    clickTarget: ['.file-icon-container', '.file-icon', '.file-preview', '.action-icon'],
    fileTitle: ['.file-title'],
    fileExt: ['.file-ext'],
    fileSubtitle: ['.file-subtitle'],
    fileProgress: ['.file-progress'],
    message: ['.Message[data-message-id]', '.message-list-item', '[data-message-id]', '[id^="message-"]'],
  };
  const counts = {};
  for (const [k, list] of Object.entries(S))
    for (const sel of list) counts[`${k}: ${sel}`] = document.querySelectorAll(sel).length;
  console.table(counts);
  const first = (el, list) => list.map((s) => el.querySelector(s)).find(Boolean);
  const rows = [...document.querySelectorAll('.File')].slice(0, 20).map((f) => {
    const msg = f.closest(S.message.join(','));
    const t = first(f, S.fileTitle);
    return {
      name: t?.getAttribute('title') || t?.textContent?.trim(),
      ext: first(f, S.fileExt)?.textContent?.trim(),
      subtitle: first(f, S.fileSubtitle)?.textContent?.trim(),
      clickTarget: first(f, S.clickTarget)?.className || '(未找到)',
      messageId: msg?.dataset.messageId || msg?.id || '(未找到)',
      tgpvButton: !!f.querySelector('.tgpv-btn'),
    };
  });
  console.table(rows);
  console.log('html class:', document.documentElement.className,
    '| --color-primary:', getComputedStyle(document.documentElement).getPropertyValue('--color-primary'));
})();
```

预期结果：

- `fileRoot: .File` 的数量大于 0，第二张表里能看到文件名、扩展名和大小
- `clickTarget` 列能找到元素（一般是 `file-icon-container`）
- `messageId` 列有数字
- 安装脚本后 `tgpvButton` 为 `true`
- 深色模式下 `html class` 中包含 `theme-dark`

如果某一项没有命中，请在 Issue 里贴出这段输出，以及对应元素的 HTML 结构（右键文件 → 检查）。

## 调试

- 在 Web A 控制台执行 `localStorage.setItem('tgpv-debug', '1')` 后刷新页面：
  - 控制台会输出 `[tgpv]` 开头的调试日志（请求、拦截、读取结果）
  - 预览窗口的 Shadow DOM 改为 `open` 模式，可以在 Elements 面板里查看
- 关闭调试：`localStorage.removeItem('tgpv-debug')`。
- Tampermonkey 菜单 →「运行选择器诊断」会打印选择器命中表和最近 200 条日志。
- 脚本加载成功时，控制台会打印 `[TG Web Preview] vX.Y.Z loaded (page hooks: ok)`。如果显示 `unavailable`，说明脚本没能进入页面上下文，自动取文件不可用，只能用本地文件预览。

## 开发

```bash
npm install
npm test            # vitest 单元测试（diff 解析、Markdown 渲染与 XSS 清理、文件类型、解码、下载拦截）
npm run typecheck
npm run build       # 生成 dist/tg-web-preview.user.js 和 .meta.js（需要提交，jsDelivr 从仓库分发）
npm run demo        # 本地演示页 http://127.0.0.1:5179/ ，用模拟的 Web A DOM 跑真实脚本代码
npm run dev         # vite-plugin-monkey 开发模式，可在 Tampermonkey 里安装热更新版本
```

目录结构：

```
src/
  main.ts               入口：安装钩子、监听 DOM、注册菜单
  config/selectors.ts   集中管理的选择器表（多重回退）
  site/weba.ts          Web A 适配：查找文件、插入按钮、诊断
  fetch/telegram.ts     借用 Telegram 下载流程获取文件内容
  core/                 纯逻辑：文件类型、解码、diff 解析、高亮、Markdown 清理
  render/               diff / Markdown / 代码视图
  ui/                   Shadow DOM 抽屉、主题、样式
demo/                   独立演示页和样例文件
tests/                  vitest 单元测试
```

发布新版本：修改 `package.json` 的 `version`，运行 `npm run build`，提交 `dist/`，打 `vX.Y.Z` tag 并推送。

## 隐私与安全

- 脚本只读取页面 DOM 和 Telegram 已经下载到浏览器内的文件内容，不调用任何发送消息的接口，也不会把文件内容发到任何服务器。
- 唯一的外部请求是 Markdown 中外链图片的加载（直接请求图片原地址）。
- Markdown 和内联 HTML 一律经 DOMPurify 白名单清理：禁止 script、iframe、form、style、事件属性和 `javascript:` 链接；外链统一加上 `rel="noopener noreferrer nofollow"`。

## License

[MIT](./LICENSE)
