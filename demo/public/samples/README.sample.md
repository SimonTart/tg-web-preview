# 项目说明 · Sample README

这是一个用于测试 **TG Web Preview** 渲染效果的 Markdown 文件，包含常见的 *GFM* 语法、`行内代码`、[外部链接](https://example.com) 和 [文内锚点](#代码块)。

> 提示：外链图片通过 GM_xmlhttpRequest 获取后以 `blob:` 地址显示；加载失败时显示占位。

## 目录

1. [表格](#表格)
2. [任务列表](#任务列表)
3. [代码块](#代码块)
4. [图片](#图片)
5. [安全测试](#安全测试)

## 表格

| 功能 | 状态 | 说明 |
|:-----|:----:|-----:|
| Diff 左右对照 | ✅ | GitHub 风格 |
| Markdown 渲染 | ✅ | marked + DOMPurify |
| 超大文件 | ⚠️ | 虚拟滚动 / 分块渲染 |
| 二进制文件 | ❌ | 提示不支持 |

## 任务列表

- [x] 解析 unified diff
- [x] hunk 折叠展开
- [ ] 文件内搜索
  - [ ] 正则搜索

## 代码块

```ts
interface Session {
  token: string | null;
  // refresh once, share the promise
  ensureFresh(): Promise<string | null>;
}

export async function main(s: Session) {
  const t = await s.ensureFresh();
  console.log(`token: ${t ?? 'none'}`);
}
```

```python
def fib(n: int) -> int:
    """Return the n-th Fibonacci number."""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a
```

```bash
git format-patch -1 HEAD --stdout > fix.patch
```

## 图片

本地服务器上的图片（模拟外链）：

![示例图片]({{ORIGIN}}/samples/diagram.svg)

一个无法访问的外链图片：

![坏掉的图片](http://127.0.0.1:9/missing.png)

相对路径图片：![logo](./logo.png)

## 安全测试

下面这些内容都应该被清理，不会执行任何脚本：

<script>alert('xss-1')</script>
<img src="x" onerror="alert('xss-2')">
[点我](javascript:alert('xss-3'))
<a href="  JaVaScRiPt:alert('xss-4')">混淆链接</a>
<svg onload="alert('xss-5')"><circle r="10"/></svg>
<iframe src="https://example.com"></iframe>
<div style="position:fixed;inset:0;background:red">覆盖层（style 应被移除）</div>

<details>
<summary>可折叠内容（允许的 HTML）</summary>

折叠内容里可以有 <kbd>Ctrl</kbd> + <kbd>C</kbd>，以及<sub>下标</sub>和<sup>上标</sup>。

</details>

---

脚注式结尾。最后更新：2026-11。
