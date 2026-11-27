// ==UserScript==
// @name               TG Web Preview
// @name:zh-CN         Telegram Web 文件预览
// @namespace          https://github.com/SimonTart/tg-web-preview
// @version            0.1.1
// @author             SimonTart
// @description        Preview code, diff/patch, Markdown and text files right inside Telegram Web A.
// @description:zh-CN  在 Telegram Web A 版里直接预览代码、diff/patch、Markdown 和文本文件。
// @license            MIT
// @icon               data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"%3E%3Ccircle cx="12" cy="12" r="12" fill="%233390ec"/%3E%3Cpath d="M7 6h7l3 3v9H7z" fill="none" stroke="white" stroke-width="1.6" stroke-linejoin="round"/%3E%3C/svg%3E
// @homepageURL        https://github.com/SimonTart/tg-web-preview
// @supportURL         https://github.com/SimonTart/tg-web-preview/issues
// @downloadURL        https://cdn.jsdelivr.net/gh/SimonTart/tg-web-preview@main/dist/tg-web-preview.user.js
// @updateURL          https://cdn.jsdelivr.net/gh/SimonTart/tg-web-preview@main/dist/tg-web-preview.meta.js
// @match              https://web.telegram.org/a/*
// @sandbox            JavaScript
// @connect            *
// @grant              GM_getValue
// @grant              GM_registerMenuCommand
// @grant              GM_setValue
// @grant              GM_xmlhttpRequest
// @grant              unsafeWindow
// @run-at             document-end
// @noframes
// ==/UserScript==