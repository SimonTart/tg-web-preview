// ==UserScript==
// @name               TG Web Preview
// @name:zh-CN         Telegram Web 文件预览
// @namespace          https://github.com/SimonTart/tg-web-preview
// @version            0.1.0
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

(function() {
	"use strict";
	var __create = Object.create;
	var __defProp = Object.defineProperty;
	var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
	var __getOwnPropNames = Object.getOwnPropertyNames;
	var __getProtoOf = Object.getPrototypeOf;
	var __hasOwnProp = Object.prototype.hasOwnProperty;
	var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
	var __copyProps = (to, from, except, desc) => {
		if (from && typeof from === "object" || typeof from === "function") {
			for (let key of __getOwnPropNames(from)) if (!__hasOwnProp.call(to, key) && key !== except) {
				desc = __getOwnPropDesc(from, key);
				__defProp(to, key, {
					get: desc && desc.get && !desc.configurable ? desc.get : () => from[key],
					enumerable: !desc || desc.enumerable
				});
			}
		}
		return to;
	};
	var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
		value: mod,
		enumerable: true
	}) : target, mod));
	var _GM_getValue = (() => typeof GM_getValue != "undefined" ? GM_getValue : void 0)();
	var _GM_registerMenuCommand = (() => typeof GM_registerMenuCommand != "undefined" ? GM_registerMenuCommand : void 0)();
	var _GM_setValue = (() => typeof GM_setValue != "undefined" ? GM_setValue : void 0)();
	var _GM_xmlhttpRequest = (() => typeof GM_xmlhttpRequest != "undefined" ? GM_xmlhttpRequest : void 0)();
	var _unsafeWindow = (() => typeof unsafeWindow != "undefined" ? unsafeWindow : void 0)();
	var pageWindow = typeof _unsafeWindow !== "undefined" && _unsafeWindow ? _unsafeWindow : window;
	function getPref(key, fallback) {
		try {
			return _GM_getValue(key, fallback);
		} catch {
			return fallback;
		}
	}
	function setPref(key, value) {
		try {
			_GM_setValue(key, value);
		} catch {}
	}
	function registerMenu(name, fn) {
		try {
			_GM_registerMenuCommand(name, fn);
		} catch {}
	}
	function fetchRemoteBlob(url, timeoutMs = 2e4) {
		return new Promise((resolve, reject) => {
			try {
				_GM_xmlhttpRequest({
					method: "GET",
					url,
					responseType: "blob",
					timeout: timeoutMs,
					anonymous: true,
					onload: (r) => {
						const blob = r.response;
						if (r.status >= 200 && r.status < 300 && blob && blob.size > 0) resolve(blob);
						else reject(new Error(`HTTP ${r.status}`));
					},
					onerror: () => reject(new Error("network error")),
					ontimeout: () => reject(new Error("timeout")),
					onabort: () => reject(new Error("aborted"))
				});
			} catch (e) {
				reject(e);
			}
		});
	}
	var installed = false;
	var pageWin;
	var nativeAnchorClick;
	var nativeOpen;
	var pending = [];
	var recentlyCancelled = new Map();
	var CANCEL_GRACE_MS = 6e4;
	var debugLog = [];
	function log(...args) {
		const line = args.map((a) => typeof a === "string" ? a : JSON.stringify(a)).join(" ");
		debugLog.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
		if (debugLog.length > 200) debugLog.shift();
		try {
			if (localStorage.getItem("tgpv-debug") === "1") console.debug("[tgpv]", ...args);
		} catch {}
	}
	function normalizeName(name) {
		let n = name;
		try {
			n = decodeURIComponent(n);
		} catch {}
		return n.normalize("NFC").trim().toLowerCase();
	}
	function takePending(name) {
		if (!name) return void 0;
		const n = normalizeName(name);
		const i = pending.findIndex((p) => p.name === n);
		if (i === -1) return void 0;
		return pending.splice(i, 1)[0];
	}
	function isRecentlyCancelled(name) {
		if (!name) return false;
		const n = normalizeName(name);
		const t = recentlyCancelled.get(n);
		if (t === void 0) return false;
		if (Date.now() - t > CANCEL_GRACE_MS) {
			recentlyCancelled.delete(n);
			return false;
		}
		recentlyCancelled.delete(n);
		return true;
	}
	async function readWithProgress(res, p) {
		const total = Number(res.headers.get("content-length")) || 0;
		if (!res.body || !total) return res.blob();
		const reader = res.body.getReader();
		const chunks = [];
		let got = 0;
		let lastReport = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			chunks.push(value);
			got += value.byteLength;
			const now = Date.now();
			if (now - lastReport > 150) {
				lastReport = now;
				p.onProgress?.(`已接收 ${(got / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`, got / total);
			}
		}
		return new Blob(chunks, { type: res.headers.get("content-type") ?? "" });
	}
	async function fetchInto(url, p) {
		try {
			const res = await pageWin.fetch(url);
			if (!res.ok && res.status !== 0) throw new Error(`HTTP ${res.status}`);
			const blob = await readWithProgress(res, p);
			log("captured", p.name, blob.size);
			p.resolve(blob);
		} catch (e) {
			log("fetch failed", String(e));
			p.reject(new Error(`读取 Telegram 下载结果失败：${e.message}`));
		}
	}
	function installCaptureHooks(win) {
		if (installed) return true;
		pageWin = win;
		try {
			const proto = win.HTMLAnchorElement.prototype;
			nativeAnchorClick = proto.click;
			nativeOpen = win.open;
			proto.click = function patchedClick() {
				try {
					if (this.hasAttribute("download")) {
						const name = this.getAttribute("download");
						const p = takePending(name);
						if (p) {
							log("intercept <a download>", name);
							fetchInto(this.href, p);
							return;
						}
						if (isRecentlyCancelled(name)) {
							log("swallow late download after cancel", name);
							return;
						}
					}
				} catch (e) {
					log("hook error", String(e));
				}
				return nativeAnchorClick.call(this);
			};
			win.open = function patchedOpen(url, ...rest) {
				try {
					if (url) {
						const u = new URL(String(url), win.location.href);
						const name = u.searchParams.get("filename");
						if (u.origin === win.location.origin && name) {
							const p = takePending(name);
							if (p) {
								log("intercept window.open", name);
								fetchInto(u.href, p);
								return null;
							}
							if (isRecentlyCancelled(name)) return null;
						}
					}
				} catch (e) {
					log("hook error", String(e));
				}
				return nativeOpen.call(this, url, ...rest);
			};
			installed = true;
			log("hooks installed");
			return true;
		} catch (e) {
			log("install failed", String(e));
			return false;
		}
	}
	function saveBlobNative(blob, fileName) {
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = fileName;
		a.rel = "noopener";
		(nativeAnchorClick ?? HTMLAnchorElement.prototype.click).call(a);
		setTimeout(() => URL.revokeObjectURL(url), 6e4);
	}
	function captureTelegramFile(req, handle) {
		if (!installed) return Promise.reject(new Error("页面钩子未安装（脚本可能没有运行在页面上下文中）"));
		const name = normalizeName(req.fileName);
		return new Promise((resolve, reject) => {
			let timer = 0;
			let warnTimer = 0;
			const finish = () => {
				clearInterval(timer);
				clearTimeout(warnTimer);
				req.signal?.removeEventListener("abort", onAbort);
			};
			const p = {
				name,
				onProgress: req.onProgress,
				resolve: (b) => {
					finish();
					resolve(b);
				},
				reject: (e) => {
					finish();
					reject(e);
				}
			};
			const onAbort = () => {
				const i = pending.indexOf(p);
				if (i !== -1) pending.splice(i, 1);
				finish();
				recentlyCancelled.set(name, Date.now());
				try {
					if (handle.isDownloading()) handle.start();
				} catch {}
				reject(new DOMException("aborted", "AbortError"));
			};
			if (req.signal?.aborted) return onAbort();
			req.signal?.addEventListener("abort", onAbort);
			pending.push(p);
			recentlyCancelled.delete(name);
			const wasDownloading = handle.isDownloading();
			log("request", name, { wasDownloading });
			if (!wasDownloading) handle.start();
			let sawProgress = false;
			const started = Date.now();
			timer = window.setInterval(() => {
				const downloading = handle.isDownloading();
				if (downloading) sawProgress = true;
				const m = handle.progressText().match(/([\d.,]+)\s*(B|KB|MB|GB)?\s*\/\s*([\d.,]+)\s*(B|KB|MB|GB)/i);
				if (m) {
					const unit = (u) => ({
						B: 1,
						KB: 1024,
						MB: 1048576,
						GB: 0x40000000
					})[(u ?? m[4]).toUpperCase()] ?? 1;
					const done = parseFloat(m[1].replace(",", ".")) * unit(m[2]);
					const total = parseFloat(m[3].replace(",", ".")) * unit(m[4]);
					req.onProgress?.(`Telegram 正在下载：${m[0]}`, total ? done / total : void 0);
				} else if (downloading) req.onProgress?.("Telegram 正在下载…");
				else {
					const s = Math.round((Date.now() - started) / 1e3);
					req.onProgress?.(sawProgress ? "下载完成，正在读取…" : `等待 Telegram 响应…（${s}s）`);
				}
			}, 300);
			warnTimer = window.setTimeout(() => {
				if (!sawProgress && pending.includes(p)) {
					pending.splice(pending.indexOf(p), 1);
					recentlyCancelled.set(name, Date.now());
					p.reject(new Error("Telegram 没有开始下载这个文件（可能弹出了确认框、文件在其他查看器中打开，或页面结构已变化）"));
				}
			}, 45e3);
		});
	}
	var SNIFF_BYTES = 8192;
	function isProbablyBinary(bytes) {
		if (hasUtf16Bom(bytes)) return false;
		const n = Math.min(bytes.length, SNIFF_BYTES);
		if (n === 0) return false;
		let control = 0;
		for (let i = 0; i < n; i++) {
			const b = bytes[i];
			if (b === 0) return true;
			if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12 && b !== 11 && b !== 27) control++;
		}
		return control / n > .1;
	}
	function hasUtf16Bom(bytes) {
		return bytes.length >= 2 && (bytes[0] === 255 && bytes[1] === 254 || bytes[0] === 254 && bytes[1] === 255);
	}
	function tryDecode(label, bytes, fatal) {
		try {
			return new TextDecoder(label, { fatal }).decode(bytes);
		} catch {
			return;
		}
	}
	function decodeBytes(bytes) {
		if (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) return {
			ok: true,
			text: new TextDecoder("utf-8").decode(bytes.subarray(3)),
			encoding: "utf-8"
		};
		if (bytes[0] === 255 && bytes[1] === 254) return {
			ok: true,
			text: new TextDecoder("utf-16le").decode(bytes.subarray(2)),
			encoding: "utf-16le"
		};
		if (bytes[0] === 254 && bytes[1] === 255) return {
			ok: true,
			text: new TextDecoder("utf-16be").decode(bytes.subarray(2)),
			encoding: "utf-16be"
		};
		if (isProbablyBinary(bytes)) return {
			ok: false,
			reason: "binary"
		};
		const utf8 = tryDecode("utf-8", bytes, true);
		if (utf8 !== void 0) return {
			ok: true,
			text: utf8,
			encoding: "utf-8"
		};
		const gb = tryDecode("gb18030", bytes, true);
		if (gb !== void 0) return {
			ok: true,
			text: gb,
			encoding: "gb18030"
		};
		return {
			ok: true,
			text: new TextDecoder("utf-8").decode(bytes),
			encoding: "utf-8 (lossy)"
		};
	}
	function formatBytes(n) {
		if (!Number.isFinite(n) || n < 0) return "";
		if (n < 1024) return `${n} B`;
		const units = [
			"KB",
			"MB",
			"GB"
		];
		let v = n / 1024;
		let i = 0;
		while (v >= 1024 && i < units.length - 1) {
			v /= 1024;
			i++;
		}
		return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
	}
	function countLines(text) {
		if (!text) return 0;
		let n = 1;
		let i = -1;
		while ((i = text.indexOf("\n", i + 1)) !== -1) n++;
		if (text.endsWith("\n")) n--;
		return n;
	}
	var HUNK_RE = /^@@@? -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@@?(.*)$/;
	function stripPrefix(p) {
		p = p.trim();
		const tab = p.indexOf("	");
		if (tab !== -1) p = p.slice(0, tab);
		if (p.startsWith("\"") && p.endsWith("\"")) p = unquote(p);
		if (p === "/dev/null") return p;
		return p.replace(/^[abciwo12]\//, "");
	}
	function unquote(s) {
		const inner = s.slice(1, -1);
		const bytes = [];
		for (let i = 0; i < inner.length; i++) {
			const ch = inner[i];
			if (ch === "\\" && i + 1 < inner.length) {
				const next = inner[i + 1];
				if (/[0-7]/.test(next)) {
					const oct = inner.slice(i + 1, i + 4);
					bytes.push(parseInt(oct, 8));
					i += 3;
					continue;
				}
				bytes.push({
					n: 10,
					t: 9,
					r: 13,
					"\"": 34,
					"\\": 92,
					a: 7,
					b: 8,
					f: 12,
					v: 11
				}[next] ?? next.charCodeAt(0));
				i += 1;
				continue;
			}
			const code = ch.charCodeAt(0);
			if (code < 128) bytes.push(code);
			else bytes.push(...new TextEncoder().encode(ch));
		}
		return new TextDecoder().decode(new Uint8Array(bytes));
	}
	function parseGitHeaderPaths(line) {
		const rest = line.slice(11);
		const quoted = rest.match(/^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/);
		if (quoted) return [stripPrefix(quoted[1]), stripPrefix(quoted[2])];
		const m = rest.match(/^a\/(.+) b\/(.+)$/);
		if (m) return [m[1], m[2]];
	}
	function newFile(oldPath = "", newPath = "") {
		return {
			oldPath,
			newPath,
			status: "modified",
			isBinary: false,
			hunks: [],
			additions: 0,
			deletions: 0
		};
	}
	function parseDiff(input) {
		const lines = input.replace(/\r\n/g, "\n").split("\n");
		const files = [];
		const commits = [];
		let file;
		let hunk;
		let oldNo = 0;
		let newNo = 0;
		let oldLeft = 0;
		let newLeft = 0;
		let commit;
		let inMailBody = false;
		let bodyLines = [];
		const finishCommitBody = () => {
			if (commit && inMailBody) {
				const sep = bodyLines.indexOf("---");
				const body = (sep === -1 ? bodyLines : bodyLines.slice(0, sep)).join("\n").trim();
				if (body) commit.body = body;
			}
			inMailBody = false;
			bodyLines = [];
		};
		const pushFile = () => {
			if (file) files.push(file);
			file = void 0;
			hunk = void 0;
		};
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			if (hunk && file && (oldLeft > 0 || newLeft > 0)) {
				const c = line[0];
				if (c === " " || line === "" && i < lines.length - 1) {
					hunk.lines.push({
						type: "ctx",
						content: line.slice(1),
						oldNo: oldNo++,
						newNo: newNo++
					});
					oldLeft--;
					newLeft--;
					continue;
				}
				if (c === "-") {
					hunk.lines.push({
						type: "del",
						content: line.slice(1),
						oldNo: oldNo++
					});
					file.deletions++;
					oldLeft--;
					continue;
				}
				if (c === "+") {
					hunk.lines.push({
						type: "add",
						content: line.slice(1),
						newNo: newNo++
					});
					file.additions++;
					newLeft--;
					continue;
				}
				if (c === "\\") {
					const last = hunk.lines[hunk.lines.length - 1];
					if (last) last.noNewline = true;
					continue;
				}
				oldLeft = newLeft = 0;
			}
			if (hunk && line.startsWith("\\")) {
				const last = hunk.lines[hunk.lines.length - 1];
				if (last) last.noNewline = true;
				continue;
			}
			if (/^From [0-9a-f]{7,40} /.test(line)) {
				pushFile();
				finishCommitBody();
				commit = { hash: line.split(" ")[1] };
				commits.push(commit);
				continue;
			}
			if (commit && !file && !inMailBody) {
				if (line.startsWith("From: ")) {
					commit.author = line.slice(6).trim();
					continue;
				}
				if (line.startsWith("Date: ")) {
					commit.date = line.slice(6).trim();
					continue;
				}
				if (line.startsWith("Subject: ")) {
					let subject = line.slice(9).trim();
					while (i + 1 < lines.length && /^[ \t]/.test(lines[i + 1])) subject += " " + lines[++i].trim();
					commit.subject = subject.replace(/^\[PATCH[^\]]*\]\s*/, "");
					continue;
				}
				if (line === "") {
					inMailBody = true;
					continue;
				}
				continue;
			}
			if (line.startsWith("diff --git ")) {
				finishCommitBody();
				pushFile();
				const paths = parseGitHeaderPaths(line);
				file = newFile(paths?.[0], paths?.[1]);
				continue;
			}
			if (line.startsWith("diff ") && !line.startsWith("diff --git") && /^diff (-\S+ )*\S+ \S+$/.test(line) && lines[i + 1]?.startsWith("--- ")) {
				finishCommitBody();
				pushFile();
				file = newFile();
				continue;
			}
			if (inMailBody) {
				if (line.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ")) finishCommitBody();
				else {
					bodyLines.push(line);
					continue;
				}
			}
			if (line.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ")) {
				if (!file || file.hunks.length > 0) {
					pushFile();
					file = newFile();
				}
				const oldP = stripPrefix(line.slice(4));
				const newP = stripPrefix(lines[i + 1].slice(4));
				if (oldP === "/dev/null") file.status = "added";
				else file.oldPath = oldP;
				if (newP === "/dev/null") file.status = "deleted";
				else file.newPath = newP;
				if (file.status === "added") file.oldPath = file.newPath;
				if (file.status === "deleted") file.newPath = file.oldPath;
				i++;
				continue;
			}
			const hm = HUNK_RE.exec(line);
			if (hm) {
				if (!file) file = newFile();
				hunk = {
					header: line,
					oldStart: +hm[1],
					oldLines: hm[2] === void 0 ? 1 : +hm[2],
					newStart: +hm[3],
					newLines: hm[4] === void 0 ? 1 : +hm[4],
					section: hm[5].trim(),
					lines: []
				};
				file.hunks.push(hunk);
				oldNo = hunk.oldStart;
				newNo = hunk.newStart;
				oldLeft = hunk.oldLines;
				newLeft = hunk.newLines;
				continue;
			}
			if (!file) continue;
			if (line.startsWith("new file mode ")) {
				file.status = "added";
				file.newMode = line.slice(14);
				continue;
			}
			if (line.startsWith("deleted file mode ")) {
				file.status = "deleted";
				file.oldMode = line.slice(18);
				continue;
			}
			if (line.startsWith("old mode ")) {
				file.oldMode = line.slice(9);
				continue;
			}
			if (line.startsWith("new mode ")) {
				file.newMode = line.slice(9);
				continue;
			}
			if (line.startsWith("rename from ")) {
				file.status = "renamed";
				file.oldPath = stripPrefix(line.slice(12));
				continue;
			}
			if (line.startsWith("rename to ")) {
				file.status = "renamed";
				file.newPath = stripPrefix(line.slice(10));
				continue;
			}
			if (line.startsWith("copy from ")) {
				file.status = "copied";
				file.oldPath = stripPrefix(line.slice(10));
				continue;
			}
			if (line.startsWith("copy to ")) {
				file.status = "copied";
				file.newPath = stripPrefix(line.slice(8));
				continue;
			}
			if (line.startsWith("similarity index ")) {
				file.similarity = parseInt(line.slice(17), 10);
				continue;
			}
			if (line.startsWith("index ")) {
				file.index = line.slice(6).trim();
				continue;
			}
			if (line.startsWith("Binary files ") || line === "GIT binary patch") {
				file.isBinary = true;
				const bm = line.match(/^Binary files (.+) and (.+) differ$/);
				if (bm) {
					const o = stripPrefix(bm[1]);
					const n = stripPrefix(bm[2]);
					if (o === "/dev/null") file.status = "added";
					else if (!file.oldPath) file.oldPath = o;
					if (n === "/dev/null") file.status = "deleted";
					else if (!file.newPath) file.newPath = n;
				}
				continue;
			}
		}
		finishCommitBody();
		pushFile();
		for (const f of files) {
			if (!f.oldPath) f.oldPath = f.newPath;
			if (!f.newPath) f.newPath = f.oldPath;
		}
		return {
			files,
			commits,
			additions: files.reduce((s, f) => s + f.additions, 0),
			deletions: files.reduce((s, f) => s + f.deletions, 0)
		};
	}
	function toSplitRows(lines) {
		const rows = [];
		let i = 0;
		while (i < lines.length) {
			const l = lines[i];
			if (l.type === "ctx") {
				rows.push({
					left: l,
					right: l
				});
				i++;
				continue;
			}
			const dels = [];
			const adds = [];
			while (i < lines.length && lines[i].type === "del") dels.push(lines[i++]);
			while (i < lines.length && lines[i].type === "add") adds.push(lines[i++]);
			const n = Math.max(dels.length, adds.length);
			for (let k = 0; k < n; k++) rows.push({
				left: dels[k],
				right: adds[k]
			});
		}
		return rows;
	}
	function displayPath(f) {
		if ((f.status === "renamed" || f.status === "copied") && f.oldPath !== f.newPath) return `${f.oldPath} → ${f.newPath}`;
		return f.status === "deleted" ? f.oldPath : f.newPath;
	}
	var MARKDOWN_EXT = new Set([
		"md",
		"markdown",
		"mdown",
		"mkd",
		"mkdn",
		"mdx",
		"rmd"
	]);
	var DIFF_EXT = new Set([
		"diff",
		"patch",
		"rej",
		"debdiff"
	]);
	var CODE_EXT = {
		js: "javascript",
		mjs: "javascript",
		cjs: "javascript",
		jsx: "javascript",
		ts: "typescript",
		mts: "typescript",
		cts: "typescript",
		tsx: "typescript",
		json: "json",
		jsonc: "json",
		json5: "json",
		har: "json",
		ipynb: "json",
		webmanifest: "json",
		py: "python",
		pyi: "python",
		pyw: "python",
		rb: "ruby",
		gemspec: "ruby",
		rake: "ruby",
		go: "go",
		rs: "rust",
		java: "java",
		kt: "kotlin",
		kts: "kotlin",
		scala: "scala",
		c: "c",
		h: "c",
		cc: "cpp",
		cpp: "cpp",
		cxx: "cpp",
		hpp: "cpp",
		hh: "cpp",
		hxx: "cpp",
		ino: "cpp",
		cs: "csharp",
		m: "objectivec",
		mm: "objectivec",
		swift: "swift",
		dart: "dart",
		php: "php",
		phtml: "php",
		pl: "perl",
		pm: "perl",
		lua: "lua",
		r: "r",
		sh: "bash",
		bash: "bash",
		zsh: "bash",
		ksh: "bash",
		fish: "bash",
		command: "bash",
		ps1: "powershell",
		psm1: "powershell",
		bat: "dos",
		cmd: "dos",
		sql: "sql",
		graphql: "graphql",
		gql: "graphql",
		html: "xml",
		htm: "xml",
		xhtml: "xml",
		xml: "xml",
		svg: "xml",
		plist: "xml",
		vue: "xml",
		xsd: "xml",
		xsl: "xml",
		csproj: "xml",
		fsproj: "xml",
		vbproj: "xml",
		props: "xml",
		storyboard: "xml",
		css: "css",
		scss: "scss",
		sass: "scss",
		less: "less",
		yaml: "yaml",
		yml: "yaml",
		toml: "ini",
		ini: "ini",
		cfg: "ini",
		conf: "ini",
		properties: "ini",
		editorconfig: "ini",
		env: "bash",
		makefile: "makefile",
		mk: "makefile",
		mak: "makefile",
		dockerfile: "dockerfile",
		containerfile: "dockerfile",
		gradle: "groovy",
		groovy: "groovy",
		cmake: "cmake",
		vb: "vbnet",
		proto: "protobuf",
		tf: "ini",
		hcl: "ini",
		nix: "nix",
		diff: "diff",
		patch: "diff",
		wasm: "wasm",
		asm: "x86asm",
		s: "x86asm",
		ex: "elixir",
		exs: "elixir",
		erl: "erlang",
		hs: "haskell",
		clj: "clojure",
		ml: "ocaml",
		fs: "fsharp",
		jl: "julia",
		nim: "nim",
		zig: "zig",
		sol: "solidity",
		tex: "latex"
	};
	var TEXT_EXT = new Set([
		"txt",
		"text",
		"log",
		"out",
		"err",
		"csv",
		"tsv",
		"nfo",
		"rst",
		"adoc",
		"asciidoc",
		"org",
		"srt",
		"vtt",
		"ass",
		"lrc",
		"pem",
		"crt",
		"key",
		"pub",
		"csr",
		"asc",
		"sig",
		"gitignore",
		"gitattributes",
		"gitmodules",
		"npmrc",
		"nvmrc",
		"lock",
		"sum",
		"mod",
		"list",
		"license",
		"readme",
		"changelog",
		"authors",
		"todo",
		"cfg",
		"map",
		"po",
		"pot",
		"strings",
		"rtf"
	]);
	var SPECIAL_NAMES = {
		makefile: {
			kind: "code",
			language: "makefile"
		},
		gnumakefile: {
			kind: "code",
			language: "makefile"
		},
		dockerfile: {
			kind: "code",
			language: "dockerfile"
		},
		containerfile: {
			kind: "code",
			language: "dockerfile"
		},
		gemfile: {
			kind: "code",
			language: "ruby"
		},
		rakefile: {
			kind: "code",
			language: "ruby"
		},
		podfile: {
			kind: "code",
			language: "ruby"
		},
		vagrantfile: {
			kind: "code",
			language: "ruby"
		},
		cmakelists: {
			kind: "code",
			language: "cmake"
		},
		"cmakelists.txt": {
			kind: "code",
			language: "cmake"
		},
		".bashrc": {
			kind: "code",
			language: "bash"
		},
		".zshrc": {
			kind: "code",
			language: "bash"
		},
		".profile": {
			kind: "code",
			language: "bash"
		},
		".env": {
			kind: "code",
			language: "bash"
		},
		"go.mod": { kind: "text" },
		"go.sum": { kind: "text" },
		license: { kind: "text" },
		readme: { kind: "text" },
		"readme.md": { kind: "markdown" }
	};
	var BINARY_EXT = new Set([
		"png",
		"jpg",
		"jpeg",
		"gif",
		"webp",
		"bmp",
		"ico",
		"icns",
		"tif",
		"tiff",
		"heic",
		"heif",
		"avif",
		"psd",
		"ai",
		"raw",
		"cr2",
		"nef",
		"dng",
		"tgs",
		"webm",
		"mp4",
		"m4v",
		"mov",
		"mkv",
		"avi",
		"wmv",
		"flv",
		"3gp",
		"mp3",
		"m4a",
		"aac",
		"ogg",
		"oga",
		"opus",
		"wav",
		"flac",
		"wma",
		"amr",
		"mid",
		"midi",
		"zip",
		"rar",
		"7z",
		"tar",
		"gz",
		"tgz",
		"bz2",
		"xz",
		"zst",
		"lz",
		"lzma",
		"cab",
		"iso",
		"dmg",
		"img",
		"apk",
		"aab",
		"ipa",
		"xapk",
		"deb",
		"rpm",
		"msi",
		"msix",
		"appx",
		"pkg",
		"snap",
		"jar",
		"war",
		"ear",
		"whl",
		"egg",
		"nupkg",
		"crx",
		"xpi",
		"vsix",
		"exe",
		"dll",
		"so",
		"dylib",
		"a",
		"lib",
		"o",
		"obj",
		"class",
		"pyc",
		"pyo",
		"bin",
		"dat",
		"elf",
		"wasm",
		"sys",
		"ko",
		"efi",
		"rom",
		"pdf",
		"doc",
		"docx",
		"xls",
		"xlsx",
		"ppt",
		"pptx",
		"odt",
		"ods",
		"odp",
		"pages",
		"numbers",
		"key",
		"epub",
		"mobi",
		"azw3",
		"djvu",
		"xps",
		"ttf",
		"otf",
		"woff",
		"woff2",
		"eot",
		"sqlite",
		"db",
		"sqlite3",
		"mdb",
		"realm",
		"parquet",
		"avro",
		"pb",
		"onnx",
		"pt",
		"pth",
		"ckpt",
		"safetensors",
		"h5",
		"npy",
		"npz",
		"pkl",
		"pickle",
		"blend",
		"fbx",
		"glb",
		"stl",
		"sketch",
		"fig",
		"xd",
		"kdbx",
		"p12",
		"pfx",
		"der",
		"keystore",
		"jks",
		"torrent"
	]);
	function getExtension(fileName) {
		const base = fileName.trim().split(/[\\/]/).pop() ?? "";
		const dot = base.lastIndexOf(".");
		if (dot <= 0 || dot === base.length - 1) return "";
		return base.slice(dot + 1).toLowerCase();
	}
	function classifyByName(fileName, extHint) {
		const base = (fileName.trim().split(/[\\/]/).pop() ?? "").toLowerCase();
		const ext = getExtension(base) || (extHint ?? "").trim().toLowerCase();
		const special = SPECIAL_NAMES[base] ?? SPECIAL_NAMES[base.replace(/\.[^.]+$/, "")];
		if (special && !(ext && MARKDOWN_EXT.has(ext))) return {
			kind: special.kind,
			language: special.language,
			ext,
			tentative: false
		};
		if (MARKDOWN_EXT.has(ext)) return {
			kind: "markdown",
			ext,
			tentative: false
		};
		if (DIFF_EXT.has(ext)) return {
			kind: "diff",
			ext,
			tentative: false
		};
		if (ext in CODE_EXT) return {
			kind: "code",
			language: CODE_EXT[ext],
			ext,
			tentative: false
		};
		if (TEXT_EXT.has(ext)) return {
			kind: "text",
			ext,
			tentative: true
		};
		if (BINARY_EXT.has(ext)) return {
			kind: "binary",
			ext,
			tentative: false
		};
		return {
			kind: "text",
			ext,
			tentative: true
		};
	}
	var DIFF_GIT_RE = /^diff --git /m;
	var DIFF_HEADER_RE = /^--- [^\n]+\n\+\+\+ [^\n]+/m;
	var DIFF_HUNK_RE = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m;
	function looksLikeDiff(text) {
		const head = text.slice(0, 65536);
		if (DIFF_GIT_RE.test(head)) return true;
		return DIFF_HEADER_RE.test(head) && DIFF_HUNK_RE.test(head);
	}
	function refineByContent(info, text) {
		if (info.kind === "text" && looksLikeDiff(text)) return {
			...info,
			kind: "diff",
			tentative: false
		};
		return {
			...info,
			tentative: false
		};
	}
	var require_core = __commonJSMin(((exports, module) => {
		function deepFreeze(obj) {
			if (obj instanceof Map) obj.clear = obj.delete = obj.set = function() {
				throw new Error("map is read-only");
			};
			else if (obj instanceof Set) obj.add = obj.clear = obj.delete = function() {
				throw new Error("set is read-only");
			};
			Object.freeze(obj);
			Object.getOwnPropertyNames(obj).forEach((name) => {
				const prop = obj[name];
				const type = typeof prop;
				if ((type === "object" || type === "function") && !Object.isFrozen(prop)) deepFreeze(prop);
			});
			return obj;
		}
		var Response = class {
			constructor(mode) {
				if (mode.data === void 0) mode.data = {};
				this.data = mode.data;
				this.isMatchIgnored = false;
			}
			ignoreMatch() {
				this.isMatchIgnored = true;
			}
		};
		function escapeHTML(value) {
			return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
		}
		function inherit$1(original, ...objects) {
			const result = Object.create(null);
			for (const key in original) result[key] = original[key];
			objects.forEach(function(obj) {
				for (const key in obj) result[key] = obj[key];
			});
			return result;
		}
		var SPAN_CLOSE = "</span>";
		var emitsWrappingTags = (node) => {
			return !!node.scope;
		};
		var scopeToCSSClass = (name, { prefix }) => {
			if (name.startsWith("language:")) return name.replace("language:", "language-");
			if (name.includes(".")) {
				const pieces = name.split(".");
				return [`${prefix}${pieces.shift()}`, ...pieces.map((x, i) => `${x}${"_".repeat(i + 1)}`)].join(" ");
			}
			return `${prefix}${name}`;
		};
		var HTMLRenderer = class {
			constructor(parseTree, options) {
				this.buffer = "";
				this.classPrefix = options.classPrefix;
				parseTree.walk(this);
			}
			addText(text) {
				this.buffer += escapeHTML(text);
			}
			openNode(node) {
				if (!emitsWrappingTags(node)) return;
				const className = scopeToCSSClass(node.scope, { prefix: this.classPrefix });
				this.span(className);
			}
			closeNode(node) {
				if (!emitsWrappingTags(node)) return;
				this.buffer += SPAN_CLOSE;
			}
			value() {
				return this.buffer;
			}
			span(className) {
				this.buffer += `<span class="${className}">`;
			}
		};
		var newNode = (opts = {}) => {
			const result = { children: [] };
			Object.assign(result, opts);
			return result;
		};
		var TokenTree = class TokenTree {
			constructor() {
				this.rootNode = newNode();
				this.stack = [this.rootNode];
			}
			get top() {
				return this.stack[this.stack.length - 1];
			}
			get root() {
				return this.rootNode;
			}
			add(node) {
				this.top.children.push(node);
			}
			openNode(scope) {
				const node = newNode({ scope });
				this.add(node);
				this.stack.push(node);
			}
			closeNode() {
				if (this.stack.length > 1) return this.stack.pop();
			}
			closeAllNodes() {
				while (this.closeNode());
			}
			toJSON() {
				return JSON.stringify(this.rootNode, null, 4);
			}
			walk(builder) {
				return this.constructor._walk(builder, this.rootNode);
			}
			static _walk(builder, node) {
				if (typeof node === "string") builder.addText(node);
				else if (node.children) {
					builder.openNode(node);
					node.children.forEach((child) => this._walk(builder, child));
					builder.closeNode(node);
				}
				return builder;
			}
			static _collapse(node) {
				if (typeof node === "string") return;
				if (!node.children) return;
				if (node.children.every((el) => typeof el === "string")) node.children = [node.children.join("")];
				else node.children.forEach((child) => {
					TokenTree._collapse(child);
				});
			}
		};
		var TokenTreeEmitter = class extends TokenTree {
			constructor(options) {
				super();
				this.options = options;
			}
			addText(text) {
				if (text === "") return;
				this.add(text);
			}
			startScope(scope) {
				this.openNode(scope);
			}
			endScope() {
				this.closeNode();
			}
			__addSublanguage(emitter, name) {
				const node = emitter.root;
				if (name) node.scope = `language:${name}`;
				this.add(node);
			}
			toHTML() {
				return new HTMLRenderer(this, this.options).value();
			}
			finalize() {
				this.closeAllNodes();
				return true;
			}
		};
		function source(re) {
			if (!re) return null;
			if (typeof re === "string") return re;
			return re.source;
		}
		function lookahead(re) {
			return concat("(?=", re, ")");
		}
		function anyNumberOfTimes(re) {
			return concat("(?:", re, ")*");
		}
		function optional(re) {
			return concat("(?:", re, ")?");
		}
		function concat(...args) {
			return args.map((x) => source(x)).join("");
		}
		function stripOptionsFromArgs(args) {
			const opts = args[args.length - 1];
			if (typeof opts === "object" && opts.constructor === Object) {
				args.splice(args.length - 1, 1);
				return opts;
			} else return {};
		}
		function either(...args) {
			return "(" + (stripOptionsFromArgs(args).capture ? "" : "?:") + args.map((x) => source(x)).join("|") + ")";
		}
		function countMatchGroups(re) {
			return new RegExp(re.toString() + "|").exec("").length - 1;
		}
		function startsWith(re, lexeme) {
			const match = re && re.exec(lexeme);
			return match && match.index === 0;
		}
		var BACKREF_RE = new RegExp(either(/\[(?:[^\\\]]|\\.)*\]/, /\(\?<(?![=!])[^>]+>/, /\(\?'[^']+'/, /\(\??/, /\\([1-9][0-9]*)/, /\\./));
		function _rewriteBackreferences(regexps, { joinWith }) {
			let numCaptures = 0;
			return regexps.map((regex) => {
				numCaptures += 1;
				const offset = numCaptures;
				let re = source(regex);
				let out = "";
				while (re.length > 0) {
					const match = BACKREF_RE.exec(re);
					if (!match) {
						out += re;
						break;
					}
					out += re.substring(0, match.index);
					re = re.substring(match.index + match[0].length);
					if (match[0][0] === "\\" && match[1]) out += "\\" + String(Number(match[1]) + offset);
					else {
						out += match[0];
						if (match[0] === "(" || /^\(\?[<']/.test(match[0])) numCaptures++;
					}
				}
				return out;
			}).map((re) => `(${re})`).join(joinWith);
		}
		var MATCH_NOTHING_RE = /\b\B/;
		var IDENT_RE = "[a-zA-Z]\\w*";
		var UNDERSCORE_IDENT_RE = "[a-zA-Z_]\\w*";
		var NUMBER_RE = "\\b\\d+(\\.\\d+)?";
		var C_NUMBER_RE = "(-?)(\\b0[xX][a-fA-F0-9]+|(\\b\\d+(\\.\\d*)?|\\.\\d+)([eE][-+]?\\d+)?)";
		var BINARY_NUMBER_RE = "\\b(0b[01]+)";
		var RE_STARTERS_RE = "!|!=|!==|%|%=|&|&&|&=|\\*|\\*=|\\+|\\+=|,|-|-=|/=|/|:|;|<<|<<=|<=|<|===|==|=|>>>=|>>=|>=|>>>|>>|>|\\?|\\[|\\{|\\(|\\^|\\^=|\\||\\|=|\\|\\||~";
		var SHEBANG = (opts = {}) => {
			const beginShebang = /^#![ ]*\//;
			if (opts.binary) opts.begin = concat(beginShebang, /.*\b/, opts.binary, /\b.*/);
			return inherit$1({
				scope: "meta",
				begin: beginShebang,
				end: /$/,
				relevance: 0,
				"on:begin": (m, resp) => {
					if (m.index !== 0) resp.ignoreMatch();
				}
			}, opts);
		};
		var BACKSLASH_ESCAPE = {
			begin: "\\\\[\\s\\S]",
			relevance: 0
		};
		var APOS_STRING_MODE = {
			scope: "string",
			begin: "'",
			end: "'",
			illegal: "\\n",
			contains: [BACKSLASH_ESCAPE]
		};
		var QUOTE_STRING_MODE = {
			scope: "string",
			begin: "\"",
			end: "\"",
			illegal: "\\n",
			contains: [BACKSLASH_ESCAPE]
		};
		var PHRASAL_WORDS_MODE = { begin: /\b(a|an|the|are|I'm|isn't|don't|doesn't|won't|but|just|should|pretty|simply|enough|gonna|going|wtf|so|such|will|you|your|they|like|more)\b/ };
		var COMMENT = function(begin, end, modeOptions = {}) {
			const mode = inherit$1({
				scope: "comment",
				begin,
				end,
				contains: []
			}, modeOptions);
			mode.contains.push({
				scope: "doctag",
				begin: "[ ]*(?=(TODO|FIXME|NOTE|BUG|OPTIMIZE|HACK|XXX):)",
				end: /(TODO|FIXME|NOTE|BUG|OPTIMIZE|HACK|XXX):/,
				excludeBegin: true,
				relevance: 0
			});
			const ENGLISH_WORD = either("I", "a", "is", "so", "us", "to", "at", "if", "in", "it", "on", /[A-Za-z]+['](d|ve|re|ll|t|s|n)/, /[A-Za-z]+[-][a-z]+/, /[A-Za-z][a-z]{2,}/);
			mode.contains.push({ begin: concat(/[ ]+/, "(", ENGLISH_WORD, /[.]?[:]?([.][ ]|[ ])/, "){3}") });
			return mode;
		};
		var C_LINE_COMMENT_MODE = COMMENT("//", "$");
		var C_BLOCK_COMMENT_MODE = COMMENT("/\\*", "\\*/");
		var HASH_COMMENT_MODE = COMMENT("#", "$");
		var NUMBER_MODE = {
			scope: "number",
			begin: NUMBER_RE,
			relevance: 0
		};
		var C_NUMBER_MODE = {
			scope: "number",
			begin: C_NUMBER_RE,
			relevance: 0
		};
		var BINARY_NUMBER_MODE = {
			scope: "number",
			begin: BINARY_NUMBER_RE,
			relevance: 0
		};
		var REGEXP_MODE = {
			scope: "regexp",
			begin: /\/(?=[^/\n]*\/)/,
			end: /\/[gimuy]*/,
			contains: [BACKSLASH_ESCAPE, {
				begin: /\[/,
				end: /\]/,
				relevance: 0,
				contains: [BACKSLASH_ESCAPE]
			}]
		};
		var TITLE_MODE = {
			scope: "title",
			begin: IDENT_RE,
			relevance: 0
		};
		var UNDERSCORE_TITLE_MODE = {
			scope: "title",
			begin: UNDERSCORE_IDENT_RE,
			relevance: 0
		};
		var METHOD_GUARD = {
			begin: "\\.\\s*[a-zA-Z_]\\w*",
			relevance: 0
		};
		var END_SAME_AS_BEGIN = function(mode) {
			return Object.assign(mode, {
				"on:begin": (m, resp) => {
					resp.data._beginMatch = m[1];
				},
				"on:end": (m, resp) => {
					if (resp.data._beginMatch !== m[1]) resp.ignoreMatch();
				}
			});
		};
		var MODES = Object.freeze({
			__proto__: null,
			APOS_STRING_MODE,
			BACKSLASH_ESCAPE,
			BINARY_NUMBER_MODE,
			BINARY_NUMBER_RE,
			COMMENT,
			C_BLOCK_COMMENT_MODE,
			C_LINE_COMMENT_MODE,
			C_NUMBER_MODE,
			C_NUMBER_RE,
			END_SAME_AS_BEGIN,
			HASH_COMMENT_MODE,
			IDENT_RE,
			MATCH_NOTHING_RE,
			METHOD_GUARD,
			NUMBER_MODE,
			NUMBER_RE,
			PHRASAL_WORDS_MODE,
			QUOTE_STRING_MODE,
			REGEXP_MODE,
			RE_STARTERS_RE,
			SHEBANG,
			TITLE_MODE,
			UNDERSCORE_IDENT_RE,
			UNDERSCORE_TITLE_MODE
		});
		function skipIfHasPrecedingDot(match, response) {
			if (match.input[match.index - 1] === ".") response.ignoreMatch();
		}
		function scopeClassName(mode, _parent) {
			if (mode.className !== void 0) {
				mode.scope = mode.className;
				delete mode.className;
			}
		}
		function beginKeywords(mode, parent) {
			if (!parent) return;
			if (!mode.beginKeywords) return;
			mode.begin = "\\b(" + mode.beginKeywords.split(" ").join("|") + ")(?!\\.)(?=\\b|\\s)";
			mode.__beforeBegin = skipIfHasPrecedingDot;
			mode.keywords = mode.keywords || mode.beginKeywords;
			delete mode.beginKeywords;
			if (mode.relevance === void 0) mode.relevance = 0;
		}
		function compileIllegal(mode, _parent) {
			if (!Array.isArray(mode.illegal)) return;
			mode.illegal = either(...mode.illegal);
		}
		function compileMatch(mode, _parent) {
			if (!mode.match) return;
			if (mode.begin || mode.end) throw new Error("begin & end are not supported with match");
			mode.begin = mode.match;
			delete mode.match;
		}
		function compileRelevance(mode, _parent) {
			if (mode.relevance === void 0) mode.relevance = 1;
		}
		var beforeMatchExt = (mode, parent) => {
			if (!mode.beforeMatch) return;
			if (mode.starts) throw new Error("beforeMatch cannot be used with starts");
			const originalMode = Object.assign({}, mode);
			Object.keys(mode).forEach((key) => {
				delete mode[key];
			});
			mode.keywords = originalMode.keywords;
			mode.begin = concat(originalMode.beforeMatch, lookahead(originalMode.begin));
			mode.starts = {
				relevance: 0,
				contains: [Object.assign(originalMode, { endsParent: true })]
			};
			mode.relevance = 0;
			delete originalMode.beforeMatch;
		};
		var COMMON_KEYWORDS = [
			"of",
			"and",
			"for",
			"in",
			"not",
			"or",
			"if",
			"then",
			"parent",
			"list",
			"value"
		];
		var DEFAULT_KEYWORD_SCOPE = "keyword";
		function compileKeywords(rawKeywords, caseInsensitive, scopeName = DEFAULT_KEYWORD_SCOPE) {
			const compiledKeywords = Object.create(null);
			if (typeof rawKeywords === "string") compileList(scopeName, rawKeywords.split(" "));
			else if (Array.isArray(rawKeywords)) compileList(scopeName, rawKeywords);
			else Object.keys(rawKeywords).forEach(function(scopeName) {
				Object.assign(compiledKeywords, compileKeywords(rawKeywords[scopeName], caseInsensitive, scopeName));
			});
			return compiledKeywords;
			function compileList(scopeName, keywordList) {
				if (caseInsensitive) keywordList = keywordList.map((x) => x.toLowerCase());
				keywordList.forEach(function(keyword) {
					const pair = keyword.split("|");
					compiledKeywords[pair[0]] = [scopeName, scoreForKeyword(pair[0], pair[1])];
				});
			}
		}
		function scoreForKeyword(keyword, providedScore) {
			if (providedScore) return Number(providedScore);
			return commonKeyword(keyword) ? 0 : 1;
		}
		function commonKeyword(keyword) {
			return COMMON_KEYWORDS.includes(keyword.toLowerCase());
		}
		var seenDeprecations = {};
		var error = (message) => {
			console.error(message);
		};
		var warn = (message, ...args) => {
			console.log(`WARN: ${message}`, ...args);
		};
		var deprecated = (version, message) => {
			if (seenDeprecations[`${version}/${message}`]) return;
			console.log(`Deprecated as of ${version}. ${message}`);
			seenDeprecations[`${version}/${message}`] = true;
		};
		var MultiClassError = new Error();
		function remapScopeNames(mode, regexes, { key }) {
			let offset = 0;
			const scopeNames = mode[key];
			const emit = {};
			const positions = {};
			for (let i = 1; i <= regexes.length; i++) {
				positions[i + offset] = scopeNames[i];
				emit[i + offset] = true;
				offset += countMatchGroups(regexes[i - 1]);
			}
			mode[key] = positions;
			mode[key]._emit = emit;
			mode[key]._multi = true;
		}
		function beginMultiClass(mode) {
			if (!Array.isArray(mode.begin)) return;
			if (mode.skip || mode.excludeBegin || mode.returnBegin) {
				error("skip, excludeBegin, returnBegin not compatible with beginScope: {}");
				throw MultiClassError;
			}
			if (typeof mode.beginScope !== "object" || mode.beginScope === null) {
				error("beginScope must be object");
				throw MultiClassError;
			}
			remapScopeNames(mode, mode.begin, { key: "beginScope" });
			mode.begin = _rewriteBackreferences(mode.begin, { joinWith: "" });
		}
		function endMultiClass(mode) {
			if (!Array.isArray(mode.end)) return;
			if (mode.skip || mode.excludeEnd || mode.returnEnd) {
				error("skip, excludeEnd, returnEnd not compatible with endScope: {}");
				throw MultiClassError;
			}
			if (typeof mode.endScope !== "object" || mode.endScope === null) {
				error("endScope must be object");
				throw MultiClassError;
			}
			remapScopeNames(mode, mode.end, { key: "endScope" });
			mode.end = _rewriteBackreferences(mode.end, { joinWith: "" });
		}
		function scopeSugar(mode) {
			if (mode.scope && typeof mode.scope === "object" && mode.scope !== null) {
				mode.beginScope = mode.scope;
				delete mode.scope;
			}
		}
		function MultiClass(mode) {
			scopeSugar(mode);
			if (typeof mode.beginScope === "string") mode.beginScope = { _wrap: mode.beginScope };
			if (typeof mode.endScope === "string") mode.endScope = { _wrap: mode.endScope };
			beginMultiClass(mode);
			endMultiClass(mode);
		}
		function compileLanguage(language) {
			function langRe(value, global) {
				return new RegExp(source(value), "m" + (language.case_insensitive ? "i" : "") + (language.unicodeRegex ? "u" : "") + (global ? "g" : ""));
			}
			class MultiRegex {
				constructor() {
					this.matchIndexes = {};
					this.regexes = [];
					this.matchAt = 1;
					this.position = 0;
				}
				addRule(re, opts) {
					opts.position = this.position++;
					this.matchIndexes[this.matchAt] = opts;
					this.regexes.push([opts, re]);
					this.matchAt += countMatchGroups(re) + 1;
				}
				compile() {
					if (this.regexes.length === 0) this.exec = () => null;
					const terminators = this.regexes.map((el) => el[1]);
					this.matcherRe = langRe(_rewriteBackreferences(terminators, { joinWith: "|" }), true);
					this.lastIndex = 0;
				}
				exec(s) {
					this.matcherRe.lastIndex = this.lastIndex;
					const match = this.matcherRe.exec(s);
					if (!match) return null;
					const i = match.findIndex((el, i) => i > 0 && el !== void 0);
					const matchData = this.matchIndexes[i];
					match.splice(0, i);
					return Object.assign(match, matchData);
				}
			}
			class ResumableMultiRegex {
				constructor() {
					this.rules = [];
					this.multiRegexes = [];
					this.count = 0;
					this.lastIndex = 0;
					this.regexIndex = 0;
				}
				getMatcher(index) {
					if (this.multiRegexes[index]) return this.multiRegexes[index];
					const matcher = new MultiRegex();
					this.rules.slice(index).forEach(([re, opts]) => matcher.addRule(re, opts));
					matcher.compile();
					this.multiRegexes[index] = matcher;
					return matcher;
				}
				resumingScanAtSamePosition() {
					return this.regexIndex !== 0;
				}
				considerAll() {
					this.regexIndex = 0;
				}
				addRule(re, opts) {
					this.rules.push([re, opts]);
					if (opts.type === "begin") this.count++;
				}
				exec(s) {
					const m = this.getMatcher(this.regexIndex);
					m.lastIndex = this.lastIndex;
					let result = m.exec(s);
					if (this.resumingScanAtSamePosition()) {
						if (result && result.index === this.lastIndex);
						else {
							const m2 = this.getMatcher(0);
							m2.lastIndex = this.lastIndex + 1;
							result = m2.exec(s);
						}
					}
					if (result) {
						this.regexIndex += result.position + 1;
						if (this.regexIndex === this.count) this.considerAll();
					}
					return result;
				}
			}
			function buildModeRegex(mode) {
				const mm = new ResumableMultiRegex();
				mode.contains.forEach((term) => mm.addRule(term.begin, {
					rule: term,
					type: "begin"
				}));
				if (mode.terminatorEnd) mm.addRule(mode.terminatorEnd, { type: "end" });
				if (mode.illegal) mm.addRule(mode.illegal, { type: "illegal" });
				return mm;
			}
			function compileMode(mode, parent) {
				const cmode = mode;
				if (mode.isCompiled) return cmode;
				[
					scopeClassName,
					compileMatch,
					MultiClass,
					beforeMatchExt
				].forEach((ext) => ext(mode, parent));
				language.compilerExtensions.forEach((ext) => ext(mode, parent));
				mode.__beforeBegin = null;
				[
					beginKeywords,
					compileIllegal,
					compileRelevance
				].forEach((ext) => ext(mode, parent));
				mode.isCompiled = true;
				let keywordPattern = null;
				if (typeof mode.keywords === "object" && mode.keywords.$pattern) {
					mode.keywords = Object.assign({}, mode.keywords);
					keywordPattern = mode.keywords.$pattern;
					delete mode.keywords.$pattern;
				}
				keywordPattern = keywordPattern || /\w+/;
				if (mode.keywords) mode.keywords = compileKeywords(mode.keywords, language.case_insensitive);
				cmode.keywordPatternRe = langRe(keywordPattern, true);
				if (parent) {
					if (!mode.begin) mode.begin = /\B|\b/;
					cmode.beginRe = langRe(cmode.begin);
					if (!mode.end && !mode.endsWithParent) mode.end = /\B|\b/;
					if (mode.end) cmode.endRe = langRe(cmode.end);
					cmode.terminatorEnd = source(cmode.end) || "";
					if (mode.endsWithParent && parent.terminatorEnd) cmode.terminatorEnd += (mode.end ? "|" : "") + parent.terminatorEnd;
				}
				if (mode.illegal) cmode.illegalRe = langRe(mode.illegal);
				if (!mode.contains) mode.contains = [];
				mode.contains = [].concat(...mode.contains.map(function(c) {
					return expandOrCloneMode(c === "self" ? mode : c);
				}));
				mode.contains.forEach(function(c) {
					compileMode(c, cmode);
				});
				if (mode.starts) compileMode(mode.starts, parent);
				cmode.matcher = buildModeRegex(cmode);
				return cmode;
			}
			if (!language.compilerExtensions) language.compilerExtensions = [];
			if (language.contains && language.contains.includes("self")) throw new Error("ERR: contains `self` is not supported at the top-level of a language.  See documentation.");
			language.classNameAliases = inherit$1(language.classNameAliases || {});
			return compileMode(language);
		}
		function dependencyOnParent(mode) {
			if (!mode) return false;
			return mode.endsWithParent || dependencyOnParent(mode.starts);
		}
		function expandOrCloneMode(mode) {
			if (mode.variants && !mode.cachedVariants) mode.cachedVariants = mode.variants.map(function(variant) {
				return inherit$1(mode, { variants: null }, variant);
			});
			if (mode.cachedVariants) return mode.cachedVariants;
			if (dependencyOnParent(mode)) return inherit$1(mode, { starts: mode.starts ? inherit$1(mode.starts) : null });
			if (Object.isFrozen(mode)) return inherit$1(mode);
			return mode;
		}
		var version = "11.12.0";
		var HTMLInjectionError = class extends Error {
			constructor(reason, html) {
				super(reason);
				this.name = "HTMLInjectionError";
				this.html = html;
			}
		};
		var escape = escapeHTML;
		var inherit = inherit$1;
		var NO_MATCH = Symbol("nomatch");
		var MAX_KEYWORD_HITS = 7;
		var HLJS = function(hljs) {
			const languages = Object.create(null);
			const aliases = Object.create(null);
			const plugins = [];
			let SAFE_MODE = true;
			const LANGUAGE_NOT_FOUND = "Could not find the language '{}', did you forget to load/include a language module?";
			const PLAINTEXT_LANGUAGE = {
				disableAutodetect: true,
				name: "Plain text",
				contains: []
			};
			let options = {
				ignoreUnescapedHTML: false,
				throwUnescapedHTML: false,
				noHighlightRe: /^(no-?highlight)$/i,
				languageDetectRe: /\blang(?:uage)?-([\w-]+)\b/i,
				classPrefix: "hljs-",
				cssSelector: "pre code",
				languages: null,
				__emitter: TokenTreeEmitter
			};
			function shouldNotHighlight(languageName) {
				return options.noHighlightRe.test(languageName);
			}
			function blockLanguage(block) {
				let classes = block.className + " ";
				classes += block.parentNode ? block.parentNode.className : "";
				const match = options.languageDetectRe.exec(classes);
				if (match) {
					const language = getLanguage(match[1]);
					if (!language) {
						warn(LANGUAGE_NOT_FOUND.replace("{}", match[1]));
						warn("Falling back to no-highlight mode for this block.", block);
					}
					return language ? match[1] : "no-highlight";
				}
				return classes.split(/\s+/).find((_class) => shouldNotHighlight(_class) || getLanguage(_class));
			}
			function highlight(codeOrLanguageName, optionsOrCode, ignoreIllegals) {
				let code = "";
				let languageName = "";
				if (typeof optionsOrCode === "object") {
					code = codeOrLanguageName;
					ignoreIllegals = optionsOrCode.ignoreIllegals;
					languageName = optionsOrCode.language;
				} else {
					deprecated("10.7.0", "highlight(lang, code, ...args) has been deprecated.");
					deprecated("10.7.0", "Please use highlight(code, options) instead.\nhttps://github.com/highlightjs/highlight.js/issues/2277");
					languageName = codeOrLanguageName;
					code = optionsOrCode;
				}
				if (ignoreIllegals === void 0) ignoreIllegals = true;
				const context = {
					code,
					language: languageName
				};
				fire("before:highlight", context);
				const result = context.result ? context.result : _highlight(context.language, context.code, ignoreIllegals);
				result.code = context.code;
				fire("after:highlight", result);
				return result;
			}
			function _highlight(languageName, codeToHighlight, ignoreIllegals, continuation) {
				const keywordHits = Object.create(null);
				function keywordData(mode, matchText) {
					return mode.keywords[matchText];
				}
				function processKeywords() {
					if (!top.keywords) {
						emitter.addText(modeBuffer);
						return;
					}
					let lastIndex = 0;
					top.keywordPatternRe.lastIndex = 0;
					let match = top.keywordPatternRe.exec(modeBuffer);
					let buf = "";
					while (match) {
						buf += modeBuffer.substring(lastIndex, match.index);
						const word = language.case_insensitive ? match[0].toLowerCase() : match[0];
						const data = keywordData(top, word);
						if (data) {
							const [kind, keywordRelevance] = data;
							emitter.addText(buf);
							buf = "";
							keywordHits[word] = (keywordHits[word] || 0) + 1;
							if (keywordHits[word] <= MAX_KEYWORD_HITS) relevance += keywordRelevance;
							if (kind.startsWith("_")) buf += match[0];
							else {
								const cssClass = language.classNameAliases[kind] || kind;
								emitKeyword(match[0], cssClass);
							}
						} else buf += match[0];
						lastIndex = top.keywordPatternRe.lastIndex;
						match = top.keywordPatternRe.exec(modeBuffer);
					}
					buf += modeBuffer.substring(lastIndex);
					emitter.addText(buf);
				}
				function processSubLanguage() {
					if (modeBuffer === "") return;
					let result = null;
					if (typeof top.subLanguage === "string") {
						if (!languages[top.subLanguage]) {
							emitter.addText(modeBuffer);
							return;
						}
						result = _highlight(top.subLanguage, modeBuffer, true, continuations[top.subLanguage]);
						continuations[top.subLanguage] = result._top;
					} else result = highlightAuto(modeBuffer, top.subLanguage.length ? top.subLanguage : null);
					if (top.relevance > 0) relevance += result.relevance;
					emitter.__addSublanguage(result._emitter, result.language);
				}
				function processBuffer() {
					if (top.subLanguage != null) processSubLanguage();
					else processKeywords();
					modeBuffer = "";
				}
				function emitKeyword(keyword, scope) {
					if (keyword === "") return;
					emitter.startScope(scope);
					emitter.addText(keyword);
					emitter.endScope();
				}
				function emitMultiClass(scope, match) {
					let i = 1;
					const max = match.length - 1;
					while (i <= max) {
						if (!scope._emit[i]) {
							i++;
							continue;
						}
						const klass = language.classNameAliases[scope[i]] || scope[i];
						const text = match[i];
						if (klass) emitKeyword(text, klass);
						else {
							modeBuffer = text;
							processKeywords();
							modeBuffer = "";
						}
						i++;
					}
				}
				function startNewMode(mode, match) {
					if (mode.scope && typeof mode.scope === "string") emitter.openNode(language.classNameAliases[mode.scope] || mode.scope);
					if (mode.beginScope) {
						if (mode.beginScope._wrap) {
							emitKeyword(modeBuffer, language.classNameAliases[mode.beginScope._wrap] || mode.beginScope._wrap);
							modeBuffer = "";
						} else if (mode.beginScope._multi) {
							emitMultiClass(mode.beginScope, match);
							modeBuffer = "";
						}
					}
					top = Object.create(mode, { parent: { value: top } });
					return top;
				}
				function endOfMode(mode, match, matchPlusRemainder) {
					let matched = startsWith(mode.endRe, matchPlusRemainder);
					if (matched) {
						if (mode["on:end"]) {
							const resp = new Response(mode);
							mode["on:end"](match, resp);
							if (resp.isMatchIgnored) matched = false;
						}
						if (matched) {
							while (mode.endsParent && mode.parent) mode = mode.parent;
							return mode;
						}
					}
					if (mode.endsWithParent) return endOfMode(mode.parent, match, matchPlusRemainder);
				}
				function doIgnore(lexeme) {
					if (top.matcher.regexIndex === 0) {
						modeBuffer += lexeme[0];
						return 1;
					} else {
						resumeScanAtSamePosition = true;
						return 0;
					}
				}
				function doBeginMatch(match) {
					const lexeme = match[0];
					const newMode = match.rule;
					const resp = new Response(newMode);
					const beforeCallbacks = [newMode.__beforeBegin, newMode["on:begin"]];
					for (const cb of beforeCallbacks) {
						if (!cb) continue;
						cb(match, resp);
						if (resp.isMatchIgnored) return doIgnore(lexeme);
					}
					if (newMode.skip) modeBuffer += lexeme;
					else {
						if (newMode.excludeBegin) modeBuffer += lexeme;
						processBuffer();
						if (!newMode.returnBegin && !newMode.excludeBegin) modeBuffer = lexeme;
					}
					startNewMode(newMode, match);
					return newMode.returnBegin ? 0 : lexeme.length;
				}
				function doEndMatch(match) {
					const lexeme = match[0];
					const matchPlusRemainder = codeToHighlight.substring(match.index);
					const endMode = endOfMode(top, match, matchPlusRemainder);
					if (!endMode) return NO_MATCH;
					const origin = top;
					if (top.endScope && top.endScope._wrap) {
						processBuffer();
						emitKeyword(lexeme, top.endScope._wrap);
					} else if (top.endScope && top.endScope._multi) {
						processBuffer();
						emitMultiClass(top.endScope, match);
					} else if (origin.skip) modeBuffer += lexeme;
					else {
						if (!(origin.returnEnd || origin.excludeEnd)) modeBuffer += lexeme;
						processBuffer();
						if (origin.excludeEnd) modeBuffer = lexeme;
					}
					do {
						if (top.scope) emitter.closeNode();
						if (!top.skip && !top.subLanguage) relevance += top.relevance;
						top = top.parent;
					} while (top !== endMode.parent);
					if (endMode.starts) startNewMode(endMode.starts, match);
					return origin.returnEnd ? 0 : lexeme.length;
				}
				function processContinuations() {
					const list = [];
					for (let current = top; current !== language; current = current.parent) if (current.scope) list.unshift(current.scope);
					list.forEach((item) => emitter.openNode(item));
				}
				let lastMatch = {};
				function processLexeme(textBeforeMatch, match) {
					const lexeme = match && match[0];
					modeBuffer += textBeforeMatch;
					if (lexeme == null) {
						processBuffer();
						return 0;
					}
					if (lastMatch.type === "begin" && match.type === "end" && lastMatch.index === match.index && lexeme === "") {
						modeBuffer += codeToHighlight.slice(match.index, match.index + 1);
						if (!SAFE_MODE) {
							const err = new Error(`0 width match regex (${languageName})`);
							err.languageName = languageName;
							err.badRule = lastMatch.rule;
							throw err;
						}
						return 1;
					}
					lastMatch = match;
					if (match.type === "begin") return doBeginMatch(match);
					else if (match.type === "illegal" && !ignoreIllegals) {
						const err = new Error("Illegal lexeme \"" + lexeme + "\" for mode \"" + (top.scope || "<unnamed>") + "\"");
						err.mode = top;
						throw err;
					} else if (match.type === "end") {
						const processed = doEndMatch(match);
						if (processed !== NO_MATCH) return processed;
					}
					if (match.type === "illegal" && lexeme === "") {
						if (match.index === codeToHighlight.length);
						else modeBuffer += "\n";
						return 1;
					}
					if (iterations > 1e5 && iterations > match.index * 3) throw new Error("potential infinite loop, way more iterations than matches");
					modeBuffer += lexeme;
					return lexeme.length;
				}
				const language = getLanguage(languageName);
				if (!language) {
					error(LANGUAGE_NOT_FOUND.replace("{}", languageName));
					throw new Error("Unknown language: \"" + languageName + "\"");
				}
				const md = compileLanguage(language);
				let result = "";
				let top = continuation || md;
				const continuations = {};
				const emitter = new options.__emitter(options);
				processContinuations();
				let modeBuffer = "";
				let relevance = 0;
				let index = 0;
				let iterations = 0;
				let resumeScanAtSamePosition = false;
				try {
					if (!language.__emitTokens) {
						top.matcher.considerAll();
						for (;;) {
							iterations++;
							if (resumeScanAtSamePosition) resumeScanAtSamePosition = false;
							else top.matcher.considerAll();
							top.matcher.lastIndex = index;
							const match = top.matcher.exec(codeToHighlight);
							if (!match) break;
							const processedCount = processLexeme(codeToHighlight.substring(index, match.index), match);
							index = match.index + processedCount;
						}
						processLexeme(codeToHighlight.substring(index));
					} else language.__emitTokens(codeToHighlight, emitter);
					emitter.finalize();
					result = emitter.toHTML();
					return {
						language: languageName,
						value: result,
						relevance,
						illegal: false,
						_emitter: emitter,
						_top: top
					};
				} catch (err) {
					if (err.message && err.message.includes("Illegal")) return {
						language: languageName,
						value: escape(codeToHighlight),
						illegal: true,
						relevance: 0,
						_illegalBy: {
							message: err.message,
							index,
							context: codeToHighlight.slice(index - 100, index + 100),
							mode: err.mode,
							resultSoFar: result
						},
						_emitter: emitter
					};
					else if (SAFE_MODE) return {
						language: languageName,
						value: escape(codeToHighlight),
						illegal: false,
						relevance: 0,
						errorRaised: err,
						_emitter: emitter,
						_top: top
					};
					else throw err;
				}
			}
			function justTextHighlightResult(code) {
				const result = {
					value: escape(code),
					illegal: false,
					relevance: 0,
					_top: PLAINTEXT_LANGUAGE,
					_emitter: new options.__emitter(options)
				};
				result._emitter.addText(code);
				return result;
			}
			function highlightAuto(code, languageSubset) {
				languageSubset = languageSubset || options.languages || Object.keys(languages);
				const plaintext = justTextHighlightResult(code);
				const results = languageSubset.filter(getLanguage).filter(autoDetection).map((name) => _highlight(name, code, false));
				results.unshift(plaintext);
				const [best, secondBest] = results.sort((a, b) => {
					if (a.relevance !== b.relevance) return b.relevance - a.relevance;
					if (a.language && b.language) {
						if (getLanguage(a.language).supersetOf === b.language) return 1;
						else if (getLanguage(b.language).supersetOf === a.language) return -1;
					}
					return 0;
				});
				const result = best;
				result.secondBest = secondBest;
				return result;
			}
			function updateClassName(element, currentLang, resultLang) {
				const language = currentLang && aliases[currentLang] || resultLang;
				element.classList.add("hljs");
				element.classList.add(`language-${language}`);
			}
			function highlightElement(element) {
				let node = null;
				const language = blockLanguage(element);
				if (shouldNotHighlight(language)) return;
				fire("before:highlightElement", {
					el: element,
					language
				});
				if (element.dataset.highlighted) {
					console.log("Element previously highlighted. To highlight again, first unset `dataset.highlighted`.", element);
					return;
				}
				if (element.children.length > 0) {
					if (!options.ignoreUnescapedHTML) {
						console.warn("One of your code blocks includes unescaped HTML. This is a potentially serious security risk.");
						console.warn("https://github.com/highlightjs/highlight.js/wiki/security");
						console.warn("The element with unescaped HTML:");
						console.warn(element);
					}
					if (options.throwUnescapedHTML) throw new HTMLInjectionError("One of your code blocks includes unescaped HTML.", element.innerHTML);
				}
				node = element;
				const text = node.textContent;
				const result = language ? highlight(text, {
					language,
					ignoreIllegals: true
				}) : highlightAuto(text);
				element.innerHTML = result.value;
				element.dataset.highlighted = "yes";
				updateClassName(element, language, result.language);
				element.result = {
					language: result.language,
					re: result.relevance,
					relevance: result.relevance
				};
				if (result.secondBest) element.secondBest = {
					language: result.secondBest.language,
					relevance: result.secondBest.relevance
				};
				fire("after:highlightElement", {
					el: element,
					result,
					text
				});
			}
			function configure(userOptions) {
				options = inherit(options, userOptions);
			}
			const initHighlighting = () => {
				highlightAll();
				deprecated("10.6.0", "initHighlighting() deprecated.  Use highlightAll() now.");
			};
			function initHighlightingOnLoad() {
				highlightAll();
				deprecated("10.6.0", "initHighlightingOnLoad() deprecated.  Use highlightAll() now.");
			}
			let wantsHighlight = false;
			function highlightAll() {
				function boot() {
					highlightAll();
				}
				if (document.readyState === "loading") {
					if (!wantsHighlight) window.addEventListener("DOMContentLoaded", boot, false);
					wantsHighlight = true;
					return;
				}
				document.querySelectorAll(options.cssSelector).forEach(highlightElement);
			}
			function registerLanguage(languageName, languageDefinition) {
				let lang = null;
				try {
					lang = languageDefinition(hljs);
				} catch (error$1) {
					error("Language definition for '{}' could not be registered.".replace("{}", languageName));
					if (!SAFE_MODE) throw error$1;
					else error(error$1);
					lang = PLAINTEXT_LANGUAGE;
				}
				if (!lang.name) lang.name = languageName;
				languages[languageName] = lang;
				lang.rawDefinition = languageDefinition.bind(null, hljs);
				if (lang.aliases) registerAliases(lang.aliases, { languageName });
			}
			function unregisterLanguage(languageName) {
				delete languages[languageName];
				for (const alias of Object.keys(aliases)) if (aliases[alias] === languageName) delete aliases[alias];
			}
			function listLanguages() {
				return Object.keys(languages);
			}
			function getLanguage(name) {
				name = (name || "").toLowerCase();
				return languages[name] || languages[aliases[name]];
			}
			function registerAliases(aliasList, { languageName }) {
				if (typeof aliasList === "string") aliasList = [aliasList];
				aliasList.forEach((alias) => {
					aliases[alias.toLowerCase()] = languageName;
				});
			}
			function autoDetection(name) {
				const lang = getLanguage(name);
				return lang && !lang.disableAutodetect;
			}
			function upgradePluginAPI(plugin) {
				if (plugin["before:highlightBlock"] && !plugin["before:highlightElement"]) plugin["before:highlightElement"] = (data) => {
					plugin["before:highlightBlock"](Object.assign({ block: data.el }, data));
				};
				if (plugin["after:highlightBlock"] && !plugin["after:highlightElement"]) plugin["after:highlightElement"] = (data) => {
					plugin["after:highlightBlock"](Object.assign({ block: data.el }, data));
				};
			}
			function addPlugin(plugin) {
				upgradePluginAPI(plugin);
				plugins.push(plugin);
			}
			function removePlugin(plugin) {
				const index = plugins.indexOf(plugin);
				if (index !== -1) plugins.splice(index, 1);
			}
			function fire(event, args) {
				const cb = event;
				plugins.forEach(function(plugin) {
					if (plugin[cb]) plugin[cb](args);
				});
			}
			function deprecateHighlightBlock(el) {
				deprecated("10.7.0", "highlightBlock will be removed entirely in v12.0");
				deprecated("10.7.0", "Please use highlightElement now.");
				return highlightElement(el);
			}
			Object.assign(hljs, {
				highlight,
				highlightAuto,
				highlightAll,
				highlightElement,
				highlightBlock: deprecateHighlightBlock,
				configure,
				initHighlighting,
				initHighlightingOnLoad,
				registerLanguage,
				unregisterLanguage,
				listLanguages,
				getLanguage,
				registerAliases,
				autoDetection,
				inherit,
				addPlugin,
				removePlugin
			});
			hljs.debugMode = function() {
				SAFE_MODE = false;
			};
			hljs.safeMode = function() {
				SAFE_MODE = true;
			};
			hljs.versionString = version;
			hljs.regex = {
				concat,
				lookahead,
				either,
				optional,
				anyNumberOfTimes
			};
			for (const key in MODES) if (typeof MODES[key] === "object") deepFreeze(MODES[key]);
			Object.assign(hljs, MODES);
			return hljs;
		};
		var highlight = HLJS({});
		highlight.newInstance = () => HLJS({});
		module.exports = highlight;
		highlight.HighlightJS = highlight;
		highlight.default = highlight;
	}));
	var require_xml = __commonJSMin(((exports, module) => {
		function xml(hljs) {
			const regex = hljs.regex;
			const TAG_NAME_RE = regex.concat(/[\p{L}_]/u, regex.optional(/[\p{L}0-9_.-]*:/u), /[\p{L}0-9_.-]*/u);
			const XML_IDENT_RE = /[\p{L}0-9._:-]+/u;
			const XML_ENTITIES = {
				className: "symbol",
				begin: /&[a-z]+;|&#[0-9]+;|&#x[a-f0-9]+;/
			};
			const XML_META_KEYWORDS = {
				begin: /\s/,
				contains: [{
					className: "keyword",
					begin: /#?[a-z_][a-z1-9_-]+/,
					illegal: /\n/
				}]
			};
			const XML_META_PAR_KEYWORDS = hljs.inherit(XML_META_KEYWORDS, {
				begin: /\(/,
				end: /\)/
			});
			const APOS_META_STRING_MODE = hljs.inherit(hljs.APOS_STRING_MODE, { className: "string" });
			const QUOTE_META_STRING_MODE = hljs.inherit(hljs.QUOTE_STRING_MODE, { className: "string" });
			const TAG_INTERNALS = {
				endsWithParent: true,
				illegal: /</,
				relevance: 0,
				contains: [{
					className: "attr",
					begin: XML_IDENT_RE,
					relevance: 0
				}, {
					begin: /=\s*/,
					relevance: 0,
					contains: [{
						className: "string",
						endsParent: true,
						variants: [
							{
								begin: /"/,
								end: /"/,
								contains: [XML_ENTITIES]
							},
							{
								begin: /'/,
								end: /'/,
								contains: [XML_ENTITIES]
							},
							{ begin: /[^\s"'=<>`]+/ }
						]
					}]
				}]
			};
			return {
				name: "HTML, XML",
				aliases: [
					"html",
					"xhtml",
					"rss",
					"atom",
					"xjb",
					"xsd",
					"xsl",
					"plist",
					"wsf",
					"svg"
				],
				case_insensitive: true,
				unicodeRegex: true,
				contains: [
					{
						className: "meta",
						begin: /<![a-z]/,
						end: />/,
						relevance: 10,
						contains: [
							XML_META_KEYWORDS,
							QUOTE_META_STRING_MODE,
							APOS_META_STRING_MODE,
							XML_META_PAR_KEYWORDS,
							{
								begin: /\[/,
								end: /\]/,
								contains: [{
									className: "meta",
									begin: /<![a-z]/,
									end: />/,
									contains: [
										XML_META_KEYWORDS,
										XML_META_PAR_KEYWORDS,
										QUOTE_META_STRING_MODE,
										APOS_META_STRING_MODE
									]
								}]
							}
						]
					},
					hljs.COMMENT(/<!--/, /-->/, { relevance: 10 }),
					{
						begin: /<!\[CDATA\[/,
						end: /\]\]>/,
						relevance: 10
					},
					XML_ENTITIES,
					{
						className: "meta",
						end: /\?>/,
						variants: [{
							begin: /<\?xml/,
							relevance: 10,
							contains: [QUOTE_META_STRING_MODE]
						}, { begin: /<\?[a-z][a-z0-9]+/ }]
					},
					{
						className: "tag",
						begin: /<style(?=\s|>)/,
						end: />/,
						keywords: { name: "style" },
						contains: [TAG_INTERNALS],
						starts: {
							end: /<\/style>/,
							returnEnd: true,
							subLanguage: "css"
						}
					},
					{
						className: "tag",
						begin: /<script(?=\s|>)/,
						end: />/,
						keywords: { name: "script" },
						contains: [TAG_INTERNALS],
						starts: {
							end: /<\/script>/,
							returnEnd: true,
							subLanguage: "javascript"
						}
					},
					{
						className: "tag",
						begin: /<>|<\/>/
					},
					{
						className: "tag",
						begin: regex.concat(/</, regex.lookahead(regex.concat(TAG_NAME_RE, regex.either(/\/>/, />/, /\s/)))),
						end: /\/?>/,
						contains: [{
							className: "name",
							begin: TAG_NAME_RE,
							relevance: 0,
							starts: TAG_INTERNALS
						}]
					},
					{
						className: "tag",
						begin: regex.concat(/<\//, regex.lookahead(regex.concat(TAG_NAME_RE, />/))),
						contains: [{
							className: "name",
							begin: TAG_NAME_RE,
							relevance: 0
						}, {
							begin: />/,
							relevance: 0,
							endsParent: true
						}]
					}
				]
			};
		}
		module.exports = xml;
	}));
	var require_bash = __commonJSMin(((exports, module) => {
		function bash(hljs) {
			const regex = hljs.regex;
			const VAR = {};
			const BRACED_VAR = {
				begin: /\$\{/,
				end: /\}/,
				contains: ["self", {
					begin: /:-/,
					contains: [VAR]
				}]
			};
			Object.assign(VAR, {
				className: "variable",
				variants: [{ begin: regex.concat(/\$[\w\d#@][\w\d_]*/, `(?![\\w\\d])(?![$])`) }, BRACED_VAR]
			});
			const SUBST = {
				className: "subst",
				begin: /\$\(/,
				end: /\)/,
				contains: [hljs.BACKSLASH_ESCAPE]
			};
			const COMMENT = hljs.inherit(hljs.COMMENT(), {
				match: [/(^|\s)/, /#.*$/],
				scope: { 2: "comment" }
			});
			const HERE_DOC = {
				begin: /<<-?\s*(?=\w+)/,
				starts: { contains: [hljs.END_SAME_AS_BEGIN({
					begin: /(\w+)/,
					end: /(\w+)/,
					className: "string"
				})] }
			};
			const QUOTE_STRING = {
				className: "string",
				begin: /"/,
				end: /"/,
				contains: [
					hljs.BACKSLASH_ESCAPE,
					VAR,
					SUBST
				]
			};
			SUBST.contains.push(QUOTE_STRING);
			const ESCAPED_QUOTE = { match: /\\"/ };
			const APOS_STRING = {
				className: "string",
				begin: /'/,
				end: /'/
			};
			const ESCAPED_APOS = { match: /\\'/ };
			const ARITHMETIC = {
				begin: /\$?\(\(/,
				end: /\)\)/,
				contains: [
					{
						begin: /\d+#[0-9a-f]+/,
						className: "number"
					},
					hljs.NUMBER_MODE,
					VAR
				]
			};
			const KNOWN_SHEBANG = hljs.SHEBANG({
				binary: `(${[
					"fish",
					"bash",
					"zsh",
					"sh",
					"csh",
					"ksh",
					"tcsh",
					"dash",
					"scsh"
				].join("|")})`,
				relevance: 10
			});
			const FUNCTION = {
				className: "function",
				begin: /\w[\w\d_]*\s*\(\s*\)\s*\{/,
				returnBegin: true,
				contains: [hljs.inherit(hljs.TITLE_MODE, { begin: /\w[\w\d_]*/ })],
				relevance: 0
			};
			const KEYWORDS = [
				"if",
				"then",
				"else",
				"elif",
				"fi",
				"time",
				"for",
				"while",
				"until",
				"in",
				"do",
				"done",
				"case",
				"esac",
				"coproc",
				"function",
				"select"
			];
			const LITERALS = ["true", "false"];
			const PATH_MODE = { match: /(\/[a-z._-]+)+/ };
			const SHELL_BUILT_INS = [
				"break",
				"cd",
				"continue",
				"eval",
				"exec",
				"exit",
				"export",
				"getopts",
				"hash",
				"pwd",
				"readonly",
				"return",
				"shift",
				"test",
				"times",
				"trap",
				"umask",
				"unset"
			];
			const BASH_BUILT_INS = [
				"alias",
				"bind",
				"builtin",
				"caller",
				"command",
				"declare",
				"echo",
				"enable",
				"help",
				"let",
				"local",
				"logout",
				"mapfile",
				"printf",
				"read",
				"readarray",
				"source",
				"sudo",
				"type",
				"typeset",
				"ulimit",
				"unalias"
			];
			const ZSH_BUILT_INS = [
				"autoload",
				"bg",
				"bindkey",
				"bye",
				"cap",
				"chdir",
				"clone",
				"comparguments",
				"compcall",
				"compctl",
				"compdescribe",
				"compfiles",
				"compgroups",
				"compquote",
				"comptags",
				"comptry",
				"compvalues",
				"dirs",
				"disable",
				"disown",
				"echotc",
				"echoti",
				"emulate",
				"fc",
				"fg",
				"float",
				"functions",
				"getcap",
				"getln",
				"history",
				"integer",
				"jobs",
				"kill",
				"limit",
				"log",
				"noglob",
				"popd",
				"print",
				"pushd",
				"pushln",
				"rehash",
				"sched",
				"setcap",
				"setopt",
				"stat",
				"suspend",
				"ttyctl",
				"unfunction",
				"unhash",
				"unlimit",
				"unsetopt",
				"vared",
				"wait",
				"whence",
				"where",
				"which",
				"zcompile",
				"zformat",
				"zftp",
				"zle",
				"zmodload",
				"zparseopts",
				"zprof",
				"zpty",
				"zregexparse",
				"zsocket",
				"zstyle",
				"ztcp"
			];
			const GNU_CORE_UTILS = [
				"chcon",
				"chgrp",
				"chown",
				"chmod",
				"cp",
				"dd",
				"df",
				"dir",
				"dircolors",
				"ln",
				"ls",
				"mkdir",
				"mkfifo",
				"mknod",
				"mktemp",
				"mv",
				"realpath",
				"rm",
				"rmdir",
				"shred",
				"sync",
				"touch",
				"truncate",
				"vdir",
				"b2sum",
				"base32",
				"base64",
				"cat",
				"cksum",
				"comm",
				"csplit",
				"cut",
				"expand",
				"fmt",
				"fold",
				"head",
				"join",
				"md5sum",
				"nl",
				"numfmt",
				"od",
				"paste",
				"ptx",
				"pr",
				"sha1sum",
				"sha224sum",
				"sha256sum",
				"sha384sum",
				"sha512sum",
				"shuf",
				"sort",
				"split",
				"sum",
				"tac",
				"tail",
				"tr",
				"tsort",
				"unexpand",
				"uniq",
				"wc",
				"arch",
				"basename",
				"chroot",
				"date",
				"dirname",
				"du",
				"echo",
				"env",
				"expr",
				"factor",
				"groups",
				"hostid",
				"id",
				"link",
				"logname",
				"nice",
				"nohup",
				"nproc",
				"pathchk",
				"pinky",
				"printenv",
				"printf",
				"pwd",
				"readlink",
				"runcon",
				"seq",
				"sleep",
				"stat",
				"stdbuf",
				"stty",
				"tee",
				"test",
				"timeout",
				"tty",
				"uname",
				"unlink",
				"uptime",
				"users",
				"who",
				"whoami",
				"yes"
			];
			return {
				name: "Bash",
				aliases: ["sh", "zsh"],
				keywords: {
					$pattern: /\b[a-z][a-z0-9._-]+\b/,
					keyword: KEYWORDS,
					literal: LITERALS,
					built_in: [
						...SHELL_BUILT_INS,
						...BASH_BUILT_INS,
						"set",
						"shopt",
						...ZSH_BUILT_INS,
						...GNU_CORE_UTILS
					]
				},
				contains: [
					KNOWN_SHEBANG,
					hljs.SHEBANG(),
					FUNCTION,
					ARITHMETIC,
					COMMENT,
					HERE_DOC,
					PATH_MODE,
					QUOTE_STRING,
					ESCAPED_QUOTE,
					APOS_STRING,
					ESCAPED_APOS,
					VAR
				]
			};
		}
		module.exports = bash;
	}));
	var require_c = __commonJSMin(((exports, module) => {
		function c(hljs) {
			const regex = hljs.regex;
			const C_LINE_COMMENT_MODE = hljs.COMMENT("//", "$", { contains: [{ begin: /\\\n/ }] });
			const DECLTYPE_AUTO_RE = "decltype\\(auto\\)";
			const NAMESPACE_RE = "[a-zA-Z_]\\w*::";
			const FUNCTION_TYPE_RE = "(decltype\\(auto\\)|" + regex.optional(NAMESPACE_RE) + "[a-zA-Z_]\\w*" + regex.optional("<[^<>]+>") + ")";
			const TYPES = {
				className: "type",
				variants: [{ begin: "\\b[a-z\\d_]*_t\\b" }, { match: regex.concat(/\batomic_/, regex.either("bool", "char", "schar", "uchar", "short", "ushort", "int", "uint", "long", "ulong", "llong", "ullong", "char16_t", "char32_t", "wchar_t", "int_least8_t", "uint_least8_t", "int_least16_t", "uint_least16_t", "int_least32_t", "uint_least32_t", "int_least64_t", "uint_least64_t", "int_fast8_t", "uint_fast8_t", "int_fast16_t", "uint_fast16_t", "int_fast32_t", "uint_fast32_t", "int_fast64_t", "uint_fast64_t", "intptr_t", "uintptr_t", "size_t", "ptrdiff_t", "intmax_t", "uintmax_t"), /\b/) }]
			};
			const STRINGS = {
				className: "string",
				variants: [
					{
						begin: "(u8?|U|L)?\"",
						end: "\"",
						illegal: "\\n",
						contains: [hljs.BACKSLASH_ESCAPE]
					},
					{
						begin: "(u8?|U|L)?'(\\\\(x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4,8}|[0-7]{3}|\\S)|.)",
						end: "'",
						illegal: "."
					},
					hljs.END_SAME_AS_BEGIN({
						begin: /(?:u8?|U|L)?R"([^()\\\s"]{0,16})\(/,
						end: /\)([^()\\\s"]{0,16})"/
					})
				]
			};
			const NUMBERS = {
				className: "number",
				variants: [
					{ match: /\b(0b[01']+)/ },
					{ match: /(-?)\b([\d']+(\.[\d']*)?|\.[\d']+)((ll|LL|l|L)(u|U)?|(u|U)(ll|LL|l|L)?|f|F|b|B)/ },
					{ match: /(-?)\b(0[xX][a-fA-F0-9]+(?:'[a-fA-F0-9]+)*(?:\.[a-fA-F0-9]*(?:'[a-fA-F0-9]*)*)?(?:[pP][-+]?[0-9]+)?(l|L)?(u|U)?)/ },
					{ match: /(-?)\b\d+(?:'\d+)*(?:\.\d*(?:'\d*)*)?(?:[eE][-+]?\d+)?/ }
				],
				relevance: 0
			};
			const PREPROCESSOR_INCLUDE = {
				scope: "meta",
				begin: /#\s*include\b/,
				end: /$/,
				keywords: { keyword: "include" },
				contains: [
					{ begin: /\\\n/ },
					STRINGS,
					{
						scope: "string",
						begin: /<.*?>/
					},
					C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE
				]
			};
			const PREPROCESSOR = {
				className: "meta",
				begin: /#\s*[a-z]+\b/,
				end: /$/,
				keywords: { keyword: "if else elif endif define undef warning error line pragma _Pragma ifdef ifndef elifdef elifndef include" },
				contains: [
					{
						begin: /\\\n/,
						relevance: 0
					},
					hljs.inherit(STRINGS, { className: "string" }),
					C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE
				]
			};
			const PREPROCESSORS = [PREPROCESSOR_INCLUDE, PREPROCESSOR];
			const TITLE_MODE = {
				className: "title",
				begin: regex.optional(NAMESPACE_RE) + hljs.IDENT_RE,
				relevance: 0
			};
			const FUNCTION_TITLE = regex.optional(NAMESPACE_RE) + hljs.IDENT_RE + "\\s*\\(";
			const KEYWORDS = {
				keyword: [
					"asm",
					"auto",
					"break",
					"case",
					"continue",
					"default",
					"do",
					"else",
					"enum",
					"extern",
					"for",
					"fortran",
					"goto",
					"if",
					"inline",
					"register",
					"restrict",
					"return",
					"sizeof",
					"typeof",
					"typeof_unqual",
					"struct",
					"switch",
					"typedef",
					"union",
					"volatile",
					"while",
					"_Alignas",
					"_Alignof",
					"_Atomic",
					"_Generic",
					"_Noreturn",
					"_Static_assert",
					"_Thread_local",
					"alignas",
					"alignof",
					"noreturn",
					"static_assert",
					"thread_local",
					"_Pragma"
				],
				type: [
					"float",
					"double",
					"signed",
					"unsigned",
					"int",
					"short",
					"long",
					"char",
					"void",
					"_Bool",
					"_BitInt",
					"_Complex",
					"_Imaginary",
					"_Decimal32",
					"_Decimal64",
					"_Decimal96",
					"_Decimal128",
					"_Decimal64x",
					"_Decimal128x",
					"_Float16",
					"_Float32",
					"_Float64",
					"_Float128",
					"_Float32x",
					"_Float64x",
					"_Float128x",
					"const",
					"static",
					"constexpr",
					"complex",
					"bool",
					"imaginary"
				],
				literal: "true false NULL",
				built_in: "std string wstring cin cout cerr clog stdin stdout stderr stringstream istringstream ostringstream auto_ptr deque list queue stack vector map set pair bitset multiset multimap unordered_set unordered_map unordered_multiset unordered_multimap priority_queue make_pair array shared_ptr abort terminate abs acos asin atan2 atan calloc ceil cosh cos exit exp fabs floor fmod fprintf fputs free frexp fscanf future isalnum isalpha iscntrl isdigit isgraph islower isprint ispunct isspace isupper isxdigit tolower toupper labs ldexp log10 log malloc realloc memchr memcmp memcpy memset modf pow printf putchar puts scanf sinh sin snprintf sprintf sqrt sscanf strcat strchr strcmp strcpy strcspn strlen strncat strncmp strncpy strpbrk strrchr strspn strstr tanh tan vfprintf vprintf vsprintf endl initializer_list unique_ptr"
			};
			const EXPRESSION_CONTAINS = [
				...PREPROCESSORS,
				TYPES,
				C_LINE_COMMENT_MODE,
				hljs.C_BLOCK_COMMENT_MODE,
				NUMBERS,
				STRINGS
			];
			const EXPRESSION_CONTEXT = {
				variants: [
					{
						begin: /=/,
						end: /;/
					},
					{
						begin: /\(/,
						end: /\)/
					},
					{
						beginKeywords: "new throw return else",
						end: /;/
					}
				],
				keywords: KEYWORDS,
				contains: EXPRESSION_CONTAINS.concat([{
					begin: /\(/,
					end: /\)/,
					keywords: KEYWORDS,
					contains: EXPRESSION_CONTAINS.concat(["self"]),
					relevance: 0
				}]),
				relevance: 0
			};
			const FUNCTION_DECLARATION = {
				begin: "(" + FUNCTION_TYPE_RE + "[\\*&\\s]+){1,12}" + FUNCTION_TITLE,
				returnBegin: true,
				end: /[{;=]/,
				excludeEnd: true,
				keywords: KEYWORDS,
				illegal: /[^\w\s\*&:<>.]/,
				contains: [
					{
						begin: DECLTYPE_AUTO_RE,
						keywords: KEYWORDS,
						relevance: 0
					},
					{
						begin: FUNCTION_TITLE,
						returnBegin: true,
						contains: [hljs.inherit(TITLE_MODE, { className: "title.function" })],
						relevance: 0
					},
					{
						relevance: 0,
						match: /,/
					},
					{
						className: "params",
						begin: /\(/,
						end: /\)/,
						keywords: KEYWORDS,
						relevance: 0,
						contains: [
							C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE,
							STRINGS,
							NUMBERS,
							TYPES,
							{
								begin: /\(/,
								end: /\)/,
								keywords: KEYWORDS,
								relevance: 0,
								contains: [
									"self",
									C_LINE_COMMENT_MODE,
									hljs.C_BLOCK_COMMENT_MODE,
									STRINGS,
									NUMBERS,
									TYPES
								]
							}
						]
					},
					TYPES,
					C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					...PREPROCESSORS
				]
			};
			return {
				name: "C",
				aliases: ["h"],
				keywords: KEYWORDS,
				disableAutodetect: true,
				illegal: "</",
				contains: [].concat(EXPRESSION_CONTEXT, FUNCTION_DECLARATION, EXPRESSION_CONTAINS, [
					...PREPROCESSORS,
					{
						begin: hljs.IDENT_RE + "::",
						keywords: KEYWORDS
					},
					{
						className: "class",
						beginKeywords: "enum class struct union",
						end: /[{;:<>=]/,
						contains: [{ beginKeywords: "final class struct" }, hljs.TITLE_MODE]
					}
				]),
				exports: {
					preprocessor: PREPROCESSOR,
					strings: STRINGS,
					keywords: KEYWORDS
				}
			};
		}
		module.exports = c;
	}));
	var require_cpp = __commonJSMin(((exports, module) => {
		function cpp(hljs) {
			const regex = hljs.regex;
			const C_LINE_COMMENT_MODE = hljs.COMMENT("//", "$", { contains: [{ begin: /\\\n/ }] });
			const DECLTYPE_AUTO_RE = "decltype\\(auto\\)";
			const NAMESPACE_RE = "[a-zA-Z_]\\w*::";
			const FUNCTION_TYPE_RE = "(?!struct)(decltype\\(auto\\)|" + regex.optional(NAMESPACE_RE) + "[a-zA-Z_]\\w*" + regex.optional("<[^<>]+>") + ")";
			const CPP_PRIMITIVE_TYPES = {
				className: "type",
				begin: "\\b[a-z\\d_]*_t\\b"
			};
			const STRINGS = {
				className: "string",
				variants: [
					{
						begin: "(u8?|U|L)?\"",
						end: "\"",
						illegal: "\\n",
						contains: [hljs.BACKSLASH_ESCAPE]
					},
					{
						begin: "(u8?|U|L)?'(\\\\(x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4,8}|[0-7]{3}|\\S)|.)",
						end: "'",
						illegal: "."
					},
					hljs.END_SAME_AS_BEGIN({
						begin: /(?:u8?|U|L)?R"([^()\\\s"]{0,16})\(/,
						end: /\)([^()\\\s"]{0,16})"/
					})
				]
			};
			const NUMBERS = {
				className: "number",
				variants: [{ begin: "[+-]?(?:(?:\\b[0-9](?:'?[0-9])*\\.(?:[0-9](?:'?[0-9])*)?|\\.[0-9](?:'?[0-9])*)(?:[Ee][+-]?[0-9](?:'?[0-9])*)?|\\b[0-9](?:'?[0-9])*[Ee][+-]?[0-9](?:'?[0-9])*|\\b0[Xx](?:[0-9A-Fa-f](?:'?[0-9A-Fa-f])*(?:\\.(?:[0-9A-Fa-f](?:'?[0-9A-Fa-f])*)?)?|\\.[0-9A-Fa-f](?:'?[0-9A-Fa-f])*)[Pp][+-]?[0-9](?:'?[0-9])*)(?:[Ff](?:16|32|64|128)?|(BF|bf)16|[Ll]|)" }, { begin: "[+-]?\\b(?:0[Bb][01](?:'?[01])*|0[Xx][0-9A-Fa-f](?:'?[0-9A-Fa-f])*|0(?:'?[0-7])*|[1-9](?:'?[0-9])*)(?:[Uu](?:LL?|ll?)|[Uu][Zz]?|(?:LL?|ll?)[Uu]?|[Zz][Uu]|)" }],
				relevance: 0
			};
			const PREPROCESSORS = [{
				scope: "meta",
				begin: /#\s*include\b/,
				end: /$/,
				keywords: { keyword: "include" },
				contains: [
					{ begin: /\\\n/ },
					STRINGS,
					{
						scope: "string",
						begin: /<.*?>/
					},
					C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE
				]
			}, {
				className: "meta",
				begin: /#\s*[a-z]+\b/,
				end: /$/,
				keywords: { keyword: "if else elif endif define undef warning error line pragma _Pragma ifdef ifndef include" },
				contains: [
					{
						begin: /\\\n/,
						relevance: 0
					},
					hljs.inherit(STRINGS, { className: "string" }),
					C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE
				]
			}];
			const TITLE_MODE = {
				className: "title",
				begin: regex.optional(NAMESPACE_RE) + hljs.IDENT_RE,
				relevance: 0
			};
			const FUNCTION_TITLE = regex.optional(NAMESPACE_RE) + hljs.IDENT_RE + "\\s*\\(";
			const RESERVED_KEYWORDS = [
				"alignas",
				"alignof",
				"and",
				"and_eq",
				"asm",
				"atomic_cancel",
				"atomic_commit",
				"atomic_noexcept",
				"auto",
				"bitand",
				"bitor",
				"break",
				"case",
				"catch",
				"class",
				"co_await",
				"co_return",
				"co_yield",
				"compl",
				"concept",
				"const_cast|10",
				"consteval",
				"constexpr",
				"constinit",
				"continue",
				"decltype",
				"default",
				"delete",
				"do",
				"dynamic_cast|10",
				"else",
				"enum",
				"explicit",
				"export",
				"extern",
				"false",
				"final",
				"for",
				"friend",
				"goto",
				"if",
				"import",
				"inline",
				"module",
				"mutable",
				"namespace",
				"new",
				"noexcept",
				"not",
				"not_eq",
				"nullptr",
				"operator",
				"or",
				"or_eq",
				"override",
				"private",
				"protected",
				"public",
				"reflexpr",
				"register",
				"reinterpret_cast|10",
				"requires",
				"return",
				"sizeof",
				"static_assert",
				"static_cast|10",
				"struct",
				"switch",
				"synchronized",
				"template",
				"this",
				"thread_local",
				"throw",
				"transaction_safe",
				"transaction_safe_dynamic",
				"true",
				"try",
				"typedef",
				"typeid",
				"typename",
				"union",
				"using",
				"virtual",
				"volatile",
				"while",
				"xor",
				"xor_eq"
			];
			const RESERVED_TYPES = [
				"bool",
				"char",
				"char16_t",
				"char32_t",
				"char8_t",
				"double",
				"float",
				"int",
				"long",
				"short",
				"void",
				"wchar_t",
				"unsigned",
				"signed",
				"const",
				"static"
			];
			const TYPE_HINTS = [
				"any",
				"auto_ptr",
				"barrier",
				"binary_semaphore",
				"bitset",
				"complex",
				"condition_variable",
				"condition_variable_any",
				"counting_semaphore",
				"deque",
				"false_type",
				"flat_map",
				"flat_set",
				"future",
				"imaginary",
				"initializer_list",
				"istringstream",
				"jthread",
				"latch",
				"lock_guard",
				"multimap",
				"multiset",
				"mutex",
				"optional",
				"ostringstream",
				"packaged_task",
				"pair",
				"promise",
				"priority_queue",
				"queue",
				"recursive_mutex",
				"recursive_timed_mutex",
				"scoped_lock",
				"set",
				"shared_future",
				"shared_lock",
				"shared_mutex",
				"shared_timed_mutex",
				"shared_ptr",
				"stack",
				"string_view",
				"stringstream",
				"timed_mutex",
				"thread",
				"true_type",
				"tuple",
				"unique_lock",
				"unique_ptr",
				"unordered_map",
				"unordered_multimap",
				"unordered_multiset",
				"unordered_set",
				"variant",
				"vector",
				"weak_ptr",
				"wstring",
				"wstring_view"
			];
			const FUNCTION_HINTS = [
				"abort",
				"abs",
				"acos",
				"apply",
				"as_const",
				"asin",
				"atan",
				"atan2",
				"calloc",
				"ceil",
				"cerr",
				"cin",
				"clog",
				"cos",
				"cosh",
				"cout",
				"declval",
				"endl",
				"exchange",
				"exit",
				"exp",
				"fabs",
				"floor",
				"fmod",
				"forward",
				"fprintf",
				"fputs",
				"free",
				"frexp",
				"fscanf",
				"future",
				"invoke",
				"isalnum",
				"isalpha",
				"iscntrl",
				"isdigit",
				"isgraph",
				"islower",
				"isprint",
				"ispunct",
				"isspace",
				"isupper",
				"isxdigit",
				"labs",
				"launder",
				"ldexp",
				"log",
				"log10",
				"make_pair",
				"make_shared",
				"make_shared_for_overwrite",
				"make_tuple",
				"make_unique",
				"malloc",
				"memchr",
				"memcmp",
				"memcpy",
				"memset",
				"modf",
				"move",
				"pow",
				"printf",
				"putchar",
				"puts",
				"realloc",
				"scanf",
				"sin",
				"sinh",
				"snprintf",
				"sprintf",
				"sqrt",
				"sscanf",
				"std",
				"stderr",
				"stdin",
				"stdout",
				"strcat",
				"strchr",
				"strcmp",
				"strcpy",
				"strcspn",
				"strlen",
				"strncat",
				"strncmp",
				"strncpy",
				"strpbrk",
				"strrchr",
				"strspn",
				"strstr",
				"swap",
				"tan",
				"tanh",
				"terminate",
				"to_underlying",
				"tolower",
				"toupper",
				"vfprintf",
				"visit",
				"vprintf",
				"vsprintf"
			];
			const CPP_KEYWORDS = {
				type: RESERVED_TYPES,
				keyword: RESERVED_KEYWORDS,
				literal: [
					"NULL",
					"false",
					"nullopt",
					"nullptr",
					"true"
				],
				built_in: ["_Pragma"],
				_type_hints: TYPE_HINTS
			};
			const FUNCTION_DISPATCH = {
				className: "function.dispatch",
				relevance: 0,
				keywords: { _hint: FUNCTION_HINTS },
				begin: regex.concat(/\b/, `(?!${RESERVED_KEYWORDS.join("|")})`, hljs.IDENT_RE, regex.lookahead(/(<[^<>]+>|)\s*\(/))
			};
			const EXPRESSION_CONTAINS = [
				FUNCTION_DISPATCH,
				...PREPROCESSORS,
				CPP_PRIMITIVE_TYPES,
				C_LINE_COMMENT_MODE,
				hljs.C_BLOCK_COMMENT_MODE,
				NUMBERS,
				STRINGS
			];
			const EXPRESSION_CONTEXT = {
				variants: [
					{
						begin: /=/,
						end: /;/
					},
					{
						begin: /\(/,
						end: /\)/
					},
					{
						beginKeywords: "new throw return else",
						end: /;/
					}
				],
				keywords: CPP_KEYWORDS,
				contains: EXPRESSION_CONTAINS.concat([{
					begin: /\(/,
					end: /\)/,
					keywords: CPP_KEYWORDS,
					contains: EXPRESSION_CONTAINS.concat(["self"]),
					relevance: 0
				}]),
				relevance: 0
			};
			const FUNCTION_DECLARATION = {
				className: "function",
				begin: "(" + FUNCTION_TYPE_RE + "[\\*&\\s]+){1,12}" + FUNCTION_TITLE,
				returnBegin: true,
				end: /[{;=]/,
				excludeEnd: true,
				keywords: CPP_KEYWORDS,
				illegal: /[^\w\s\*&:<>.]/,
				contains: [
					{
						begin: DECLTYPE_AUTO_RE,
						keywords: CPP_KEYWORDS,
						relevance: 0
					},
					{
						begin: FUNCTION_TITLE,
						returnBegin: true,
						contains: [TITLE_MODE],
						relevance: 0
					},
					{
						begin: /::/,
						relevance: 0
					},
					{
						begin: /:/,
						endsWithParent: true,
						contains: [STRINGS, NUMBERS]
					},
					{
						relevance: 0,
						match: /,/
					},
					{
						className: "params",
						begin: /\(/,
						end: /\)/,
						keywords: CPP_KEYWORDS,
						relevance: 0,
						contains: [
							C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE,
							STRINGS,
							NUMBERS,
							CPP_PRIMITIVE_TYPES,
							{
								begin: /\(/,
								end: /\)/,
								keywords: CPP_KEYWORDS,
								relevance: 0,
								contains: [
									"self",
									C_LINE_COMMENT_MODE,
									hljs.C_BLOCK_COMMENT_MODE,
									STRINGS,
									NUMBERS,
									CPP_PRIMITIVE_TYPES
								]
							}
						]
					},
					CPP_PRIMITIVE_TYPES,
					C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					...PREPROCESSORS
				]
			};
			return {
				name: "C++",
				aliases: [
					"cc",
					"c++",
					"h++",
					"hpp",
					"hh",
					"hxx",
					"cxx"
				],
				keywords: CPP_KEYWORDS,
				illegal: "</",
				classNameAliases: { "function.dispatch": "built_in" },
				contains: [].concat(EXPRESSION_CONTEXT, FUNCTION_DECLARATION, FUNCTION_DISPATCH, EXPRESSION_CONTAINS, [
					...PREPROCESSORS,
					{
						begin: "\\b(deque|list|queue|priority_queue|pair|stack|vector|map|set|bitset|multiset|multimap|unordered_map|unordered_set|unordered_multiset|unordered_multimap|array|tuple|optional|variant|function|flat_map|flat_set)\\s*<(?!<)",
						end: ">",
						keywords: CPP_KEYWORDS,
						contains: ["self", CPP_PRIMITIVE_TYPES]
					},
					{
						begin: hljs.IDENT_RE + "::",
						keywords: CPP_KEYWORDS
					},
					{
						match: [
							/\b(?:enum(?:\s+(?:class|struct))?|class|struct|union)/,
							/\s+/,
							/\w+/
						],
						className: {
							1: "keyword",
							3: "title.class"
						}
					}
				])
			};
		}
		module.exports = cpp;
	}));
	var require_csharp = __commonJSMin(((exports, module) => {
		function csharp(hljs) {
			const BUILT_IN_KEYWORDS = [
				"bool",
				"byte",
				"char",
				"decimal",
				"delegate",
				"double",
				"dynamic",
				"enum",
				"float",
				"int",
				"long",
				"nint",
				"nuint",
				"object",
				"sbyte",
				"short",
				"string",
				"ulong",
				"uint",
				"ushort"
			];
			const FUNCTION_MODIFIERS = [
				"public",
				"private",
				"protected",
				"static",
				"internal",
				"protected",
				"abstract",
				"async",
				"extern",
				"override",
				"unsafe",
				"virtual",
				"new",
				"sealed",
				"partial"
			];
			const KEYWORDS = {
				keyword: [
					"abstract",
					"as",
					"base",
					"break",
					"case",
					"catch",
					"class",
					"const",
					"continue",
					"do",
					"else",
					"event",
					"explicit",
					"extern",
					"finally",
					"fixed",
					"for",
					"foreach",
					"goto",
					"if",
					"implicit",
					"in",
					"interface",
					"internal",
					"is",
					"lock",
					"namespace",
					"new",
					"operator",
					"out",
					"override",
					"params",
					"private",
					"protected",
					"public",
					"readonly",
					"record",
					"ref",
					"return",
					"scoped",
					"sealed",
					"sizeof",
					"stackalloc",
					"static",
					"struct",
					"switch",
					"this",
					"throw",
					"try",
					"typeof",
					"unchecked",
					"unsafe",
					"using",
					"virtual",
					"void",
					"volatile",
					"while"
				].concat([
					"add",
					"alias",
					"and",
					"ascending",
					"args",
					"async",
					"await",
					"by",
					"descending",
					"dynamic",
					"equals",
					"file",
					"from",
					"get",
					"global",
					"group",
					"init",
					"into",
					"join",
					"let",
					"nameof",
					"not",
					"notnull",
					"on",
					"or",
					"orderby",
					"partial",
					"record",
					"remove",
					"required",
					"scoped",
					"select",
					"set",
					"unmanaged",
					"value|0",
					"var",
					"when",
					"where",
					"with",
					"yield"
				]),
				built_in: BUILT_IN_KEYWORDS,
				literal: [
					"default",
					"false",
					"null",
					"true"
				]
			};
			const TITLE_MODE = hljs.inherit(hljs.TITLE_MODE, { begin: "[a-zA-Z](\\.?\\w)*" });
			const INTEGER_SUFFIX = "([uU][lL]?|[lL][uU]?)?";
			const NUMBERS = {
				className: "number",
				variants: [
					{ begin: "\\b0[bB]_*[01](_*[01])*" + INTEGER_SUFFIX },
					{ begin: "(-?)\\b0[xX]_*[a-fA-F0-9](_*[a-fA-F0-9])*" + INTEGER_SUFFIX },
					{ begin: "(-?)(\\b\\d(_*\\d)*(\\.(\\d(_*\\d)*)?)?|\\.\\d(_*\\d)*)([eE][-+]?\\d(_*\\d)*)?([fFdDmM]|[uU][lL]?|[lL][uU]?)?" }
				],
				relevance: 0
			};
			const RAW_STRING = {
				className: "string",
				begin: /"""("*)(?!")(.|\n)*?"""\1/,
				relevance: 1
			};
			const VERBATIM_STRING = {
				className: "string",
				begin: "@\"",
				end: "\"",
				contains: [{ begin: "\"\"" }]
			};
			const VERBATIM_STRING_NO_LF = hljs.inherit(VERBATIM_STRING, { illegal: /\n/ });
			const SUBST = {
				className: "subst",
				begin: /\{/,
				end: /\}/,
				keywords: KEYWORDS
			};
			const SUBST_NO_LF = hljs.inherit(SUBST, { illegal: /\n/ });
			const INTERPOLATED_STRING = {
				className: "string",
				begin: /\$"/,
				end: "\"",
				illegal: /\n/,
				contains: [
					{ begin: /\{\{/ },
					{ begin: /\}\}/ },
					hljs.BACKSLASH_ESCAPE,
					SUBST_NO_LF
				]
			};
			const INTERPOLATED_VERBATIM_STRING = {
				className: "string",
				begin: /\$@"/,
				end: "\"",
				contains: [
					{ begin: /\{\{/ },
					{ begin: /\}\}/ },
					{ begin: "\"\"" },
					SUBST
				]
			};
			const INTERPOLATED_VERBATIM_STRING_NO_LF = hljs.inherit(INTERPOLATED_VERBATIM_STRING, {
				illegal: /\n/,
				contains: [
					{ begin: /\{\{/ },
					{ begin: /\}\}/ },
					{ begin: "\"\"" },
					SUBST_NO_LF
				]
			});
			SUBST.contains = [
				INTERPOLATED_VERBATIM_STRING,
				INTERPOLATED_STRING,
				VERBATIM_STRING,
				hljs.APOS_STRING_MODE,
				hljs.QUOTE_STRING_MODE,
				NUMBERS,
				hljs.C_BLOCK_COMMENT_MODE
			];
			SUBST_NO_LF.contains = [
				INTERPOLATED_VERBATIM_STRING_NO_LF,
				INTERPOLATED_STRING,
				VERBATIM_STRING_NO_LF,
				hljs.APOS_STRING_MODE,
				hljs.QUOTE_STRING_MODE,
				NUMBERS,
				hljs.inherit(hljs.C_BLOCK_COMMENT_MODE, { illegal: /\n/ })
			];
			const STRING = { variants: [
				RAW_STRING,
				INTERPOLATED_VERBATIM_STRING,
				INTERPOLATED_STRING,
				VERBATIM_STRING,
				hljs.APOS_STRING_MODE,
				hljs.QUOTE_STRING_MODE
			] };
			const GENERIC_MODIFIER = {
				begin: "<",
				end: ">",
				contains: [{ beginKeywords: "in out" }, TITLE_MODE]
			};
			const TYPE_IDENT_RE = hljs.IDENT_RE + "(<" + hljs.IDENT_RE + "(\\s*,\\s*" + hljs.IDENT_RE + ")*>)?(\\[\\])?";
			const AT_IDENTIFIER = {
				begin: "@" + hljs.IDENT_RE,
				relevance: 0
			};
			return {
				name: "C#",
				aliases: ["cs", "c#"],
				keywords: KEYWORDS,
				illegal: /::/,
				contains: [
					hljs.COMMENT("///", "$", {
						returnBegin: true,
						contains: [{
							className: "doctag",
							variants: [
								{
									begin: "///",
									relevance: 0
								},
								{ begin: "<!--|-->" },
								{
									begin: "</?",
									end: ">"
								}
							]
						}]
					}),
					hljs.C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					{
						className: "meta",
						begin: "#",
						end: "$",
						keywords: { keyword: "if else elif endif define undef warning error line region endregion pragma checksum" }
					},
					STRING,
					NUMBERS,
					{
						beginKeywords: "class interface",
						relevance: 0,
						end: /[{;=]/,
						illegal: /[^\s:,]/,
						contains: [
							{ beginKeywords: "where class" },
							TITLE_MODE,
							GENERIC_MODIFIER,
							hljs.C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE
						]
					},
					{
						beginKeywords: "namespace",
						relevance: 0,
						end: /[{;=]/,
						illegal: /[^\s:]/,
						contains: [
							TITLE_MODE,
							hljs.C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE
						]
					},
					{
						beginKeywords: "record",
						relevance: 0,
						end: /[{;=]/,
						illegal: /[^\s:]/,
						contains: [
							TITLE_MODE,
							GENERIC_MODIFIER,
							hljs.C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE
						]
					},
					{
						className: "meta",
						begin: "^\\s*\\[(?=[\\w])",
						excludeBegin: true,
						end: "\\]",
						excludeEnd: true,
						contains: [{
							className: "string",
							begin: /"/,
							end: /"/
						}]
					},
					{
						beginKeywords: "new return throw await else",
						relevance: 0
					},
					{
						className: "function",
						begin: "(" + TYPE_IDENT_RE + "\\s+)+" + hljs.IDENT_RE + "\\s*(<[^=]+>\\s*)?\\(",
						returnBegin: true,
						end: /\s*[{;=]/,
						excludeEnd: true,
						keywords: KEYWORDS,
						contains: [
							{
								beginKeywords: FUNCTION_MODIFIERS.join(" "),
								relevance: 0
							},
							{
								begin: hljs.IDENT_RE + "\\s*(<[^=]+>\\s*)?\\(",
								returnBegin: true,
								contains: [hljs.TITLE_MODE, GENERIC_MODIFIER],
								relevance: 0
							},
							{ match: /\(\)/ },
							{
								className: "params",
								begin: /\(/,
								end: /\)/,
								excludeBegin: true,
								excludeEnd: true,
								keywords: KEYWORDS,
								relevance: 0,
								contains: [
									STRING,
									NUMBERS,
									hljs.C_BLOCK_COMMENT_MODE
								]
							},
							hljs.C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE
						]
					},
					AT_IDENTIFIER
				]
			};
		}
		module.exports = csharp;
	}));
	var require_css = __commonJSMin(((exports, module) => {
		var MODES = (hljs) => {
			return {
				IMPORTANT: {
					scope: "meta",
					begin: "!important"
				},
				BLOCK_COMMENT: hljs.C_BLOCK_COMMENT_MODE,
				HEXCOLOR: {
					scope: "number",
					begin: /#(([0-9a-fA-F]{3,4})|(([0-9a-fA-F]{2}){3,4}))\b/
				},
				UNICODE_RANGE: {
					scope: "number",
					begin: /\b[Uu]\+[0-9A-Fa-f][0-9A-Fa-f?]{0,5}(-[0-9A-Fa-f][0-9A-Fa-f]{0,5})?/
				},
				FUNCTION_DISPATCH: {
					className: "built_in",
					begin: /[\w-]+(?=\()/
				},
				ATTRIBUTE_SELECTOR_MODE: {
					scope: "selector-attr",
					begin: /\[/,
					end: /\]/,
					illegal: "$",
					contains: [hljs.APOS_STRING_MODE, hljs.QUOTE_STRING_MODE]
				},
				CSS_NUMBER_MODE: {
					scope: "number",
					begin: hljs.NUMBER_RE + "(%|em|ex|ch|rem|vw|vh|vmin|vmax|cm|mm|in|pt|pc|px|deg|grad|rad|turn|s|ms|Hz|kHz|dpi|dpcm|dppx)?",
					relevance: 0
				},
				CSS_VARIABLE: {
					className: "attr",
					begin: /--[A-Za-z_][A-Za-z0-9_-]*/
				}
			};
		};
		var HTML_TAGS = [
			"a",
			"abbr",
			"address",
			"article",
			"aside",
			"audio",
			"b",
			"blockquote",
			"body",
			"button",
			"canvas",
			"caption",
			"cite",
			"code",
			"dd",
			"del",
			"details",
			"dfn",
			"div",
			"dl",
			"dt",
			"em",
			"fieldset",
			"figcaption",
			"figure",
			"footer",
			"form",
			"h1",
			"h2",
			"h3",
			"h4",
			"h5",
			"h6",
			"header",
			"hgroup",
			"html",
			"i",
			"iframe",
			"img",
			"input",
			"ins",
			"kbd",
			"label",
			"legend",
			"li",
			"main",
			"mark",
			"menu",
			"nav",
			"object",
			"ol",
			"optgroup",
			"option",
			"p",
			"picture",
			"q",
			"quote",
			"samp",
			"section",
			"select",
			"source",
			"span",
			"strong",
			"summary",
			"sup",
			"table",
			"tbody",
			"td",
			"textarea",
			"tfoot",
			"th",
			"thead",
			"time",
			"tr",
			"ul",
			"var",
			"video"
		];
		var SVG_TAGS = [
			"defs",
			"g",
			"marker",
			"mask",
			"pattern",
			"svg",
			"switch",
			"symbol",
			"feBlend",
			"feColorMatrix",
			"feComponentTransfer",
			"feComposite",
			"feConvolveMatrix",
			"feDiffuseLighting",
			"feDisplacementMap",
			"feFlood",
			"feGaussianBlur",
			"feImage",
			"feMerge",
			"feMorphology",
			"feOffset",
			"feSpecularLighting",
			"feTile",
			"feTurbulence",
			"linearGradient",
			"radialGradient",
			"stop",
			"circle",
			"ellipse",
			"image",
			"line",
			"path",
			"polygon",
			"polyline",
			"rect",
			"text",
			"use",
			"textPath",
			"tspan",
			"foreignObject",
			"clipPath"
		];
		var TAGS = [...HTML_TAGS, ...SVG_TAGS];
		var MEDIA_FEATURES = [
			"any-hover",
			"any-pointer",
			"aspect-ratio",
			"color",
			"color-gamut",
			"color-index",
			"device-aspect-ratio",
			"device-height",
			"device-width",
			"display-mode",
			"forced-colors",
			"grid",
			"height",
			"hover",
			"inverted-colors",
			"monochrome",
			"orientation",
			"overflow-block",
			"overflow-inline",
			"pointer",
			"prefers-color-scheme",
			"prefers-contrast",
			"prefers-reduced-motion",
			"prefers-reduced-transparency",
			"resolution",
			"scan",
			"scripting",
			"update",
			"width",
			"min-width",
			"max-width",
			"min-height",
			"max-height"
		].sort().reverse();
		var PSEUDO_CLASSES = [
			"active",
			"any-link",
			"blank",
			"checked",
			"current",
			"default",
			"defined",
			"dir",
			"disabled",
			"drop",
			"empty",
			"enabled",
			"first",
			"first-child",
			"first-of-type",
			"fullscreen",
			"future",
			"focus",
			"focus-visible",
			"focus-within",
			"has",
			"host",
			"host-context",
			"hover",
			"indeterminate",
			"in-range",
			"invalid",
			"is",
			"lang",
			"last-child",
			"last-of-type",
			"left",
			"link",
			"local-link",
			"not",
			"nth-child",
			"nth-col",
			"nth-last-child",
			"nth-last-col",
			"nth-last-of-type",
			"nth-of-type",
			"only-child",
			"only-of-type",
			"optional",
			"out-of-range",
			"past",
			"placeholder-shown",
			"read-only",
			"read-write",
			"required",
			"right",
			"root",
			"scope",
			"target",
			"target-within",
			"user-invalid",
			"valid",
			"visited",
			"where"
		].sort().reverse();
		var PSEUDO_ELEMENTS = [
			"after",
			"backdrop",
			"before",
			"cue",
			"cue-region",
			"first-letter",
			"first-line",
			"grammar-error",
			"marker",
			"part",
			"placeholder",
			"selection",
			"slotted",
			"spelling-error"
		].sort().reverse();
		var ATTRIBUTES = [
			"accent-color",
			"align-content",
			"align-items",
			"align-self",
			"alignment-baseline",
			"all",
			"anchor-name",
			"animation",
			"animation-composition",
			"animation-delay",
			"animation-direction",
			"animation-duration",
			"animation-fill-mode",
			"animation-iteration-count",
			"animation-name",
			"animation-play-state",
			"animation-range",
			"animation-range-end",
			"animation-range-start",
			"animation-timeline",
			"animation-timing-function",
			"appearance",
			"aspect-ratio",
			"backdrop-filter",
			"backface-visibility",
			"background",
			"background-attachment",
			"background-blend-mode",
			"background-clip",
			"background-color",
			"background-image",
			"background-origin",
			"background-position",
			"background-position-x",
			"background-position-y",
			"background-repeat",
			"background-size",
			"baseline-shift",
			"block-size",
			"border",
			"border-block",
			"border-block-color",
			"border-block-end",
			"border-block-end-color",
			"border-block-end-style",
			"border-block-end-width",
			"border-block-start",
			"border-block-start-color",
			"border-block-start-style",
			"border-block-start-width",
			"border-block-style",
			"border-block-width",
			"border-bottom",
			"border-bottom-color",
			"border-bottom-left-radius",
			"border-bottom-right-radius",
			"border-bottom-style",
			"border-bottom-width",
			"border-collapse",
			"border-color",
			"border-end-end-radius",
			"border-end-start-radius",
			"border-image",
			"border-image-outset",
			"border-image-repeat",
			"border-image-slice",
			"border-image-source",
			"border-image-width",
			"border-inline",
			"border-inline-color",
			"border-inline-end",
			"border-inline-end-color",
			"border-inline-end-style",
			"border-inline-end-width",
			"border-inline-start",
			"border-inline-start-color",
			"border-inline-start-style",
			"border-inline-start-width",
			"border-inline-style",
			"border-inline-width",
			"border-left",
			"border-left-color",
			"border-left-style",
			"border-left-width",
			"border-radius",
			"border-right",
			"border-right-color",
			"border-right-style",
			"border-right-width",
			"border-spacing",
			"border-start-end-radius",
			"border-start-start-radius",
			"border-style",
			"border-top",
			"border-top-color",
			"border-top-left-radius",
			"border-top-right-radius",
			"border-top-style",
			"border-top-width",
			"border-width",
			"bottom",
			"box-align",
			"box-decoration-break",
			"box-direction",
			"box-flex",
			"box-flex-group",
			"box-lines",
			"box-ordinal-group",
			"box-orient",
			"box-pack",
			"box-shadow",
			"box-sizing",
			"break-after",
			"break-before",
			"break-inside",
			"caption-side",
			"caret-color",
			"clear",
			"clip",
			"clip-path",
			"clip-rule",
			"color",
			"color-interpolation",
			"color-interpolation-filters",
			"color-profile",
			"color-rendering",
			"color-scheme",
			"column-count",
			"column-fill",
			"column-gap",
			"column-rule",
			"column-rule-color",
			"column-rule-style",
			"column-rule-width",
			"column-span",
			"column-width",
			"columns",
			"contain",
			"contain-intrinsic-block-size",
			"contain-intrinsic-height",
			"contain-intrinsic-inline-size",
			"contain-intrinsic-size",
			"contain-intrinsic-width",
			"container",
			"container-name",
			"container-type",
			"content",
			"content-visibility",
			"corner-bottom-left-shape",
			"corner-bottom-right-shape",
			"corner-shape",
			"corner-top-left-shape",
			"corner-top-right-shape",
			"counter-increment",
			"counter-reset",
			"counter-set",
			"cue",
			"cue-after",
			"cue-before",
			"cursor",
			"cx",
			"cy",
			"direction",
			"display",
			"dominant-baseline",
			"empty-cells",
			"enable-background",
			"field-sizing",
			"fill",
			"fill-opacity",
			"fill-rule",
			"filter",
			"flex",
			"flex-basis",
			"flex-direction",
			"flex-flow",
			"flex-grow",
			"flex-shrink",
			"flex-wrap",
			"float",
			"flood-color",
			"flood-opacity",
			"flow",
			"font",
			"font-display",
			"font-family",
			"font-feature-settings",
			"font-kerning",
			"font-language-override",
			"font-optical-sizing",
			"font-palette",
			"font-size",
			"font-size-adjust",
			"font-smooth",
			"font-smoothing",
			"font-stretch",
			"font-style",
			"font-synthesis",
			"font-synthesis-position",
			"font-synthesis-small-caps",
			"font-synthesis-style",
			"font-synthesis-weight",
			"font-variant",
			"font-variant-alternates",
			"font-variant-caps",
			"font-variant-east-asian",
			"font-variant-emoji",
			"font-variant-ligatures",
			"font-variant-numeric",
			"font-variant-position",
			"font-variation-settings",
			"font-weight",
			"forced-color-adjust",
			"gap",
			"glyph-orientation-horizontal",
			"glyph-orientation-vertical",
			"grid",
			"grid-area",
			"grid-auto-columns",
			"grid-auto-flow",
			"grid-auto-rows",
			"grid-column",
			"grid-column-end",
			"grid-column-start",
			"grid-gap",
			"grid-row",
			"grid-row-end",
			"grid-row-start",
			"grid-template",
			"grid-template-areas",
			"grid-template-columns",
			"grid-template-rows",
			"hanging-punctuation",
			"height",
			"hyphenate-character",
			"hyphenate-limit-chars",
			"hyphens",
			"icon",
			"image-orientation",
			"image-rendering",
			"image-resolution",
			"ime-mode",
			"initial-letter",
			"initial-letter-align",
			"inline-size",
			"inset",
			"inset-area",
			"inset-block",
			"inset-block-end",
			"inset-block-start",
			"inset-inline",
			"inset-inline-end",
			"inset-inline-start",
			"isolation",
			"justify-content",
			"justify-items",
			"justify-self",
			"kerning",
			"left",
			"letter-spacing",
			"lighting-color",
			"line-break",
			"line-height",
			"line-height-step",
			"list-style",
			"list-style-image",
			"list-style-position",
			"list-style-type",
			"margin",
			"margin-block",
			"margin-block-end",
			"margin-block-start",
			"margin-bottom",
			"margin-inline",
			"margin-inline-end",
			"margin-inline-start",
			"margin-left",
			"margin-right",
			"margin-top",
			"margin-trim",
			"marker",
			"marker-end",
			"marker-mid",
			"marker-start",
			"marks",
			"mask",
			"mask-border",
			"mask-border-mode",
			"mask-border-outset",
			"mask-border-repeat",
			"mask-border-slice",
			"mask-border-source",
			"mask-border-width",
			"mask-clip",
			"mask-composite",
			"mask-image",
			"mask-mode",
			"mask-origin",
			"mask-position",
			"mask-repeat",
			"mask-size",
			"mask-type",
			"masonry-auto-flow",
			"math-depth",
			"math-shift",
			"math-style",
			"max-block-size",
			"max-height",
			"max-inline-size",
			"max-width",
			"min-block-size",
			"min-height",
			"min-inline-size",
			"min-width",
			"mix-blend-mode",
			"nav-down",
			"nav-index",
			"nav-left",
			"nav-right",
			"nav-up",
			"none",
			"normal",
			"object-fit",
			"object-position",
			"offset",
			"offset-anchor",
			"offset-distance",
			"offset-path",
			"offset-position",
			"offset-rotate",
			"opacity",
			"order",
			"orphans",
			"outline",
			"outline-color",
			"outline-offset",
			"outline-style",
			"outline-width",
			"overflow",
			"overflow-anchor",
			"overflow-block",
			"overflow-clip-margin",
			"overflow-inline",
			"overflow-wrap",
			"overflow-x",
			"overflow-y",
			"overlay",
			"overscroll-behavior",
			"overscroll-behavior-block",
			"overscroll-behavior-inline",
			"overscroll-behavior-x",
			"overscroll-behavior-y",
			"padding",
			"padding-block",
			"padding-block-end",
			"padding-block-start",
			"padding-bottom",
			"padding-inline",
			"padding-inline-end",
			"padding-inline-start",
			"padding-left",
			"padding-right",
			"padding-top",
			"page",
			"page-break-after",
			"page-break-before",
			"page-break-inside",
			"paint-order",
			"pause",
			"pause-after",
			"pause-before",
			"perspective",
			"perspective-origin",
			"place-content",
			"place-items",
			"place-self",
			"pointer-events",
			"position",
			"position-anchor",
			"position-visibility",
			"print-color-adjust",
			"quotes",
			"r",
			"resize",
			"rest",
			"rest-after",
			"rest-before",
			"right",
			"rotate",
			"row-gap",
			"ruby-align",
			"ruby-position",
			"scale",
			"scroll-behavior",
			"scroll-margin",
			"scroll-margin-block",
			"scroll-margin-block-end",
			"scroll-margin-block-start",
			"scroll-margin-bottom",
			"scroll-margin-inline",
			"scroll-margin-inline-end",
			"scroll-margin-inline-start",
			"scroll-margin-left",
			"scroll-margin-right",
			"scroll-margin-top",
			"scroll-padding",
			"scroll-padding-block",
			"scroll-padding-block-end",
			"scroll-padding-block-start",
			"scroll-padding-bottom",
			"scroll-padding-inline",
			"scroll-padding-inline-end",
			"scroll-padding-inline-start",
			"scroll-padding-left",
			"scroll-padding-right",
			"scroll-padding-top",
			"scroll-snap-align",
			"scroll-snap-stop",
			"scroll-snap-type",
			"scroll-timeline",
			"scroll-timeline-axis",
			"scroll-timeline-name",
			"scrollbar-color",
			"scrollbar-gutter",
			"scrollbar-width",
			"shape-image-threshold",
			"shape-margin",
			"shape-outside",
			"shape-rendering",
			"speak",
			"speak-as",
			"src",
			"stop-color",
			"stop-opacity",
			"stroke",
			"stroke-dasharray",
			"stroke-dashoffset",
			"stroke-linecap",
			"stroke-linejoin",
			"stroke-miterlimit",
			"stroke-opacity",
			"stroke-width",
			"tab-size",
			"table-layout",
			"text-align",
			"text-align-all",
			"text-align-last",
			"text-anchor",
			"text-combine-upright",
			"text-decoration",
			"text-decoration-color",
			"text-decoration-line",
			"text-decoration-skip",
			"text-decoration-skip-ink",
			"text-decoration-style",
			"text-decoration-thickness",
			"text-emphasis",
			"text-emphasis-color",
			"text-emphasis-position",
			"text-emphasis-style",
			"text-indent",
			"text-justify",
			"text-orientation",
			"text-overflow",
			"text-rendering",
			"text-shadow",
			"text-size-adjust",
			"text-transform",
			"text-underline-offset",
			"text-underline-position",
			"text-wrap",
			"text-wrap-mode",
			"text-wrap-style",
			"timeline-scope",
			"top",
			"touch-action",
			"transform",
			"transform-box",
			"transform-origin",
			"transform-style",
			"transition",
			"transition-behavior",
			"transition-delay",
			"transition-duration",
			"transition-property",
			"transition-timing-function",
			"translate",
			"unicode-bidi",
			"unicode-range",
			"user-modify",
			"user-select",
			"vector-effect",
			"vertical-align",
			"view-timeline",
			"view-timeline-axis",
			"view-timeline-inset",
			"view-timeline-name",
			"view-transition-name",
			"visibility",
			"voice-balance",
			"voice-duration",
			"voice-family",
			"voice-pitch",
			"voice-range",
			"voice-rate",
			"voice-stress",
			"voice-volume",
			"white-space",
			"white-space-collapse",
			"widows",
			"width",
			"will-change",
			"word-break",
			"word-spacing",
			"word-wrap",
			"writing-mode",
			"x",
			"y",
			"z-index",
			"zoom"
		].sort().reverse();
		function css(hljs) {
			const regex = hljs.regex;
			const modes = MODES(hljs);
			const VENDOR_PREFIX = { begin: /-(webkit|moz|ms|o)-(?=[a-z])/ };
			const AT_MODIFIERS = "and or not only";
			const AT_PROPERTY_RE = /@-?\w[\w]*(-\w+)*/;
			const STRINGS = [hljs.APOS_STRING_MODE, hljs.QUOTE_STRING_MODE];
			return {
				name: "CSS",
				case_insensitive: true,
				illegal: /[=|'\$]/,
				keywords: { keyframePosition: "from to" },
				classNameAliases: { keyframePosition: "selector-tag" },
				contains: [
					modes.BLOCK_COMMENT,
					VENDOR_PREFIX,
					modes.CSS_NUMBER_MODE,
					{
						className: "selector-id",
						begin: /#[A-Za-z0-9_-]+/,
						relevance: 0
					},
					{
						className: "selector-class",
						begin: "\\.[a-zA-Z-][a-zA-Z0-9_-]*",
						relevance: 0
					},
					modes.ATTRIBUTE_SELECTOR_MODE,
					{
						className: "selector-pseudo",
						variants: [{ begin: ":(" + PSEUDO_CLASSES.join("|") + ")" }, { begin: ":(:)?(" + PSEUDO_ELEMENTS.join("|") + ")" }]
					},
					modes.CSS_VARIABLE,
					{
						className: "attribute",
						begin: "\\b(" + ATTRIBUTES.join("|") + ")\\b"
					},
					{
						begin: /:/,
						end: /[;}{]/,
						contains: [
							modes.BLOCK_COMMENT,
							modes.HEXCOLOR,
							modes.IMPORTANT,
							modes.CSS_NUMBER_MODE,
							modes.UNICODE_RANGE,
							...STRINGS,
							{
								begin: /(url|data-uri)\(/,
								end: /\)/,
								relevance: 0,
								keywords: { built_in: "url data-uri" },
								contains: [...STRINGS, {
									className: "string",
									begin: /[^)]/,
									endsWithParent: true,
									excludeEnd: true
								}]
							},
							modes.FUNCTION_DISPATCH
						]
					},
					{
						begin: regex.lookahead(/@/),
						end: "[{;]",
						relevance: 0,
						illegal: /:/,
						contains: [{
							className: "keyword",
							begin: AT_PROPERTY_RE
						}, {
							begin: /\s/,
							endsWithParent: true,
							excludeEnd: true,
							relevance: 0,
							keywords: {
								$pattern: /[a-z-]+/,
								keyword: AT_MODIFIERS,
								attribute: MEDIA_FEATURES.join(" ")
							},
							contains: [
								{
									begin: /[a-z-]+(?=:)/,
									className: "attribute"
								},
								...STRINGS,
								modes.CSS_NUMBER_MODE
							]
						}]
					},
					{
						className: "selector-tag",
						begin: "\\b(" + TAGS.join("|") + ")\\b"
					}
				]
			};
		}
		module.exports = css;
	}));
	var require_markdown = __commonJSMin(((exports, module) => {
		function markdown(hljs) {
			const regex = hljs.regex;
			const INLINE_HTML = {
				begin: /<\/?[A-Za-z_]/,
				end: ">",
				subLanguage: "xml",
				relevance: 0
			};
			const HORIZONTAL_RULE = { match: /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/ };
			const CODE = {
				className: "code",
				variants: [
					{ begin: "(`{3,})[^`](.|\\n)*?\\1`*[ ]*" },
					{ begin: "(~{3,})[^~](.|\\n)*?\\1~*[ ]*" },
					{
						begin: "```",
						end: "```+[ ]*$"
					},
					{
						begin: "~~~",
						end: "~~~+[ ]*$"
					},
					{ begin: "`.+?`" },
					{
						begin: "(?=^( {4}|\\t))",
						contains: [{
							begin: "^( {4}|\\t)",
							end: "(\\n)$"
						}],
						relevance: 0
					}
				]
			};
			const LIST = {
				className: "bullet",
				begin: "^[ 	]*([*+-]|(\\d+\\.))(?=\\s+)",
				end: "\\s+",
				excludeEnd: true
			};
			const LINK_REFERENCE = {
				begin: /^\[[^\n]+\]:/,
				returnBegin: true,
				contains: [{
					className: "symbol",
					begin: /\[/,
					end: /\]/,
					excludeBegin: true,
					excludeEnd: true
				}, {
					className: "link",
					begin: /:\s*/,
					end: /$/,
					excludeBegin: true
				}]
			};
			const LINK = {
				variants: [
					{
						begin: /\[.+?\]\[.*?\]/,
						relevance: 0
					},
					{
						begin: /\[.+?\]\(((data|javascript|mailto):|(?:http|ftp)s?:\/\/).*?\)/,
						relevance: 2
					},
					{
						begin: regex.concat(/\[.+?\]\(/, /[A-Za-z][A-Za-z0-9+.-]*/, /:\/\/.*?\)/),
						relevance: 2
					},
					{
						begin: /\[.+?\]\([./?&#].*?\)/,
						relevance: 1
					},
					{
						begin: /\[.*?\]\(.*?\)/,
						relevance: 0
					}
				],
				returnBegin: true,
				contains: [
					{ match: /\[(?=\])/ },
					{
						className: "string",
						relevance: 0,
						begin: "\\[",
						end: "\\]",
						excludeBegin: true,
						returnEnd: true
					},
					{
						className: "link",
						relevance: 0,
						begin: "\\]\\(",
						end: "\\)",
						excludeBegin: true,
						excludeEnd: true
					},
					{
						className: "symbol",
						relevance: 0,
						begin: "\\]\\[",
						end: "\\]",
						excludeBegin: true,
						excludeEnd: true
					}
				]
			};
			const BOLD = {
				className: "strong",
				contains: [],
				variants: [{
					begin: /_{2}(?!\s)/,
					end: /_{2}/
				}, {
					begin: /\*{2}(?!\s)/,
					end: /\*{2}/
				}]
			};
			const ITALIC = {
				className: "emphasis",
				contains: [],
				variants: [{
					begin: /\*(?![*\s])/,
					end: /\*/
				}, {
					begin: /_(?![_\s])/,
					end: /_/,
					relevance: 0
				}]
			};
			const BOLD_WITHOUT_ITALIC = hljs.inherit(BOLD, { contains: [] });
			const ITALIC_WITHOUT_BOLD = hljs.inherit(ITALIC, { contains: [] });
			BOLD.contains.push(ITALIC_WITHOUT_BOLD);
			ITALIC.contains.push(BOLD_WITHOUT_ITALIC);
			let CONTAINABLE = [INLINE_HTML, LINK];
			[
				BOLD,
				ITALIC,
				BOLD_WITHOUT_ITALIC,
				ITALIC_WITHOUT_BOLD
			].forEach((m) => {
				m.contains = m.contains.concat(CONTAINABLE);
			});
			CONTAINABLE = CONTAINABLE.concat(BOLD, ITALIC);
			return {
				name: "Markdown",
				aliases: [
					"md",
					"mkdown",
					"mkd"
				],
				contains: [
					{
						className: "section",
						variants: [{
							begin: "^#{1,6}",
							end: "$",
							contains: CONTAINABLE
						}, {
							begin: "(?=^.+?\\n[=-]{2,}$)",
							contains: [{ begin: "^[=-]*$" }, {
								begin: "^",
								end: "\\n",
								contains: CONTAINABLE
							}]
						}]
					},
					INLINE_HTML,
					LIST,
					HORIZONTAL_RULE,
					BOLD,
					ITALIC,
					{
						className: "quote",
						begin: "^>\\s+",
						contains: CONTAINABLE,
						end: "$"
					},
					CODE,
					LINK,
					LINK_REFERENCE,
					{
						scope: "literal",
						match: /&([a-zA-Z0-9]+|#[0-9]{1,7}|#[Xx][0-9a-fA-F]{1,6});/
					}
				]
			};
		}
		module.exports = markdown;
	}));
	var require_diff = __commonJSMin(((exports, module) => {
		function diff(hljs) {
			const regex = hljs.regex;
			return {
				name: "Diff",
				aliases: ["patch"],
				contains: [
					{
						className: "meta",
						relevance: 10,
						match: regex.either(/^@@ +-\d+,\d+ +\+\d+,\d+ +@@/, /^@@ +-\d+ +\+\d+,\d+ +@@/, /^@@ +-\d+,\d+ +\+\d+ +@@/, /^@@ +-\d+ +\+\d+ +@@/, /^\*\*\* +\d+,\d+ +\*\*\*\*$/, /^--- +\d+,\d+ +----$/)
					},
					{
						className: "comment",
						variants: [{
							begin: regex.either(/Index: /, /^index/, /={3,}/, /^-{3}/, /^\*{3} /, /^\+{3}/, /^diff --git/),
							end: /$/
						}, { match: /^\*{15}$/ }]
					},
					{
						className: "addition",
						begin: /^\+/,
						end: /$/
					},
					{
						className: "deletion",
						begin: /^-/,
						end: /$/
					},
					{
						className: "addition",
						begin: /^!/,
						end: /$/
					}
				]
			};
		}
		module.exports = diff;
	}));
	var require_ruby = __commonJSMin(((exports, module) => {
		function ruby(hljs) {
			const regex = hljs.regex;
			const RUBY_METHOD_RE = "([a-zA-Z_]\\w*[!?=]?|[-+~]@|<<|>>|=~|===?|<=>|[<>]=?|\\*\\*|[-/+%^&*~`|]|\\[\\]=?)";
			const CLASS_NAME_RE = regex.either(/\b([A-Z]+[a-z0-9]+)+/, /\b([A-Z]+[a-z0-9]+)+[A-Z]+/);
			const CLASS_NAME_WITH_NAMESPACE_RE = regex.concat(CLASS_NAME_RE, /(::\w+)*/);
			const RUBY_KEYWORDS = {
				"variable.constant": [
					"__FILE__",
					"__LINE__",
					"__ENCODING__"
				],
				"variable.language": ["self", "super"],
				keyword: [
					"alias",
					"and",
					"begin",
					"BEGIN",
					"break",
					"case",
					"class",
					"defined",
					"do",
					"else",
					"elsif",
					"end",
					"END",
					"ensure",
					"for",
					"if",
					"in",
					"module",
					"next",
					"not",
					"or",
					"redo",
					"require",
					"rescue",
					"retry",
					"return",
					"then",
					"undef",
					"unless",
					"until",
					"when",
					"while",
					"yield",
					...[
						"include",
						"extend",
						"prepend",
						"public",
						"private",
						"protected",
						"raise",
						"throw"
					]
				],
				built_in: [
					"proc",
					"lambda",
					"attr_accessor",
					"attr_reader",
					"attr_writer",
					"define_method",
					"private_constant",
					"module_function"
				],
				literal: [
					"true",
					"false",
					"nil"
				]
			};
			const YARDOCTAG = {
				className: "doctag",
				begin: "@[A-Za-z]+"
			};
			const IRB_OBJECT = {
				begin: "#<",
				end: ">"
			};
			const COMMENT_MODES = [
				hljs.COMMENT("#", "$", { contains: [YARDOCTAG] }),
				hljs.COMMENT("^=begin", "^=end", {
					contains: [YARDOCTAG],
					relevance: 10
				}),
				hljs.COMMENT("^__END__", hljs.MATCH_NOTHING_RE)
			];
			const SUBST = {
				className: "subst",
				begin: /#\{/,
				end: /\}/,
				keywords: RUBY_KEYWORDS
			};
			const STRING = {
				className: "string",
				contains: [hljs.BACKSLASH_ESCAPE, SUBST],
				variants: [
					{
						begin: /'/,
						end: /'/
					},
					{
						begin: /"/,
						end: /"/
					},
					{
						begin: /`/,
						end: /`/
					},
					{
						begin: /%[qQwWx]?\(/,
						end: /\)/
					},
					{
						begin: /%[qQwWx]?\[/,
						end: /\]/
					},
					{
						begin: /%[qQwWx]?\{/,
						end: /\}/
					},
					{
						begin: /%[qQwWx]?</,
						end: />/
					},
					{
						begin: /%[qQwWx]?\//,
						end: /\//
					},
					{
						begin: /%[qQwWx]?%/,
						end: /%/
					},
					{
						begin: /%[qQwWx]?-/,
						end: /-/
					},
					{
						begin: /%[qQwWx]?\|/,
						end: /\|/
					},
					{ begin: /\B\?(\\\d{1,3})/ },
					{ begin: /\B\?(\\x[A-Fa-f0-9]{1,2})/ },
					{ begin: /\B\?(\\u\{?[A-Fa-f0-9]{1,6}\}?)/ },
					{ begin: /\B\?(\\M-\\C-|\\M-\\c|\\c\\M-|\\M-|\\C-\\M-)[\x20-\x7e]/ },
					{ begin: /\B\?\\(c|C-)[\x20-\x7e]/ },
					{ begin: /\B\?\\?\S/ },
					{
						begin: regex.concat(/<<[-~]?'?/, regex.lookahead(/(\w+)(?=\W)[^\n]*\n(?:[^\n]*\n)*?\s*\1\b/)),
						contains: [hljs.END_SAME_AS_BEGIN({
							begin: /(\w+)/,
							end: /(\w+)/,
							contains: [hljs.BACKSLASH_ESCAPE, SUBST]
						})]
					}
				]
			};
			const decimal = "[1-9](_?[0-9])*|0";
			const digits = "[0-9](_?[0-9])*";
			const NUMBER = {
				className: "number",
				relevance: 0,
				variants: [
					{ begin: `\\b(${decimal})(\\.(${digits}))?([eE][+-]?(${digits})|r)?i?\\b` },
					{ begin: "\\b0[dD][0-9](_?[0-9])*r?i?\\b" },
					{ begin: "\\b0[bB][0-1](_?[0-1])*r?i?\\b" },
					{ begin: "\\b0[oO][0-7](_?[0-7])*r?i?\\b" },
					{ begin: "\\b0[xX][0-9a-fA-F](_?[0-9a-fA-F])*r?i?\\b" },
					{ begin: "\\b0(_?[0-7])+r?i?\\b" }
				]
			};
			const PARAMS = { variants: [{ match: /\(\)/ }, {
				className: "params",
				begin: /\(/,
				end: /(?=\))/,
				excludeBegin: true,
				endsParent: true,
				keywords: RUBY_KEYWORDS
			}] };
			const RUBY_DEFAULT_CONTAINS = [
				STRING,
				{
					variants: [{ match: [
						/class\s+/,
						CLASS_NAME_WITH_NAMESPACE_RE,
						/\s+<\s+/,
						CLASS_NAME_WITH_NAMESPACE_RE
					] }, { match: [/\b(class|module)\s+/, CLASS_NAME_WITH_NAMESPACE_RE] }],
					scope: {
						2: "title.class",
						4: "title.class.inherited"
					},
					keywords: RUBY_KEYWORDS
				},
				{
					match: [/(include|extend)\s+/, CLASS_NAME_WITH_NAMESPACE_RE],
					scope: { 2: "title.class" },
					keywords: RUBY_KEYWORDS
				},
				{
					relevance: 0,
					match: [CLASS_NAME_WITH_NAMESPACE_RE, /\.new[. (]/],
					scope: { 1: "title.class" }
				},
				{
					relevance: 0,
					match: /\b[A-Z][A-Z_0-9]+\b/,
					className: "variable.constant"
				},
				{
					relevance: 0,
					match: CLASS_NAME_RE,
					scope: "title.class"
				},
				{
					match: [
						/def/,
						/\s+/,
						RUBY_METHOD_RE
					],
					scope: {
						1: "keyword",
						3: "title.function"
					},
					contains: [PARAMS]
				},
				{ begin: "::" },
				{
					className: "symbol",
					begin: hljs.UNDERSCORE_IDENT_RE + "(!|\\?)?:",
					relevance: 0
				},
				{
					className: "symbol",
					begin: ":(?!\\s)",
					contains: [STRING, { begin: RUBY_METHOD_RE }],
					relevance: 0
				},
				NUMBER,
				{
					className: "variable",
					begin: "(\\$\\W)|((\\$|@@?)(\\w+))(?=[^@$?])(?![A-Za-z])(?![@$?'])"
				},
				{
					className: "params",
					begin: /\|(?!=)/,
					end: /\|/,
					excludeBegin: true,
					excludeEnd: true,
					relevance: 0,
					keywords: RUBY_KEYWORDS
				},
				{
					begin: "(" + hljs.RE_STARTERS_RE + "|unless)\\s*",
					keywords: "unless",
					contains: [{
						className: "regexp",
						contains: [hljs.BACKSLASH_ESCAPE, SUBST],
						illegal: /\n/,
						variants: [
							{
								begin: "/",
								end: "/[a-z]*"
							},
							{
								begin: /%r\{/,
								end: /\}[a-z]*/
							},
							{
								begin: "%r\\(",
								end: "\\)[a-z]*"
							},
							{
								begin: "%r!",
								end: "![a-z]*"
							},
							{
								begin: "%r\\[",
								end: "\\][a-z]*"
							}
						]
					}].concat(IRB_OBJECT, COMMENT_MODES),
					relevance: 0
				}
			].concat(IRB_OBJECT, COMMENT_MODES);
			SUBST.contains = RUBY_DEFAULT_CONTAINS;
			PARAMS.contains = RUBY_DEFAULT_CONTAINS;
			const IRB_DEFAULT = [{
				begin: /^\s*=>/,
				starts: {
					end: "$",
					contains: RUBY_DEFAULT_CONTAINS
				}
			}, {
				className: "meta.prompt",
				begin: "^([>?]>|[\\w#]+\\(\\w+\\):\\d+:\\d+[>*]|(\\w+-)?\\d+\\.\\d+\\.\\d+(p\\d+)?[^\\d][^>]+>)(?=[ ])",
				starts: {
					end: "$",
					keywords: RUBY_KEYWORDS,
					contains: RUBY_DEFAULT_CONTAINS
				}
			}];
			COMMENT_MODES.unshift(IRB_OBJECT);
			return {
				name: "Ruby",
				aliases: [
					"rb",
					"gemspec",
					"podspec",
					"thor",
					"irb"
				],
				keywords: RUBY_KEYWORDS,
				illegal: /\/\*/,
				contains: [hljs.SHEBANG({ binary: "ruby" })].concat(IRB_DEFAULT).concat(COMMENT_MODES).concat(RUBY_DEFAULT_CONTAINS)
			};
		}
		module.exports = ruby;
	}));
	var require_go = __commonJSMin(((exports, module) => {
		function go(hljs) {
			const KEYWORDS = {
				keyword: [
					"break",
					"case",
					"chan",
					"const",
					"continue",
					"default",
					"defer",
					"else",
					"fallthrough",
					"for",
					"func",
					"go",
					"goto",
					"if",
					"import",
					"interface",
					"map",
					"package",
					"range",
					"return",
					"select",
					"struct",
					"switch",
					"type",
					"var"
				],
				type: [
					"bool",
					"byte",
					"complex64",
					"complex128",
					"error",
					"float32",
					"float64",
					"int8",
					"int16",
					"int32",
					"int64",
					"string",
					"uint8",
					"uint16",
					"uint32",
					"uint64",
					"int",
					"uint",
					"uintptr",
					"rune"
				],
				literal: [
					"true",
					"false",
					"iota",
					"nil"
				],
				built_in: [
					"append",
					"cap",
					"close",
					"complex",
					"copy",
					"imag",
					"len",
					"make",
					"new",
					"panic",
					"print",
					"println",
					"real",
					"recover",
					"delete"
				]
			};
			return {
				name: "Go",
				aliases: ["golang"],
				keywords: KEYWORDS,
				illegal: "</",
				contains: [
					hljs.C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					{
						className: "string",
						variants: [
							hljs.QUOTE_STRING_MODE,
							hljs.APOS_STRING_MODE,
							{
								begin: "`",
								end: "`"
							}
						]
					},
					{
						className: "number",
						variants: [
							{
								match: /-?\b0[xX]\.[a-fA-F0-9](_?[a-fA-F0-9])*[pP][+-]?\d(_?\d)*i?/,
								relevance: 0
							},
							{
								match: /-?\b0[xX](_?[a-fA-F0-9])+((\.([a-fA-F0-9](_?[a-fA-F0-9])*)?)?[pP][+-]?\d(_?\d)*)?i?/,
								relevance: 0
							},
							{
								match: /-?\b0[oO](_?[0-7])*i?/,
								relevance: 0
							},
							{
								match: /-?\b0[bB](_?[01])*i?/,
								relevance: 0
							},
							{
								match: /-?\.\d(_?\d)*([eE][+-]?\d(_?\d)*)?i?/,
								relevance: 0
							},
							{
								match: /-?\b\d(_?\d)*(\.(\d(_?\d)*)?)?([eE][+-]?\d(_?\d)*)?i?/,
								relevance: 0
							}
						]
					},
					{ begin: /:=/ },
					{
						className: "function",
						beginKeywords: "func",
						end: "\\s*(\\{|$)",
						excludeEnd: true,
						contains: [hljs.TITLE_MODE, {
							className: "params",
							begin: /\(/,
							end: /\)/,
							endsParent: true,
							keywords: KEYWORDS,
							illegal: /["']/
						}]
					}
				]
			};
		}
		module.exports = go;
	}));
	var require_graphql = __commonJSMin(((exports, module) => {
		function graphql(hljs) {
			const regex = hljs.regex;
			return {
				name: "GraphQL",
				aliases: ["gql"],
				case_insensitive: true,
				disableAutodetect: false,
				keywords: {
					keyword: [
						"query",
						"mutation",
						"subscription",
						"type",
						"input",
						"schema",
						"directive",
						"interface",
						"union",
						"scalar",
						"fragment",
						"enum",
						"on"
					],
					literal: [
						"true",
						"false",
						"null"
					]
				},
				contains: [
					hljs.HASH_COMMENT_MODE,
					hljs.QUOTE_STRING_MODE,
					hljs.NUMBER_MODE,
					{
						scope: "punctuation",
						match: /[.]{3}/,
						relevance: 0
					},
					{
						scope: "punctuation",
						begin: /[\!\(\)\:\=\[\]\{\|\}]{1}/,
						relevance: 0
					},
					{
						scope: "variable",
						begin: /\$/,
						end: /\W/,
						excludeEnd: true,
						relevance: 0
					},
					{
						scope: "meta",
						match: /@\w+/,
						excludeEnd: true
					},
					{
						scope: "symbol",
						begin: regex.concat(/[_A-Za-z][_0-9A-Za-z]*/, regex.lookahead(/\s*:/)),
						relevance: 0
					}
				],
				illegal: [/[;<']/, /BEGIN/]
			};
		}
		module.exports = graphql;
	}));
	var require_ini = __commonJSMin(((exports, module) => {
		function ini(hljs) {
			const regex = hljs.regex;
			const NUMBERS = {
				className: "number",
				relevance: 0,
				variants: [{ begin: /([+-]+)?[\d]+_[\d_]+/ }, { begin: hljs.NUMBER_RE }]
			};
			const COMMENTS = hljs.COMMENT();
			COMMENTS.variants = [{
				begin: /;/,
				end: /$/
			}, {
				begin: /#/,
				end: /$/
			}];
			const VARIABLES = {
				className: "variable",
				variants: [{ begin: /\$[\w\d"][\w\d_]*/ }, { begin: /\$\{(.*?)\}/ }]
			};
			const LITERALS = {
				className: "literal",
				begin: /\bon|off|true|false|yes|no\b/
			};
			const STRINGS = {
				className: "string",
				contains: [hljs.BACKSLASH_ESCAPE],
				variants: [
					{
						begin: "'''",
						end: "'''",
						relevance: 10
					},
					{
						begin: "\"\"\"",
						end: "\"\"\"",
						relevance: 10
					},
					{
						begin: "\"",
						end: "\""
					},
					{
						begin: "'",
						end: "'"
					}
				]
			};
			const ARRAY = {
				begin: /\[/,
				end: /\]/,
				contains: [
					COMMENTS,
					LITERALS,
					VARIABLES,
					STRINGS,
					NUMBERS,
					"self"
				],
				relevance: 0
			};
			const ANY_KEY = regex.either(/[A-Za-z0-9_-]+/, /"(\\"|[^"])*"/, /'[^']*'/);
			return {
				name: "TOML, also INI",
				aliases: ["toml"],
				case_insensitive: true,
				illegal: /\S/,
				contains: [
					COMMENTS,
					{
						className: "section",
						begin: /\[+/,
						end: /\]+/
					},
					{
						begin: regex.concat(ANY_KEY, "(\\s*\\.\\s*", ANY_KEY, ")*", regex.lookahead(/\s*=\s*[^#\s]/)),
						className: "attr",
						starts: {
							end: /$/,
							contains: [
								COMMENTS,
								ARRAY,
								LITERALS,
								VARIABLES,
								STRINGS,
								NUMBERS
							]
						}
					}
				]
			};
		}
		module.exports = ini;
	}));
	var require_java = __commonJSMin(((exports, module) => {
		var decimalDigits = "[0-9](_*[0-9])*";
		var frac = `\\.(${decimalDigits})`;
		var hexDigits = "[0-9a-fA-F](_*[0-9a-fA-F])*";
		var NUMERIC = {
			className: "number",
			variants: [
				{ begin: `(\\b(${decimalDigits})((${frac})|\\.)?|(${frac}))[eE][+-]?(${decimalDigits})[fFdD]?\\b` },
				{ begin: `\\b(${decimalDigits})((${frac})[fFdD]?\\b|\\.([fFdD]\\b)?)` },
				{ begin: `(${frac})[fFdD]?\\b` },
				{ begin: `\\b(${decimalDigits})[fFdD]\\b` },
				{ begin: `\\b0[xX]((${hexDigits})\\.?|(${hexDigits})?\\.(${hexDigits}))[pP][+-]?(${decimalDigits})[fFdD]?\\b` },
				{ begin: "\\b(0|[1-9](_*[0-9])*)[lL]?\\b" },
				{ begin: `\\b0[xX](${hexDigits})[lL]?\\b` },
				{ begin: "\\b0(_*[0-7])*[lL]?\\b" },
				{ begin: "\\b0[bB][01](_*[01])*[lL]?\\b" }
			],
			relevance: 0
		};
		function recurRegex(re, substitution, depth) {
			if (depth === -1) return "";
			return re.replace(substitution, (_) => {
				return recurRegex(re, substitution, depth - 1);
			});
		}
		function java(hljs) {
			const regex = hljs.regex;
			const JAVA_IDENT_RE = "[À-ʸa-zA-Z_$][À-ʸa-zA-Z_$0-9]*";
			const ARRAY_BRACKETS_OPTIONAL_RE = "(?:(?:\\s*\\[\\s*])+)?";
			const TYPE_ARG_RE = "(?:\\?(?:\\s+(?:extends|super)\\s+[À-ʸa-zA-Z_$][À-ʸa-zA-Z_$0-9]*<@@@>(?:(?:\\s*\\[\\s*])+)?)?|[À-ʸa-zA-Z_$][À-ʸa-zA-Z_$0-9]*<@@@>(?:(?:\\s*\\[\\s*])+)?)";
			const TYPE_ARGS_OPTIONAL_RE = recurRegex("(?:\\s*<\\s*" + TYPE_ARG_RE + "(?:\\s*,\\s*" + TYPE_ARG_RE + ")*\\s*>)?", /<@@@>/g, 2);
			const KEYWORDS = {
				keyword: [
					"synchronized",
					"abstract",
					"private",
					"var",
					"static",
					"if",
					"const ",
					"for",
					"while",
					"strictfp",
					"finally",
					"protected",
					"import",
					"native",
					"final",
					"void",
					"enum",
					"else",
					"break",
					"transient",
					"catch",
					"instanceof",
					"volatile",
					"case",
					"assert",
					"package",
					"default",
					"public",
					"try",
					"switch",
					"continue",
					"throws",
					"protected",
					"public",
					"private",
					"module",
					"requires",
					"exports",
					"do",
					"sealed",
					"yield",
					"permits",
					"goto",
					"when"
				],
				literal: [
					"false",
					"true",
					"null"
				],
				type: [
					"char",
					"boolean",
					"long",
					"float",
					"int",
					"byte",
					"short",
					"double"
				],
				built_in: ["super", "this"]
			};
			const ANNOTATION = {
				className: "meta",
				begin: "@" + JAVA_IDENT_RE,
				contains: [{
					begin: /\(/,
					end: /\)/,
					contains: ["self"]
				}]
			};
			const PARAMS = {
				className: "params",
				begin: /\(/,
				end: /\)/,
				keywords: KEYWORDS,
				relevance: 0,
				contains: [hljs.C_BLOCK_COMMENT_MODE],
				endsParent: true
			};
			return {
				name: "Java",
				aliases: ["jsp"],
				keywords: KEYWORDS,
				illegal: /<\/|#/,
				contains: [
					hljs.COMMENT("/\\*\\*", "\\*/", {
						relevance: 0,
						contains: [{
							begin: /\w+@/,
							relevance: 0
						}, {
							className: "doctag",
							begin: "@[A-Za-z]+"
						}]
					}),
					{
						begin: /import java\.[a-z]+\./,
						keywords: "import",
						relevance: 2
					},
					hljs.C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					{
						begin: /"""/,
						end: /"""/,
						className: "string",
						contains: [hljs.BACKSLASH_ESCAPE]
					},
					hljs.APOS_STRING_MODE,
					hljs.QUOTE_STRING_MODE,
					{
						match: [
							/\b(?:class|interface|enum|extends|implements|new)/,
							/\s+/,
							JAVA_IDENT_RE
						],
						className: {
							1: "keyword",
							3: "title.class"
						}
					},
					{
						match: /non-sealed/,
						scope: "keyword"
					},
					{
						beginKeywords: "new throw return else yield assert",
						relevance: 0
					},
					{
						begin: [
							JAVA_IDENT_RE,
							regex.concat(TYPE_ARGS_OPTIONAL_RE, ARRAY_BRACKETS_OPTIONAL_RE, /\s+/),
							JAVA_IDENT_RE,
							ARRAY_BRACKETS_OPTIONAL_RE,
							/\s*/,
							/=(?!=)/
						],
						className: {
							1: "type",
							3: "variable",
							6: "operator"
						}
					},
					{
						begin: [
							/record/,
							/\s+/,
							JAVA_IDENT_RE
						],
						className: {
							1: "keyword",
							3: "title.class"
						},
						contains: [
							PARAMS,
							hljs.C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE
						]
					},
					{
						begin: [
							JAVA_IDENT_RE,
							regex.concat(TYPE_ARGS_OPTIONAL_RE, ARRAY_BRACKETS_OPTIONAL_RE, /\s+/),
							JAVA_IDENT_RE,
							/\s*(?=\()/
						],
						className: {
							1: "type",
							3: "title.function"
						},
						keywords: KEYWORDS,
						contains: [
							{
								className: "params",
								begin: /\(/,
								end: /\)/,
								keywords: KEYWORDS,
								relevance: 0,
								contains: [
									ANNOTATION,
									hljs.APOS_STRING_MODE,
									hljs.QUOTE_STRING_MODE,
									NUMERIC,
									hljs.C_BLOCK_COMMENT_MODE
								]
							},
							hljs.C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE
						]
					},
					NUMERIC,
					ANNOTATION
				]
			};
		}
		module.exports = java;
	}));
	var require_javascript = __commonJSMin(((exports, module) => {
		var IDENT_RE = "[A-Za-z$_][0-9A-Za-z$_]*";
		var KEYWORDS = [
			"as",
			"in",
			"of",
			"if",
			"for",
			"while",
			"finally",
			"var",
			"new",
			"function",
			"do",
			"return",
			"void",
			"else",
			"break",
			"catch",
			"instanceof",
			"with",
			"throw",
			"case",
			"default",
			"try",
			"switch",
			"continue",
			"typeof",
			"delete",
			"let",
			"yield",
			"const",
			"class",
			"debugger",
			"async",
			"await",
			"static",
			"import",
			"from",
			"export",
			"extends",
			"using"
		];
		var LITERALS = [
			"true",
			"false",
			"null",
			"undefined",
			"NaN",
			"Infinity"
		];
		var TYPES = [
			"Object",
			"Function",
			"Boolean",
			"Symbol",
			"Math",
			"Date",
			"Number",
			"BigInt",
			"String",
			"RegExp",
			"Array",
			"Float32Array",
			"Float64Array",
			"Int8Array",
			"Uint8Array",
			"Uint8ClampedArray",
			"Int16Array",
			"Int32Array",
			"Uint16Array",
			"Uint32Array",
			"BigInt64Array",
			"BigUint64Array",
			"Set",
			"Map",
			"WeakSet",
			"WeakMap",
			"ArrayBuffer",
			"SharedArrayBuffer",
			"Atomics",
			"DataView",
			"JSON",
			"Promise",
			"Generator",
			"GeneratorFunction",
			"AsyncFunction",
			"Reflect",
			"Proxy",
			"Intl",
			"WebAssembly"
		];
		var ERROR_TYPES = [
			"Error",
			"EvalError",
			"InternalError",
			"RangeError",
			"ReferenceError",
			"SyntaxError",
			"TypeError",
			"URIError"
		];
		var BUILT_IN_GLOBALS = [
			"setInterval",
			"setTimeout",
			"clearInterval",
			"clearTimeout",
			"require",
			"exports",
			"eval",
			"isFinite",
			"isNaN",
			"parseFloat",
			"parseInt",
			"decodeURI",
			"decodeURIComponent",
			"encodeURI",
			"encodeURIComponent",
			"escape",
			"unescape"
		];
		var BUILT_IN_VARIABLES = [
			"arguments",
			"this",
			"super",
			"console",
			"window",
			"document",
			"localStorage",
			"sessionStorage",
			"module",
			"self",
			"global"
		];
		var BUILT_INS = [].concat(BUILT_IN_GLOBALS, TYPES, ERROR_TYPES);
		function javascript(hljs) {
			const regex = hljs.regex;
			const hasClosingTag = (match, { after }) => {
				const tag = "</" + match[0].slice(1);
				return match.input.indexOf(tag, after) !== -1;
			};
			const IDENT_RE$1 = IDENT_RE;
			const FRAGMENT = {
				begin: "<>",
				end: "</>"
			};
			const XML_SELF_CLOSING = /<[A-Za-z0-9\\._:-]+\s*\/>/;
			const XML_TAG = {
				begin: /<[A-Za-z0-9\\._:-]+/,
				end: /\/[A-Za-z0-9\\._:-]+>|\/>/,
				isTrulyOpeningTag: (match, response) => {
					const afterMatchIndex = match[0].length + match.index;
					const nextChar = match.input[afterMatchIndex];
					if (nextChar === "<" || nextChar === ",") {
						response.ignoreMatch();
						return;
					}
					if (nextChar === ">") {
						if (!hasClosingTag(match, { after: afterMatchIndex })) response.ignoreMatch();
					}
					let m;
					const afterMatch = match.input.substring(afterMatchIndex);
					if (m = afterMatch.match(/^\s*=/)) {
						response.ignoreMatch();
						return;
					}
					if (m = afterMatch.match(/^\s+extends\s+/)) {
						if (m.index === 0) {
							response.ignoreMatch();
							return;
						}
					}
				}
			};
			const KEYWORDS$1 = {
				$pattern: IDENT_RE,
				keyword: KEYWORDS,
				literal: LITERALS,
				built_in: BUILT_INS,
				"variable.language": BUILT_IN_VARIABLES
			};
			const decimalDigits = "[0-9](_?[0-9])*";
			const frac = `\\.(${decimalDigits})`;
			const decimalInteger = `0|[1-9](_?[0-9])*|0[0-7]*[89][0-9]*`;
			const NUMBER = {
				className: "number",
				variants: [
					{ begin: `(\\b(${decimalInteger})((${frac})|\\.)?|(${frac}))[eE][+-]?(${decimalDigits})\\b` },
					{ begin: `\\b(${decimalInteger})\\b((${frac})\\b|\\.)?|(${frac})\\b` },
					{ begin: `\\b(0|[1-9](_?[0-9])*)n\\b` },
					{ begin: "\\b0[xX][0-9a-fA-F](_?[0-9a-fA-F])*n?\\b" },
					{ begin: "\\b0[bB][0-1](_?[0-1])*n?\\b" },
					{ begin: "\\b0[oO][0-7](_?[0-7])*n?\\b" },
					{ begin: "\\b0[0-7]+n?\\b" }
				],
				relevance: 0
			};
			const SUBST = {
				className: "subst",
				begin: "\\$\\{",
				end: "\\}",
				keywords: KEYWORDS$1,
				contains: []
			};
			const HTML_TEMPLATE = {
				begin: ".?html`",
				end: "",
				starts: {
					end: "`",
					returnEnd: false,
					contains: [hljs.BACKSLASH_ESCAPE, SUBST],
					subLanguage: "xml"
				}
			};
			const CSS_TEMPLATE = {
				begin: ".?css`",
				end: "",
				starts: {
					end: "`",
					returnEnd: false,
					contains: [hljs.BACKSLASH_ESCAPE, SUBST],
					subLanguage: "css"
				}
			};
			const GRAPHQL_TEMPLATE = {
				begin: ".?gql`",
				end: "",
				starts: {
					end: "`",
					returnEnd: false,
					contains: [hljs.BACKSLASH_ESCAPE, SUBST],
					subLanguage: "graphql"
				}
			};
			const TEMPLATE_STRING = {
				className: "string",
				begin: "`",
				end: "`",
				contains: [hljs.BACKSLASH_ESCAPE, SUBST]
			};
			const COMMENT = {
				className: "comment",
				variants: [
					hljs.COMMENT(/\/\*\*(?!\/)/, "\\*/", {
						relevance: 0,
						contains: [{
							begin: "(?=@[A-Za-z]+)",
							relevance: 0,
							contains: [
								{
									className: "doctag",
									begin: "@[A-Za-z]+"
								},
								{
									className: "type",
									begin: "\\{",
									end: "\\}",
									excludeEnd: true,
									excludeBegin: true,
									relevance: 0
								},
								{
									className: "variable",
									begin: IDENT_RE$1 + "(?=\\s*(-)|$)",
									endsParent: true,
									relevance: 0
								},
								{
									begin: /(?=[^\n])\s/,
									relevance: 0
								}
							]
						}]
					}),
					hljs.C_BLOCK_COMMENT_MODE,
					hljs.C_LINE_COMMENT_MODE
				]
			};
			const SUBST_INTERNALS = [
				hljs.APOS_STRING_MODE,
				hljs.QUOTE_STRING_MODE,
				HTML_TEMPLATE,
				CSS_TEMPLATE,
				GRAPHQL_TEMPLATE,
				TEMPLATE_STRING,
				{ match: /\$\d+/ },
				NUMBER
			];
			SUBST.contains = SUBST_INTERNALS.concat({
				begin: /\{/,
				end: /\}/,
				keywords: KEYWORDS$1,
				contains: ["self"].concat(SUBST_INTERNALS)
			});
			const SUBST_AND_COMMENTS = [].concat(COMMENT, SUBST.contains);
			const PARAMS_CONTAINS = SUBST_AND_COMMENTS.concat([{
				begin: /(\s*)\(/,
				end: /\)/,
				keywords: KEYWORDS$1,
				contains: ["self"].concat(SUBST_AND_COMMENTS)
			}]);
			const PARAMS = {
				className: "params",
				begin: /(\s*)\(/,
				end: /\)/,
				excludeBegin: true,
				excludeEnd: true,
				keywords: KEYWORDS$1,
				contains: PARAMS_CONTAINS
			};
			const CLASS_OR_EXTENDS = { variants: [{
				match: [
					/class/,
					/\s+/,
					IDENT_RE$1,
					/\s+/,
					/extends/,
					/\s+/,
					regex.concat(IDENT_RE$1, "(", regex.concat(/\./, IDENT_RE$1), ")*")
				],
				scope: {
					1: "keyword",
					3: "title.class",
					5: "keyword",
					7: "title.class.inherited"
				}
			}, {
				match: [
					/class/,
					/\s+/,
					IDENT_RE$1
				],
				scope: {
					1: "keyword",
					3: "title.class"
				}
			}] };
			const CLASS_REFERENCE = {
				relevance: 0,
				match: regex.either(/\bJSON/, /\b[A-Z][a-z]+([A-Z][a-z]*|\d)*/, /\b[A-Z]{2,}([A-Z][a-z]+|\d)+([A-Z][a-z]*)*/, /\b[A-Z]{2,}[a-z]+([A-Z][a-z]+|\d)*([A-Z][a-z]*)*/),
				className: "title.class",
				keywords: { _: [...TYPES, ...ERROR_TYPES] }
			};
			const USE_STRICT = {
				label: "use_strict",
				className: "meta",
				relevance: 10,
				begin: /^\s*['"]use (strict|asm)['"]/
			};
			const FUNCTION_DEFINITION = {
				variants: [{ match: [
					/function/,
					/\s+/,
					IDENT_RE$1,
					/(?=\s*\()/
				] }, { match: [/function/, /\s*(?=\()/] }],
				className: {
					1: "keyword",
					3: "title.function"
				},
				label: "func.def",
				contains: [PARAMS],
				illegal: /%/
			};
			const UPPER_CASE_CONSTANT = {
				relevance: 0,
				match: /\b[A-Z][A-Z_0-9]+\b/,
				className: "variable.constant"
			};
			function noneOf(list) {
				return regex.concat("(?!", list.join("|"), ")");
			}
			const FUNCTION_CALL = {
				match: regex.concat(/\b/, noneOf([
					...BUILT_IN_GLOBALS,
					"super",
					"import",
					"await"
				].map((x) => `${x}\\s*\\(`)), IDENT_RE$1, regex.lookahead(/\s*\(/)),
				className: "title.function",
				relevance: 0
			};
			const PROPERTY_ACCESS = {
				begin: regex.concat(/\./, regex.lookahead(regex.concat(IDENT_RE$1, /(?![0-9A-Za-z$_(])/))),
				end: IDENT_RE$1,
				excludeBegin: true,
				keywords: "prototype",
				className: "property",
				relevance: 0
			};
			const GETTER_OR_SETTER = {
				match: [
					/get|set/,
					/\s+/,
					IDENT_RE$1,
					/(?=\()/
				],
				className: {
					1: "keyword",
					3: "title.function"
				},
				contains: [{ begin: /\(\)/ }, PARAMS]
			};
			const FUNC_LEAD_IN_RE = "(\\([^()]*(\\([^()]*(\\([^()]*\\)[^()]*)*\\)[^()]*)*\\)|" + hljs.UNDERSCORE_IDENT_RE + ")\\s*=>";
			const FUNCTION_VARIABLE = {
				match: [
					/const|var|let/,
					/\s+/,
					IDENT_RE$1,
					/\s*/,
					/=\s*/,
					/(async\s*)?/,
					regex.lookahead(FUNC_LEAD_IN_RE)
				],
				keywords: "async",
				className: {
					1: "keyword",
					3: "title.function"
				},
				contains: [PARAMS]
			};
			return {
				name: "JavaScript",
				aliases: [
					"js",
					"jsx",
					"mjs",
					"cjs"
				],
				keywords: KEYWORDS$1,
				exports: {
					PARAMS_CONTAINS,
					CLASS_REFERENCE
				},
				illegal: /#(?![$_A-Za-z])/,
				contains: [
					hljs.SHEBANG({
						label: "shebang",
						binary: "node",
						relevance: 5
					}),
					USE_STRICT,
					hljs.APOS_STRING_MODE,
					hljs.QUOTE_STRING_MODE,
					HTML_TEMPLATE,
					CSS_TEMPLATE,
					GRAPHQL_TEMPLATE,
					TEMPLATE_STRING,
					COMMENT,
					{ match: /\$\d+/ },
					NUMBER,
					CLASS_REFERENCE,
					{
						scope: "attr",
						match: IDENT_RE$1 + regex.lookahead(":"),
						relevance: 0
					},
					FUNCTION_VARIABLE,
					{
						begin: "(" + hljs.RE_STARTERS_RE + "|\\b(case|return|throw)\\b)\\s*",
						keywords: "return throw case",
						relevance: 0,
						contains: [
							COMMENT,
							hljs.REGEXP_MODE,
							{
								className: "function",
								begin: FUNC_LEAD_IN_RE,
								returnBegin: true,
								end: "\\s*=>",
								contains: [{
									className: "params",
									variants: [
										{
											begin: hljs.UNDERSCORE_IDENT_RE,
											relevance: 0
										},
										{
											className: null,
											begin: /\(\s*\)/,
											skip: true
										},
										{
											begin: /(\s*)\(/,
											end: /\)/,
											excludeBegin: true,
											excludeEnd: true,
											keywords: KEYWORDS$1,
											contains: PARAMS_CONTAINS
										}
									]
								}]
							},
							{
								begin: /,/,
								relevance: 0
							},
							{
								match: /\s+/,
								relevance: 0
							},
							{
								variants: [
									{
										begin: FRAGMENT.begin,
										end: FRAGMENT.end
									},
									{ match: XML_SELF_CLOSING },
									{
										begin: XML_TAG.begin,
										"on:begin": XML_TAG.isTrulyOpeningTag,
										end: XML_TAG.end
									}
								],
								subLanguage: "xml",
								contains: [{
									begin: XML_TAG.begin,
									end: XML_TAG.end,
									skip: true,
									contains: ["self"]
								}]
							}
						]
					},
					FUNCTION_DEFINITION,
					{ beginKeywords: "while if switch catch for" },
					{
						begin: "\\b(?!function)" + hljs.UNDERSCORE_IDENT_RE + "\\([^()]*(\\([^()]*(\\([^()]*\\)[^()]*)*\\)[^()]*)*\\)\\s*\\{",
						returnBegin: true,
						label: "func.def",
						contains: [PARAMS, hljs.inherit(hljs.TITLE_MODE, {
							begin: IDENT_RE$1,
							className: "title.function"
						})]
					},
					{
						match: /\.\.\./,
						relevance: 0
					},
					PROPERTY_ACCESS,
					{
						match: "\\$" + IDENT_RE$1,
						relevance: 0
					},
					{
						match: [/\bconstructor(?=\s*\()/],
						className: { 1: "title.function" },
						contains: [PARAMS]
					},
					FUNCTION_CALL,
					UPPER_CASE_CONSTANT,
					CLASS_OR_EXTENDS,
					GETTER_OR_SETTER,
					{ match: /\$[(.]/ }
				]
			};
		}
		module.exports = javascript;
	}));
	var require_json = __commonJSMin(((exports, module) => {
		var EXTENDED_NUMBER_MODE = {
			scope: "number",
			match: "([-+]?)(\\b0[xX][a-fA-F0-9]+|(\\b\\d+(\\.\\d*)?|\\.\\d+)([eE][-+]?\\d+)?)|NaN|[-+]?Infinity",
			relevance: 0
		};
		function json(hljs) {
			const ATTRIBUTE = {
				className: "attr",
				begin: /(("(\\.|[^\\"\r\n])*")|('(\\.|[^\\'\r\n])*'))(?=\s*:)/,
				relevance: 1.01
			};
			const PUNCTUATION = {
				match: /[{}[\],:]/,
				className: "punctuation",
				relevance: 0
			};
			const LITERALS = [
				"true",
				"false",
				"null"
			];
			const LITERALS_MODE = {
				scope: "literal",
				beginKeywords: LITERALS.join(" ")
			};
			return {
				name: "JSON",
				aliases: ["jsonc", "json5"],
				keywords: { literal: LITERALS },
				contains: [
					ATTRIBUTE,
					PUNCTUATION,
					hljs.APOS_STRING_MODE,
					hljs.QUOTE_STRING_MODE,
					LITERALS_MODE,
					EXTENDED_NUMBER_MODE,
					hljs.C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE
				],
				illegal: "\\S"
			};
		}
		module.exports = json;
	}));
	var require_kotlin = __commonJSMin(((exports, module) => {
		var decimalDigits = "[0-9](_*[0-9])*";
		var frac = `\\.(${decimalDigits})`;
		var hexDigits = "[0-9a-fA-F](_*[0-9a-fA-F])*";
		var NUMERIC = {
			className: "number",
			variants: [
				{ begin: `(\\b(${decimalDigits})((${frac})|\\.)?|(${frac}))[eE][+-]?(${decimalDigits})[fFdD]?\\b` },
				{ begin: `\\b(${decimalDigits})((${frac})[fFdD]?\\b|\\.([fFdD]\\b)?)` },
				{ begin: `(${frac})[fFdD]?\\b` },
				{ begin: `\\b(${decimalDigits})[fFdD]\\b` },
				{ begin: `\\b0[xX]((${hexDigits})\\.?|(${hexDigits})?\\.(${hexDigits}))[pP][+-]?(${decimalDigits})[fFdD]?\\b` },
				{ begin: "\\b(0|[1-9](_*[0-9])*)[lL]?\\b" },
				{ begin: `\\b0[xX](${hexDigits})[lL]?\\b` },
				{ begin: "\\b0(_*[0-7])*[lL]?\\b" },
				{ begin: "\\b0[bB][01](_*[01])*[lL]?\\b" }
			],
			relevance: 0
		};
		function kotlin(hljs) {
			const KEYWORDS = {
				keyword: "abstract as val var vararg get set class object open private protected public noinline crossinline dynamic final enum if else do while for when throw try catch finally import package is in fun override companion reified inline lateinit init interface annotation data sealed internal infix operator out by constructor super tailrec where const inner suspend typealias external expect actual",
				built_in: "Byte Short Char Int Long Boolean Float Double Void Unit Nothing",
				literal: "true false null"
			};
			const KEYWORDS_WITH_LABEL = {
				className: "keyword",
				begin: /\b(break|continue|return|this)\b/,
				starts: { contains: [{
					className: "symbol",
					begin: /@\w+/
				}] }
			};
			const LABEL = {
				className: "symbol",
				begin: hljs.UNDERSCORE_IDENT_RE + "@"
			};
			const SUBST = {
				className: "subst",
				begin: /\$\{/,
				end: /\}/,
				contains: [hljs.C_NUMBER_MODE]
			};
			const VARIABLE = {
				className: "variable",
				begin: "\\$" + hljs.UNDERSCORE_IDENT_RE
			};
			const STRING = {
				className: "string",
				variants: [
					{
						begin: "\"\"\"",
						end: "\"\"\"(?=[^\"])",
						contains: [VARIABLE, SUBST]
					},
					{
						begin: "'",
						end: "'",
						illegal: /\n/,
						contains: [hljs.BACKSLASH_ESCAPE]
					},
					{
						begin: "\"",
						end: "\"",
						illegal: /\n/,
						contains: [
							hljs.BACKSLASH_ESCAPE,
							VARIABLE,
							SUBST
						]
					}
				]
			};
			SUBST.contains.push(STRING);
			const ANNOTATION_USE_SITE = {
				className: "meta",
				begin: "@(?:file|property|field|get|set|receiver|param|setparam|delegate)\\s*:(?:\\s*" + hljs.UNDERSCORE_IDENT_RE + ")?"
			};
			const ANNOTATION = {
				className: "meta",
				begin: "@" + hljs.UNDERSCORE_IDENT_RE,
				contains: [{
					begin: /\(/,
					end: /\)/,
					contains: [hljs.inherit(STRING, { className: "string" }), "self"]
				}]
			};
			const KOTLIN_NUMBER_MODE = NUMERIC;
			const KOTLIN_NESTED_COMMENT = hljs.COMMENT("/\\*", "\\*/", { contains: [hljs.C_BLOCK_COMMENT_MODE] });
			const KOTLIN_PAREN_TYPE = { variants: [{
				className: "type",
				begin: hljs.UNDERSCORE_IDENT_RE
			}, {
				begin: /\(/,
				end: /\)/,
				contains: []
			}] };
			const KOTLIN_PAREN_TYPE2 = KOTLIN_PAREN_TYPE;
			KOTLIN_PAREN_TYPE2.variants[1].contains = [KOTLIN_PAREN_TYPE];
			KOTLIN_PAREN_TYPE.variants[1].contains = [KOTLIN_PAREN_TYPE2];
			return {
				name: "Kotlin",
				aliases: [
					"kt",
					"kts",
					"ktm",
					"ktx"
				],
				keywords: KEYWORDS,
				contains: [
					hljs.COMMENT("/\\*\\*", "\\*/", {
						relevance: 0,
						contains: [{
							className: "doctag",
							begin: "@[A-Za-z]+"
						}]
					}),
					hljs.C_LINE_COMMENT_MODE,
					KOTLIN_NESTED_COMMENT,
					KEYWORDS_WITH_LABEL,
					LABEL,
					ANNOTATION_USE_SITE,
					ANNOTATION,
					{
						className: "function",
						beginKeywords: "fun",
						end: "[(]|$",
						returnBegin: true,
						excludeEnd: true,
						keywords: KEYWORDS,
						relevance: 5,
						contains: [
							{
								begin: hljs.UNDERSCORE_IDENT_RE + "\\s*\\(",
								returnBegin: true,
								relevance: 0,
								contains: [hljs.UNDERSCORE_TITLE_MODE]
							},
							{
								className: "type",
								begin: /</,
								end: />/,
								keywords: "reified",
								relevance: 0
							},
							{
								className: "params",
								begin: /\(/,
								end: /\)/,
								endsParent: true,
								keywords: KEYWORDS,
								relevance: 0,
								contains: [
									{
										begin: /:/,
										end: /[=,\/]/,
										endsWithParent: true,
										contains: [
											KOTLIN_PAREN_TYPE,
											hljs.C_LINE_COMMENT_MODE,
											KOTLIN_NESTED_COMMENT
										],
										relevance: 0
									},
									hljs.C_LINE_COMMENT_MODE,
									KOTLIN_NESTED_COMMENT,
									ANNOTATION_USE_SITE,
									ANNOTATION,
									STRING,
									hljs.C_NUMBER_MODE
								]
							},
							KOTLIN_NESTED_COMMENT
						]
					},
					{
						begin: [
							/class|interface|trait/,
							/\s+/,
							hljs.UNDERSCORE_IDENT_RE
						],
						beginScope: { 3: "title.class" },
						keywords: "class interface trait",
						end: /[:\{(]|$/,
						excludeEnd: true,
						illegal: "extends implements",
						contains: [
							{ beginKeywords: "public protected internal private constructor" },
							hljs.UNDERSCORE_TITLE_MODE,
							{
								className: "type",
								begin: /</,
								end: />/,
								excludeBegin: true,
								excludeEnd: true,
								relevance: 0
							},
							{
								className: "type",
								begin: /[,:]\s*/,
								end: /[<\(,){\s]|$/,
								excludeBegin: true,
								returnEnd: true
							},
							ANNOTATION_USE_SITE,
							ANNOTATION
						]
					},
					STRING,
					{
						className: "meta",
						begin: "^#!/usr/bin/env",
						end: "$",
						illegal: "\n"
					},
					KOTLIN_NUMBER_MODE
				]
			};
		}
		module.exports = kotlin;
	}));
	var require_less = __commonJSMin(((exports, module) => {
		var MODES = (hljs) => {
			return {
				IMPORTANT: {
					scope: "meta",
					begin: "!important"
				},
				BLOCK_COMMENT: hljs.C_BLOCK_COMMENT_MODE,
				HEXCOLOR: {
					scope: "number",
					begin: /#(([0-9a-fA-F]{3,4})|(([0-9a-fA-F]{2}){3,4}))\b/
				},
				UNICODE_RANGE: {
					scope: "number",
					begin: /\b[Uu]\+[0-9A-Fa-f][0-9A-Fa-f?]{0,5}(-[0-9A-Fa-f][0-9A-Fa-f]{0,5})?/
				},
				FUNCTION_DISPATCH: {
					className: "built_in",
					begin: /[\w-]+(?=\()/
				},
				ATTRIBUTE_SELECTOR_MODE: {
					scope: "selector-attr",
					begin: /\[/,
					end: /\]/,
					illegal: "$",
					contains: [hljs.APOS_STRING_MODE, hljs.QUOTE_STRING_MODE]
				},
				CSS_NUMBER_MODE: {
					scope: "number",
					begin: hljs.NUMBER_RE + "(%|em|ex|ch|rem|vw|vh|vmin|vmax|cm|mm|in|pt|pc|px|deg|grad|rad|turn|s|ms|Hz|kHz|dpi|dpcm|dppx)?",
					relevance: 0
				},
				CSS_VARIABLE: {
					className: "attr",
					begin: /--[A-Za-z_][A-Za-z0-9_-]*/
				}
			};
		};
		var HTML_TAGS = [
			"a",
			"abbr",
			"address",
			"article",
			"aside",
			"audio",
			"b",
			"blockquote",
			"body",
			"button",
			"canvas",
			"caption",
			"cite",
			"code",
			"dd",
			"del",
			"details",
			"dfn",
			"div",
			"dl",
			"dt",
			"em",
			"fieldset",
			"figcaption",
			"figure",
			"footer",
			"form",
			"h1",
			"h2",
			"h3",
			"h4",
			"h5",
			"h6",
			"header",
			"hgroup",
			"html",
			"i",
			"iframe",
			"img",
			"input",
			"ins",
			"kbd",
			"label",
			"legend",
			"li",
			"main",
			"mark",
			"menu",
			"nav",
			"object",
			"ol",
			"optgroup",
			"option",
			"p",
			"picture",
			"q",
			"quote",
			"samp",
			"section",
			"select",
			"source",
			"span",
			"strong",
			"summary",
			"sup",
			"table",
			"tbody",
			"td",
			"textarea",
			"tfoot",
			"th",
			"thead",
			"time",
			"tr",
			"ul",
			"var",
			"video"
		];
		var SVG_TAGS = [
			"defs",
			"g",
			"marker",
			"mask",
			"pattern",
			"svg",
			"switch",
			"symbol",
			"feBlend",
			"feColorMatrix",
			"feComponentTransfer",
			"feComposite",
			"feConvolveMatrix",
			"feDiffuseLighting",
			"feDisplacementMap",
			"feFlood",
			"feGaussianBlur",
			"feImage",
			"feMerge",
			"feMorphology",
			"feOffset",
			"feSpecularLighting",
			"feTile",
			"feTurbulence",
			"linearGradient",
			"radialGradient",
			"stop",
			"circle",
			"ellipse",
			"image",
			"line",
			"path",
			"polygon",
			"polyline",
			"rect",
			"text",
			"use",
			"textPath",
			"tspan",
			"foreignObject",
			"clipPath"
		];
		var TAGS = [...HTML_TAGS, ...SVG_TAGS];
		var MEDIA_FEATURES = [
			"any-hover",
			"any-pointer",
			"aspect-ratio",
			"color",
			"color-gamut",
			"color-index",
			"device-aspect-ratio",
			"device-height",
			"device-width",
			"display-mode",
			"forced-colors",
			"grid",
			"height",
			"hover",
			"inverted-colors",
			"monochrome",
			"orientation",
			"overflow-block",
			"overflow-inline",
			"pointer",
			"prefers-color-scheme",
			"prefers-contrast",
			"prefers-reduced-motion",
			"prefers-reduced-transparency",
			"resolution",
			"scan",
			"scripting",
			"update",
			"width",
			"min-width",
			"max-width",
			"min-height",
			"max-height"
		].sort().reverse();
		var PSEUDO_CLASSES = [
			"active",
			"any-link",
			"blank",
			"checked",
			"current",
			"default",
			"defined",
			"dir",
			"disabled",
			"drop",
			"empty",
			"enabled",
			"first",
			"first-child",
			"first-of-type",
			"fullscreen",
			"future",
			"focus",
			"focus-visible",
			"focus-within",
			"has",
			"host",
			"host-context",
			"hover",
			"indeterminate",
			"in-range",
			"invalid",
			"is",
			"lang",
			"last-child",
			"last-of-type",
			"left",
			"link",
			"local-link",
			"not",
			"nth-child",
			"nth-col",
			"nth-last-child",
			"nth-last-col",
			"nth-last-of-type",
			"nth-of-type",
			"only-child",
			"only-of-type",
			"optional",
			"out-of-range",
			"past",
			"placeholder-shown",
			"read-only",
			"read-write",
			"required",
			"right",
			"root",
			"scope",
			"target",
			"target-within",
			"user-invalid",
			"valid",
			"visited",
			"where"
		].sort().reverse();
		var PSEUDO_ELEMENTS = [
			"after",
			"backdrop",
			"before",
			"cue",
			"cue-region",
			"first-letter",
			"first-line",
			"grammar-error",
			"marker",
			"part",
			"placeholder",
			"selection",
			"slotted",
			"spelling-error"
		].sort().reverse();
		var ATTRIBUTES = [
			"accent-color",
			"align-content",
			"align-items",
			"align-self",
			"alignment-baseline",
			"all",
			"anchor-name",
			"animation",
			"animation-composition",
			"animation-delay",
			"animation-direction",
			"animation-duration",
			"animation-fill-mode",
			"animation-iteration-count",
			"animation-name",
			"animation-play-state",
			"animation-range",
			"animation-range-end",
			"animation-range-start",
			"animation-timeline",
			"animation-timing-function",
			"appearance",
			"aspect-ratio",
			"backdrop-filter",
			"backface-visibility",
			"background",
			"background-attachment",
			"background-blend-mode",
			"background-clip",
			"background-color",
			"background-image",
			"background-origin",
			"background-position",
			"background-position-x",
			"background-position-y",
			"background-repeat",
			"background-size",
			"baseline-shift",
			"block-size",
			"border",
			"border-block",
			"border-block-color",
			"border-block-end",
			"border-block-end-color",
			"border-block-end-style",
			"border-block-end-width",
			"border-block-start",
			"border-block-start-color",
			"border-block-start-style",
			"border-block-start-width",
			"border-block-style",
			"border-block-width",
			"border-bottom",
			"border-bottom-color",
			"border-bottom-left-radius",
			"border-bottom-right-radius",
			"border-bottom-style",
			"border-bottom-width",
			"border-collapse",
			"border-color",
			"border-end-end-radius",
			"border-end-start-radius",
			"border-image",
			"border-image-outset",
			"border-image-repeat",
			"border-image-slice",
			"border-image-source",
			"border-image-width",
			"border-inline",
			"border-inline-color",
			"border-inline-end",
			"border-inline-end-color",
			"border-inline-end-style",
			"border-inline-end-width",
			"border-inline-start",
			"border-inline-start-color",
			"border-inline-start-style",
			"border-inline-start-width",
			"border-inline-style",
			"border-inline-width",
			"border-left",
			"border-left-color",
			"border-left-style",
			"border-left-width",
			"border-radius",
			"border-right",
			"border-right-color",
			"border-right-style",
			"border-right-width",
			"border-spacing",
			"border-start-end-radius",
			"border-start-start-radius",
			"border-style",
			"border-top",
			"border-top-color",
			"border-top-left-radius",
			"border-top-right-radius",
			"border-top-style",
			"border-top-width",
			"border-width",
			"bottom",
			"box-align",
			"box-decoration-break",
			"box-direction",
			"box-flex",
			"box-flex-group",
			"box-lines",
			"box-ordinal-group",
			"box-orient",
			"box-pack",
			"box-shadow",
			"box-sizing",
			"break-after",
			"break-before",
			"break-inside",
			"caption-side",
			"caret-color",
			"clear",
			"clip",
			"clip-path",
			"clip-rule",
			"color",
			"color-interpolation",
			"color-interpolation-filters",
			"color-profile",
			"color-rendering",
			"color-scheme",
			"column-count",
			"column-fill",
			"column-gap",
			"column-rule",
			"column-rule-color",
			"column-rule-style",
			"column-rule-width",
			"column-span",
			"column-width",
			"columns",
			"contain",
			"contain-intrinsic-block-size",
			"contain-intrinsic-height",
			"contain-intrinsic-inline-size",
			"contain-intrinsic-size",
			"contain-intrinsic-width",
			"container",
			"container-name",
			"container-type",
			"content",
			"content-visibility",
			"corner-bottom-left-shape",
			"corner-bottom-right-shape",
			"corner-shape",
			"corner-top-left-shape",
			"corner-top-right-shape",
			"counter-increment",
			"counter-reset",
			"counter-set",
			"cue",
			"cue-after",
			"cue-before",
			"cursor",
			"cx",
			"cy",
			"direction",
			"display",
			"dominant-baseline",
			"empty-cells",
			"enable-background",
			"field-sizing",
			"fill",
			"fill-opacity",
			"fill-rule",
			"filter",
			"flex",
			"flex-basis",
			"flex-direction",
			"flex-flow",
			"flex-grow",
			"flex-shrink",
			"flex-wrap",
			"float",
			"flood-color",
			"flood-opacity",
			"flow",
			"font",
			"font-display",
			"font-family",
			"font-feature-settings",
			"font-kerning",
			"font-language-override",
			"font-optical-sizing",
			"font-palette",
			"font-size",
			"font-size-adjust",
			"font-smooth",
			"font-smoothing",
			"font-stretch",
			"font-style",
			"font-synthesis",
			"font-synthesis-position",
			"font-synthesis-small-caps",
			"font-synthesis-style",
			"font-synthesis-weight",
			"font-variant",
			"font-variant-alternates",
			"font-variant-caps",
			"font-variant-east-asian",
			"font-variant-emoji",
			"font-variant-ligatures",
			"font-variant-numeric",
			"font-variant-position",
			"font-variation-settings",
			"font-weight",
			"forced-color-adjust",
			"gap",
			"glyph-orientation-horizontal",
			"glyph-orientation-vertical",
			"grid",
			"grid-area",
			"grid-auto-columns",
			"grid-auto-flow",
			"grid-auto-rows",
			"grid-column",
			"grid-column-end",
			"grid-column-start",
			"grid-gap",
			"grid-row",
			"grid-row-end",
			"grid-row-start",
			"grid-template",
			"grid-template-areas",
			"grid-template-columns",
			"grid-template-rows",
			"hanging-punctuation",
			"height",
			"hyphenate-character",
			"hyphenate-limit-chars",
			"hyphens",
			"icon",
			"image-orientation",
			"image-rendering",
			"image-resolution",
			"ime-mode",
			"initial-letter",
			"initial-letter-align",
			"inline-size",
			"inset",
			"inset-area",
			"inset-block",
			"inset-block-end",
			"inset-block-start",
			"inset-inline",
			"inset-inline-end",
			"inset-inline-start",
			"isolation",
			"justify-content",
			"justify-items",
			"justify-self",
			"kerning",
			"left",
			"letter-spacing",
			"lighting-color",
			"line-break",
			"line-height",
			"line-height-step",
			"list-style",
			"list-style-image",
			"list-style-position",
			"list-style-type",
			"margin",
			"margin-block",
			"margin-block-end",
			"margin-block-start",
			"margin-bottom",
			"margin-inline",
			"margin-inline-end",
			"margin-inline-start",
			"margin-left",
			"margin-right",
			"margin-top",
			"margin-trim",
			"marker",
			"marker-end",
			"marker-mid",
			"marker-start",
			"marks",
			"mask",
			"mask-border",
			"mask-border-mode",
			"mask-border-outset",
			"mask-border-repeat",
			"mask-border-slice",
			"mask-border-source",
			"mask-border-width",
			"mask-clip",
			"mask-composite",
			"mask-image",
			"mask-mode",
			"mask-origin",
			"mask-position",
			"mask-repeat",
			"mask-size",
			"mask-type",
			"masonry-auto-flow",
			"math-depth",
			"math-shift",
			"math-style",
			"max-block-size",
			"max-height",
			"max-inline-size",
			"max-width",
			"min-block-size",
			"min-height",
			"min-inline-size",
			"min-width",
			"mix-blend-mode",
			"nav-down",
			"nav-index",
			"nav-left",
			"nav-right",
			"nav-up",
			"none",
			"normal",
			"object-fit",
			"object-position",
			"offset",
			"offset-anchor",
			"offset-distance",
			"offset-path",
			"offset-position",
			"offset-rotate",
			"opacity",
			"order",
			"orphans",
			"outline",
			"outline-color",
			"outline-offset",
			"outline-style",
			"outline-width",
			"overflow",
			"overflow-anchor",
			"overflow-block",
			"overflow-clip-margin",
			"overflow-inline",
			"overflow-wrap",
			"overflow-x",
			"overflow-y",
			"overlay",
			"overscroll-behavior",
			"overscroll-behavior-block",
			"overscroll-behavior-inline",
			"overscroll-behavior-x",
			"overscroll-behavior-y",
			"padding",
			"padding-block",
			"padding-block-end",
			"padding-block-start",
			"padding-bottom",
			"padding-inline",
			"padding-inline-end",
			"padding-inline-start",
			"padding-left",
			"padding-right",
			"padding-top",
			"page",
			"page-break-after",
			"page-break-before",
			"page-break-inside",
			"paint-order",
			"pause",
			"pause-after",
			"pause-before",
			"perspective",
			"perspective-origin",
			"place-content",
			"place-items",
			"place-self",
			"pointer-events",
			"position",
			"position-anchor",
			"position-visibility",
			"print-color-adjust",
			"quotes",
			"r",
			"resize",
			"rest",
			"rest-after",
			"rest-before",
			"right",
			"rotate",
			"row-gap",
			"ruby-align",
			"ruby-position",
			"scale",
			"scroll-behavior",
			"scroll-margin",
			"scroll-margin-block",
			"scroll-margin-block-end",
			"scroll-margin-block-start",
			"scroll-margin-bottom",
			"scroll-margin-inline",
			"scroll-margin-inline-end",
			"scroll-margin-inline-start",
			"scroll-margin-left",
			"scroll-margin-right",
			"scroll-margin-top",
			"scroll-padding",
			"scroll-padding-block",
			"scroll-padding-block-end",
			"scroll-padding-block-start",
			"scroll-padding-bottom",
			"scroll-padding-inline",
			"scroll-padding-inline-end",
			"scroll-padding-inline-start",
			"scroll-padding-left",
			"scroll-padding-right",
			"scroll-padding-top",
			"scroll-snap-align",
			"scroll-snap-stop",
			"scroll-snap-type",
			"scroll-timeline",
			"scroll-timeline-axis",
			"scroll-timeline-name",
			"scrollbar-color",
			"scrollbar-gutter",
			"scrollbar-width",
			"shape-image-threshold",
			"shape-margin",
			"shape-outside",
			"shape-rendering",
			"speak",
			"speak-as",
			"src",
			"stop-color",
			"stop-opacity",
			"stroke",
			"stroke-dasharray",
			"stroke-dashoffset",
			"stroke-linecap",
			"stroke-linejoin",
			"stroke-miterlimit",
			"stroke-opacity",
			"stroke-width",
			"tab-size",
			"table-layout",
			"text-align",
			"text-align-all",
			"text-align-last",
			"text-anchor",
			"text-combine-upright",
			"text-decoration",
			"text-decoration-color",
			"text-decoration-line",
			"text-decoration-skip",
			"text-decoration-skip-ink",
			"text-decoration-style",
			"text-decoration-thickness",
			"text-emphasis",
			"text-emphasis-color",
			"text-emphasis-position",
			"text-emphasis-style",
			"text-indent",
			"text-justify",
			"text-orientation",
			"text-overflow",
			"text-rendering",
			"text-shadow",
			"text-size-adjust",
			"text-transform",
			"text-underline-offset",
			"text-underline-position",
			"text-wrap",
			"text-wrap-mode",
			"text-wrap-style",
			"timeline-scope",
			"top",
			"touch-action",
			"transform",
			"transform-box",
			"transform-origin",
			"transform-style",
			"transition",
			"transition-behavior",
			"transition-delay",
			"transition-duration",
			"transition-property",
			"transition-timing-function",
			"translate",
			"unicode-bidi",
			"unicode-range",
			"user-modify",
			"user-select",
			"vector-effect",
			"vertical-align",
			"view-timeline",
			"view-timeline-axis",
			"view-timeline-inset",
			"view-timeline-name",
			"view-transition-name",
			"visibility",
			"voice-balance",
			"voice-duration",
			"voice-family",
			"voice-pitch",
			"voice-range",
			"voice-rate",
			"voice-stress",
			"voice-volume",
			"white-space",
			"white-space-collapse",
			"widows",
			"width",
			"will-change",
			"word-break",
			"word-spacing",
			"word-wrap",
			"writing-mode",
			"x",
			"y",
			"z-index",
			"zoom"
		].sort().reverse();
		var PSEUDO_SELECTORS = PSEUDO_CLASSES.concat(PSEUDO_ELEMENTS).sort().reverse();
		function less(hljs) {
			const modes = MODES(hljs);
			const PSEUDO_SELECTORS$1 = PSEUDO_SELECTORS;
			const AT_MODIFIERS = "and or not only";
			const INTERP_IDENT_RE = "([\\w-]+|@\\{[\\w-]+\\})";
			const RULES = [];
			const VALUE_MODES = [];
			const STRING_MODE = function(c) {
				return {
					className: "string",
					begin: "~?" + c + ".*?" + c
				};
			};
			const IDENT_MODE = function(name, begin, relevance) {
				return {
					className: name,
					begin,
					relevance
				};
			};
			const AT_KEYWORDS = {
				$pattern: /[a-z-]+/,
				keyword: AT_MODIFIERS,
				attribute: MEDIA_FEATURES.join(" ")
			};
			const PARENS_MODE = {
				begin: "\\(",
				end: "\\)",
				contains: VALUE_MODES,
				keywords: AT_KEYWORDS,
				relevance: 0
			};
			VALUE_MODES.push(hljs.C_LINE_COMMENT_MODE, hljs.C_BLOCK_COMMENT_MODE, STRING_MODE("'"), STRING_MODE("\""), modes.CSS_NUMBER_MODE, {
				begin: "(url|data-uri)\\(",
				starts: {
					className: "string",
					end: "[\\)\\n]",
					excludeEnd: true
				}
			}, modes.UNICODE_RANGE, modes.HEXCOLOR, PARENS_MODE, IDENT_MODE("variable", "@@?[\\w-]+", 10), IDENT_MODE("variable", "@\\{[\\w-]+\\}"), IDENT_MODE("built_in", "~?`[^`]*?`"), {
				className: "attribute",
				begin: "[\\w-]+\\s*:",
				end: ":",
				returnBegin: true,
				excludeEnd: true
			}, modes.IMPORTANT, { beginKeywords: "and not" }, modes.FUNCTION_DISPATCH);
			const VALUE_WITH_RULESETS = VALUE_MODES.concat({
				begin: /\{/,
				end: /\}/,
				contains: RULES
			});
			const MIXIN_GUARD_MODE = {
				beginKeywords: "when",
				endsWithParent: true,
				contains: [{ beginKeywords: "and not" }].concat(VALUE_MODES)
			};
			const RULE_MODE = {
				begin: INTERP_IDENT_RE + "\\s*:",
				returnBegin: true,
				end: /[;}]/,
				relevance: 0,
				contains: [
					{ begin: /-(webkit|moz|ms|o)-/ },
					modes.CSS_VARIABLE,
					{
						className: "attribute",
						begin: "\\b(" + ATTRIBUTES.join("|") + ")\\b",
						end: /(?=:)/,
						starts: {
							endsWithParent: true,
							illegal: "[<=$]",
							relevance: 0,
							contains: VALUE_MODES
						}
					}
				]
			};
			const AT_RULE_MODE = {
				className: "keyword",
				begin: "@(import|media|charset|font-face|(-[a-z]+-)?keyframes|supports|document|namespace|page|viewport|host)\\b",
				starts: {
					end: "[;{}]",
					keywords: AT_KEYWORDS,
					returnEnd: true,
					contains: VALUE_MODES,
					relevance: 0
				}
			};
			const VAR_RULE_MODE = {
				className: "variable",
				variants: [{
					begin: "@[\\w-]+\\s*:",
					relevance: 15
				}, { begin: "@[\\w-]+" }],
				starts: {
					end: "[;}]",
					returnEnd: true,
					contains: VALUE_WITH_RULESETS
				}
			};
			const SELECTOR_MODE = {
				variants: [{
					begin: "[\\.#:&\\[>]",
					end: "[;{}]"
				}, {
					begin: INTERP_IDENT_RE,
					end: /\{/
				}],
				returnBegin: true,
				returnEnd: true,
				illegal: "[<='$\"]",
				relevance: 0,
				contains: [
					hljs.C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					MIXIN_GUARD_MODE,
					IDENT_MODE("keyword", "all\\b"),
					IDENT_MODE("variable", "@\\{[\\w-]+\\}"),
					{
						begin: "\\b(" + TAGS.join("|") + ")\\b",
						className: "selector-tag"
					},
					modes.CSS_NUMBER_MODE,
					IDENT_MODE("selector-tag", INTERP_IDENT_RE, 0),
					IDENT_MODE("selector-id", "#" + INTERP_IDENT_RE),
					IDENT_MODE("selector-class", "\\." + INTERP_IDENT_RE, 0),
					IDENT_MODE("selector-tag", "&", 0),
					modes.ATTRIBUTE_SELECTOR_MODE,
					{
						className: "selector-pseudo",
						begin: ":(" + PSEUDO_CLASSES.join("|") + ")"
					},
					{
						className: "selector-pseudo",
						begin: ":(:)?(" + PSEUDO_ELEMENTS.join("|") + ")"
					},
					{
						begin: /\(/,
						end: /\)/,
						relevance: 0,
						contains: VALUE_WITH_RULESETS
					},
					{ begin: "!important" },
					modes.FUNCTION_DISPATCH
				]
			};
			const PSEUDO_SELECTOR_MODE = {
				begin: `[\\w-]+:(:)?(${PSEUDO_SELECTORS$1.join("|")})`,
				returnBegin: true,
				contains: [SELECTOR_MODE]
			};
			RULES.push(hljs.C_LINE_COMMENT_MODE, hljs.C_BLOCK_COMMENT_MODE, AT_RULE_MODE, VAR_RULE_MODE, PSEUDO_SELECTOR_MODE, RULE_MODE, SELECTOR_MODE, MIXIN_GUARD_MODE, modes.FUNCTION_DISPATCH);
			return {
				name: "Less",
				case_insensitive: true,
				illegal: "[=>'/<($\"]",
				contains: RULES
			};
		}
		module.exports = less;
	}));
	var require_lua = __commonJSMin(((exports, module) => {
		function lua(hljs) {
			const OPENING_LONG_BRACKET = "\\[=*\\[";
			const CLOSING_LONG_BRACKET = "\\]=*\\]";
			const LONG_BRACKETS = {
				begin: OPENING_LONG_BRACKET,
				end: CLOSING_LONG_BRACKET,
				contains: ["self"]
			};
			const COMMENTS = [hljs.COMMENT("--(?!\\[=*\\[)", "$"), hljs.COMMENT("--\\[=*\\[", CLOSING_LONG_BRACKET, {
				contains: [LONG_BRACKETS],
				relevance: 10
			})];
			return {
				name: "Lua",
				aliases: ["pluto"],
				keywords: {
					$pattern: hljs.UNDERSCORE_IDENT_RE,
					literal: "true false nil",
					keyword: "and break do else elseif end for goto if in local global not or repeat return then until while",
					built_in: "_G _ENV _VERSION __index __newindex __mode __call __metatable __tostring __len __gc __add __sub __mul __div __mod __pow __concat __unm __eq __lt __le assert collectgarbage dofile error getfenv getmetatable ipairs load loadfile loadstring module next pairs pcall print rawequal rawget rawset require select setfenv setmetatable tonumber tostring type unpack xpcall arg self coroutine resume yield status wrap create running debug getupvalue debug sethook getmetatable gethook setmetatable setlocal traceback setfenv getinfo setupvalue getlocal getregistry getfenv io lines write close flush open output type read stderr stdin input stdout popen tmpfile math log max acos huge ldexp pi cos tanh pow deg tan cosh sinh random randomseed frexp ceil floor rad abs sqrt modf asin min mod fmod log10 atan2 exp sin atan os exit setlocale date getenv difftime remove time clock tmpname rename execute package preload loadlib loaded loaders cpath config path seeall string sub upper len gfind rep find match char dump gmatch reverse byte format gsub lower table setn insert getn foreachi maxn foreach concat sort remove"
				},
				contains: COMMENTS.concat([
					{
						className: "function",
						beginKeywords: "function",
						end: "\\)",
						contains: [hljs.inherit(hljs.TITLE_MODE, { begin: "([_a-zA-Z]\\w*\\.)*([_a-zA-Z]\\w*:)?[_a-zA-Z]\\w*" }), {
							className: "params",
							begin: "\\(",
							endsWithParent: true,
							contains: COMMENTS
						}].concat(COMMENTS)
					},
					hljs.C_NUMBER_MODE,
					hljs.APOS_STRING_MODE,
					hljs.QUOTE_STRING_MODE,
					{
						className: "string",
						begin: OPENING_LONG_BRACKET,
						end: CLOSING_LONG_BRACKET,
						contains: [LONG_BRACKETS],
						relevance: 5
					}
				])
			};
		}
		module.exports = lua;
	}));
	var require_makefile = __commonJSMin(((exports, module) => {
		function makefile(hljs) {
			const VARIABLE = {
				className: "variable",
				variants: [{
					begin: "\\$\\(" + hljs.UNDERSCORE_IDENT_RE + "\\)",
					contains: [hljs.BACKSLASH_ESCAPE]
				}, { begin: /\$[@%<?\^\+\*]/ }]
			};
			const QUOTE_STRING = {
				className: "string",
				begin: /"/,
				end: /"/,
				contains: [hljs.BACKSLASH_ESCAPE, VARIABLE]
			};
			const FUNC = {
				className: "variable",
				begin: /\$\([\w-]+\s/,
				end: /\)/,
				keywords: { built_in: "subst patsubst strip findstring filter filter-out sort word wordlist firstword lastword dir notdir suffix basename addsuffix addprefix join wildcard realpath abspath error warning shell origin flavor foreach if or and call eval file value" },
				contains: [VARIABLE, QUOTE_STRING]
			};
			const ASSIGNMENT = { begin: "^" + hljs.UNDERSCORE_IDENT_RE + "\\s*(?=[:+?]?=)" };
			const META = {
				className: "meta",
				begin: /^\.PHONY:/,
				end: /$/,
				keywords: {
					$pattern: /[\.\w]+/,
					keyword: ".PHONY"
				}
			};
			const TARGET = {
				className: "section",
				begin: /^[^\s]+:/,
				end: /$/,
				contains: [VARIABLE]
			};
			return {
				name: "Makefile",
				aliases: [
					"mk",
					"mak",
					"make"
				],
				keywords: {
					$pattern: /[\w-]+/,
					keyword: "define endef undefine ifdef ifndef ifeq ifneq else endif include -include sinclude override export unexport private vpath"
				},
				contains: [
					hljs.HASH_COMMENT_MODE,
					VARIABLE,
					QUOTE_STRING,
					FUNC,
					ASSIGNMENT,
					META,
					TARGET
				]
			};
		}
		module.exports = makefile;
	}));
	var require_perl = __commonJSMin(((exports, module) => {
		function perl(hljs) {
			const regex = hljs.regex;
			const KEYWORDS = [
				"abs",
				"accept",
				"alarm",
				"and",
				"atan2",
				"bind",
				"binmode",
				"bless",
				"break",
				"caller",
				"chdir",
				"chmod",
				"chomp",
				"chop",
				"chown",
				"chr",
				"chroot",
				"class",
				"close",
				"closedir",
				"connect",
				"continue",
				"cos",
				"crypt",
				"dbmclose",
				"dbmopen",
				"defined",
				"delete",
				"die",
				"do",
				"dump",
				"each",
				"else",
				"elsif",
				"endgrent",
				"endhostent",
				"endnetent",
				"endprotoent",
				"endpwent",
				"endservent",
				"eof",
				"eval",
				"exec",
				"exists",
				"exit",
				"exp",
				"fcntl",
				"field",
				"fileno",
				"flock",
				"for",
				"foreach",
				"fork",
				"format",
				"formline",
				"getc",
				"getgrent",
				"getgrgid",
				"getgrnam",
				"gethostbyaddr",
				"gethostbyname",
				"gethostent",
				"getlogin",
				"getnetbyaddr",
				"getnetbyname",
				"getnetent",
				"getpeername",
				"getpgrp",
				"getpriority",
				"getprotobyname",
				"getprotobynumber",
				"getprotoent",
				"getpwent",
				"getpwnam",
				"getpwuid",
				"getservbyname",
				"getservbyport",
				"getservent",
				"getsockname",
				"getsockopt",
				"given",
				"glob",
				"gmtime",
				"goto",
				"grep",
				"gt",
				"hex",
				"if",
				"index",
				"int",
				"ioctl",
				"join",
				"keys",
				"kill",
				"last",
				"lc",
				"lcfirst",
				"length",
				"link",
				"listen",
				"local",
				"localtime",
				"log",
				"lstat",
				"lt",
				"ma",
				"map",
				"method",
				"mkdir",
				"msgctl",
				"msgget",
				"msgrcv",
				"msgsnd",
				"my",
				"ne",
				"next",
				"no",
				"not",
				"oct",
				"open",
				"opendir",
				"or",
				"ord",
				"our",
				"pack",
				"package",
				"pipe",
				"pop",
				"pos",
				"print",
				"printf",
				"prototype",
				"push",
				"q|0",
				"qq",
				"quotemeta",
				"qw",
				"qx",
				"rand",
				"read",
				"readdir",
				"readline",
				"readlink",
				"readpipe",
				"recv",
				"redo",
				"ref",
				"rename",
				"require",
				"reset",
				"return",
				"reverse",
				"rewinddir",
				"rindex",
				"rmdir",
				"say",
				"scalar",
				"seek",
				"seekdir",
				"select",
				"semctl",
				"semget",
				"semop",
				"send",
				"setgrent",
				"sethostent",
				"setnetent",
				"setpgrp",
				"setpriority",
				"setprotoent",
				"setpwent",
				"setservent",
				"setsockopt",
				"shift",
				"shmctl",
				"shmget",
				"shmread",
				"shmwrite",
				"shutdown",
				"sin",
				"sleep",
				"socket",
				"socketpair",
				"sort",
				"splice",
				"split",
				"sprintf",
				"sqrt",
				"srand",
				"stat",
				"state",
				"study",
				"sub",
				"substr",
				"symlink",
				"syscall",
				"sysopen",
				"sysread",
				"sysseek",
				"system",
				"syswrite",
				"tell",
				"telldir",
				"tie",
				"tied",
				"time",
				"times",
				"tr",
				"truncate",
				"uc",
				"ucfirst",
				"umask",
				"undef",
				"unless",
				"unlink",
				"unpack",
				"unshift",
				"untie",
				"until",
				"use",
				"utime",
				"values",
				"vec",
				"wait",
				"waitpid",
				"wantarray",
				"warn",
				"when",
				"while",
				"write",
				"x|0",
				"xor",
				"y|0"
			];
			const REGEX_MODIFIERS = /[dualxmsipngr]{0,12}/;
			const PERL_KEYWORDS = {
				$pattern: /[\w.]+/,
				keyword: KEYWORDS.join(" ")
			};
			const SUBST = {
				className: "subst",
				begin: "[$@]\\{",
				end: "\\}",
				keywords: PERL_KEYWORDS
			};
			const METHOD = {
				begin: /->\{/,
				end: /\}/
			};
			const ATTR = {
				scope: "attr",
				match: /\s+:\s*\w+(\s*\(.*?\))?/
			};
			const VAR = {
				scope: "variable",
				variants: [
					{ begin: /\$\d/ },
					{ begin: regex.concat(/[$%@](?!")(\^\w\b|#\w+(::\w+)*|\{\w+\}|\w+(::\w*)*)/, `(?![A-Za-z])(?![@$%])`) },
					{
						begin: /[$%@](?!")[^\s\w{=]|\$=/,
						relevance: 0
					}
				],
				contains: [ATTR]
			};
			const NUMBER = {
				className: "number",
				variants: [
					{ match: /0?\.[0-9][0-9_]+\b/ },
					{ match: /\bv?(0|[1-9][0-9_]*(\.[0-9_]+)?|[1-9][0-9_]*)\b/ },
					{ match: /\b0[0-7][0-7_]*\b/ },
					{ match: /\b0x[0-9a-fA-F][0-9a-fA-F_]*\b/ },
					{ match: /\b0b[0-1][0-1_]*\b/ }
				],
				relevance: 0
			};
			const STRING_CONTAINS = [
				hljs.BACKSLASH_ESCAPE,
				SUBST,
				VAR
			];
			const REGEX_DELIMS = [
				/!/,
				/\//,
				/\|/,
				/\?/,
				/'/,
				/"/,
				/#/
			];
			const PAIRED_DOUBLE_RE = (prefix, open, close = "\\1") => {
				const middle = close === "\\1" ? close : regex.concat(close, open);
				return regex.concat(regex.concat("(?:", prefix, ")"), open, /(?:\\.|[^\\\/])*?/, middle, /(?:\\.|[^\\\/])*?/, close, REGEX_MODIFIERS);
			};
			const PAIRED_RE = (prefix, open, close) => {
				return regex.concat(regex.concat("(?:", prefix, ")"), open, /(?:\\.|[^\\\/])*?/, close, REGEX_MODIFIERS);
			};
			const PERL_DEFAULT_CONTAINS = [
				VAR,
				hljs.HASH_COMMENT_MODE,
				hljs.COMMENT(/^=\w/, /=cut/, { endsWithParent: true }),
				METHOD,
				{
					className: "string",
					contains: STRING_CONTAINS,
					variants: [
						{
							begin: "q[qwxr]?\\s*\\(",
							end: "\\)",
							relevance: 5
						},
						{
							begin: "q[qwxr]?\\s*\\[",
							end: "\\]",
							relevance: 5
						},
						{
							begin: "q[qwxr]?\\s*\\{",
							end: "\\}",
							relevance: 5
						},
						{
							begin: "q[qwxr]?\\s*\\|",
							end: "\\|",
							relevance: 5
						},
						{
							begin: "q[qwxr]?\\s*<",
							end: ">",
							relevance: 5
						},
						{
							begin: "qw\\s+q",
							end: "q",
							relevance: 5
						},
						{
							begin: "'",
							end: "'",
							contains: [hljs.BACKSLASH_ESCAPE]
						},
						{
							begin: "\"",
							end: "\""
						},
						{
							begin: "`",
							end: "`",
							contains: [hljs.BACKSLASH_ESCAPE]
						},
						{
							begin: /\{\w+\}/,
							relevance: 0
						},
						{
							begin: "-?\\w+\\s*=>",
							relevance: 0
						}
					]
				},
				NUMBER,
				{
					begin: "(\\/\\/|" + hljs.RE_STARTERS_RE + "|\\b(split|return|print|reverse|grep)\\b)\\s*",
					keywords: "split return print reverse grep",
					relevance: 0,
					contains: [
						hljs.HASH_COMMENT_MODE,
						{
							className: "regexp",
							variants: [
								{ begin: PAIRED_DOUBLE_RE("s|tr|y", regex.either(...REGEX_DELIMS, { capture: true })) },
								{ begin: PAIRED_DOUBLE_RE("s|tr|y", "\\(", "\\)") },
								{ begin: PAIRED_DOUBLE_RE("s|tr|y", "\\[", "\\]") },
								{ begin: PAIRED_DOUBLE_RE("s|tr|y", "\\{", "\\}") }
							],
							relevance: 2
						},
						{
							className: "regexp",
							variants: [
								{
									begin: /(m|qr)\/\//,
									relevance: 0
								},
								{ begin: PAIRED_RE("(?:m|qr)?", /\//, /\//) },
								{ begin: PAIRED_RE("m|qr", regex.either(...REGEX_DELIMS, { capture: true }), /\1/) },
								{ begin: PAIRED_RE("m|qr", /\(/, /\)/) },
								{ begin: PAIRED_RE("m|qr", /\[/, /\]/) },
								{ begin: PAIRED_RE("m|qr", /\{/, /\}/) }
							]
						}
					]
				},
				{
					className: "function",
					beginKeywords: "sub method",
					end: "(\\s*\\(.*?\\))?[;{]",
					excludeEnd: true,
					relevance: 5,
					contains: [hljs.TITLE_MODE, ATTR]
				},
				{
					className: "class",
					beginKeywords: "class",
					end: "[;{]",
					excludeEnd: true,
					relevance: 5,
					contains: [
						hljs.TITLE_MODE,
						ATTR,
						NUMBER
					]
				},
				{
					begin: "-\\w\\b",
					relevance: 0
				},
				{
					begin: "^__DATA__$",
					end: "^__END__$",
					subLanguage: "mojolicious",
					contains: [{
						begin: "^@@.*",
						end: "$",
						className: "comment"
					}]
				}
			];
			SUBST.contains = PERL_DEFAULT_CONTAINS;
			METHOD.contains = PERL_DEFAULT_CONTAINS;
			return {
				name: "Perl",
				aliases: ["pl", "pm"],
				keywords: PERL_KEYWORDS,
				contains: PERL_DEFAULT_CONTAINS
			};
		}
		module.exports = perl;
	}));
	var require_objectivec = __commonJSMin(((exports, module) => {
		function objectivec(hljs) {
			const API_CLASS = {
				className: "built_in",
				begin: "\\b(AV|CA|CF|CG|CI|CL|CM|CN|CT|MK|MP|MTK|MTL|NS|SCN|SK|UI|WK|XC)\\w+"
			};
			const IDENTIFIER_RE = /[a-zA-Z@][a-zA-Z0-9_]*/;
			const KEYWORDS = {
				"variable.language": ["this", "super"],
				$pattern: IDENTIFIER_RE,
				keyword: [
					"while",
					"export",
					"sizeof",
					"typedef",
					"const",
					"struct",
					"for",
					"union",
					"volatile",
					"static",
					"mutable",
					"if",
					"do",
					"return",
					"goto",
					"enum",
					"else",
					"break",
					"extern",
					"asm",
					"case",
					"default",
					"register",
					"explicit",
					"typename",
					"switch",
					"continue",
					"inline",
					"readonly",
					"assign",
					"readwrite",
					"self",
					"@synchronized",
					"id",
					"typeof",
					"nonatomic",
					"IBOutlet",
					"IBAction",
					"strong",
					"weak",
					"copy",
					"in",
					"out",
					"inout",
					"bycopy",
					"byref",
					"oneway",
					"__strong",
					"__weak",
					"__block",
					"__autoreleasing",
					"@private",
					"@protected",
					"@public",
					"@try",
					"@property",
					"@end",
					"@throw",
					"@catch",
					"@finally",
					"@autoreleasepool",
					"@synthesize",
					"@dynamic",
					"@selector",
					"@optional",
					"@required",
					"@encode",
					"@package",
					"@import",
					"@defs",
					"@compatibility_alias",
					"__bridge",
					"__bridge_transfer",
					"__bridge_retained",
					"__bridge_retain",
					"__covariant",
					"__contravariant",
					"__kindof",
					"_Nonnull",
					"_Nullable",
					"_Null_unspecified",
					"__FUNCTION__",
					"__PRETTY_FUNCTION__",
					"__attribute__",
					"getter",
					"setter",
					"retain",
					"unsafe_unretained",
					"nonnull",
					"nullable",
					"null_unspecified",
					"null_resettable",
					"class",
					"instancetype",
					"NS_DESIGNATED_INITIALIZER",
					"NS_UNAVAILABLE",
					"NS_REQUIRES_SUPER",
					"NS_RETURNS_INNER_POINTER",
					"NS_INLINE",
					"NS_AVAILABLE",
					"NS_DEPRECATED",
					"NS_ENUM",
					"NS_OPTIONS",
					"NS_SWIFT_UNAVAILABLE",
					"NS_ASSUME_NONNULL_BEGIN",
					"NS_ASSUME_NONNULL_END",
					"NS_REFINED_FOR_SWIFT",
					"NS_SWIFT_NAME",
					"NS_SWIFT_NOTHROW",
					"NS_DURING",
					"NS_HANDLER",
					"NS_ENDHANDLER",
					"NS_VALUERETURN",
					"NS_VOIDRETURN"
				],
				literal: [
					"false",
					"true",
					"FALSE",
					"TRUE",
					"nil",
					"YES",
					"NO",
					"NULL"
				],
				built_in: [
					"dispatch_once_t",
					"dispatch_queue_t",
					"dispatch_sync",
					"dispatch_async",
					"dispatch_once"
				],
				type: [
					"int",
					"float",
					"char",
					"unsigned",
					"signed",
					"short",
					"long",
					"double",
					"wchar_t",
					"unichar",
					"void",
					"bool",
					"BOOL",
					"id|0",
					"_Bool"
				]
			};
			const CLASS_KEYWORDS = {
				$pattern: IDENTIFIER_RE,
				keyword: [
					"@interface",
					"@class",
					"@protocol",
					"@implementation"
				]
			};
			return {
				name: "Objective-C",
				aliases: [
					"mm",
					"objc",
					"obj-c",
					"obj-c++",
					"objective-c++"
				],
				keywords: KEYWORDS,
				illegal: "</",
				contains: [
					API_CLASS,
					hljs.C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					hljs.C_NUMBER_MODE,
					hljs.QUOTE_STRING_MODE,
					hljs.APOS_STRING_MODE,
					{
						className: "string",
						variants: [{
							begin: "@\"",
							end: "\"",
							illegal: "\\n",
							contains: [hljs.BACKSLASH_ESCAPE]
						}]
					},
					{
						className: "meta",
						begin: /#\s*[a-z]+\b/,
						end: /$/,
						keywords: { keyword: "if else elif endif define undef warning error line pragma ifdef ifndef include" },
						contains: [
							{
								begin: /\\\n/,
								relevance: 0
							},
							hljs.inherit(hljs.QUOTE_STRING_MODE, { className: "string" }),
							{
								className: "string",
								begin: /<.*?>/,
								end: /$/,
								illegal: "\\n"
							},
							hljs.C_LINE_COMMENT_MODE,
							hljs.C_BLOCK_COMMENT_MODE
						]
					},
					{
						className: "class",
						begin: "(" + CLASS_KEYWORDS.keyword.join("|") + ")\\b",
						end: /(\{|$)/,
						excludeEnd: true,
						keywords: CLASS_KEYWORDS,
						contains: [hljs.UNDERSCORE_TITLE_MODE]
					},
					{
						begin: "\\." + hljs.UNDERSCORE_IDENT_RE,
						relevance: 0
					}
				]
			};
		}
		module.exports = objectivec;
	}));
	var require_php = __commonJSMin(((exports, module) => {
		function php(hljs) {
			const regex = hljs.regex;
			const NOT_PERL_ETC = /(?![A-Za-z0-9])(?![$])/;
			const IDENT_RE = regex.concat(/[a-zA-Z_\x7f-\xff][a-zA-Z0-9_\x7f-\xff]*/, NOT_PERL_ETC);
			const PASCAL_CASE_CLASS_NAME_RE = regex.concat(/(\\?[A-Z][a-z0-9_\x7f-\xff]+|\\?[A-Z]+(?=[A-Z][a-z0-9_\x7f-\xff])){1,}/, NOT_PERL_ETC);
			const UPCASE_NAME_RE = regex.concat(/[A-Z]+/, NOT_PERL_ETC);
			const VARIABLE = {
				scope: "variable",
				match: "\\$+" + IDENT_RE
			};
			const PREPROCESSOR = {
				scope: "meta",
				variants: [
					{
						begin: /<\?php/,
						relevance: 10
					},
					{ begin: /<\?=/ },
					{
						begin: /<\?/,
						relevance: .1
					},
					{ begin: /\?>/ }
				]
			};
			const SUBST = {
				scope: "subst",
				variants: [{ begin: /\$\w+/ }, {
					begin: /\{\$/,
					end: /\}/
				}]
			};
			const SINGLE_QUOTED = hljs.inherit(hljs.APOS_STRING_MODE, { illegal: null });
			const DOUBLE_QUOTED = hljs.inherit(hljs.QUOTE_STRING_MODE, {
				illegal: null,
				contains: hljs.QUOTE_STRING_MODE.contains.concat(SUBST)
			});
			const HEREDOC = {
				begin: /<<<[ \t]*(?:(\w+)|"(\w+)")\n/,
				end: /[ \t]*(\w+)\b/,
				contains: hljs.QUOTE_STRING_MODE.contains.concat(SUBST),
				"on:begin": (m, resp) => {
					resp.data._beginMatch = m[1] || m[2];
				},
				"on:end": (m, resp) => {
					if (resp.data._beginMatch !== m[1]) resp.ignoreMatch();
				}
			};
			const NOWDOC = hljs.END_SAME_AS_BEGIN({
				begin: /<<<[ \t]*'(\w+)'\n/,
				end: /[ \t]*(\w+)\b/
			});
			const WHITESPACE = "[ 	\n]";
			const STRING = {
				scope: "string",
				variants: [
					DOUBLE_QUOTED,
					SINGLE_QUOTED,
					HEREDOC,
					NOWDOC
				]
			};
			const NUMBER = {
				scope: "number",
				variants: [
					{ begin: `\\b0[bB][01]+(?:_[01]+)*\\b` },
					{ begin: `\\b0[oO][0-7]+(?:_[0-7]+)*\\b` },
					{ begin: `\\b0[xX][\\da-fA-F]+(?:_[\\da-fA-F]+)*\\b` },
					{ begin: `(?:\\b\\d+(?:_\\d+)*(\\.(?:\\d+(?:_\\d+)*))?|\\B\\.\\d+)(?:[eE][+-]?\\d+)?` }
				],
				relevance: 0
			};
			const LITERALS = [
				"false",
				"null",
				"true"
			];
			const KWS = [
				"__CLASS__",
				"__DIR__",
				"__FILE__",
				"__FUNCTION__",
				"__COMPILER_HALT_OFFSET__",
				"__LINE__",
				"__METHOD__",
				"__NAMESPACE__",
				"__TRAIT__",
				"die",
				"echo",
				"exit",
				"include",
				"include_once",
				"print",
				"require",
				"require_once",
				"array",
				"abstract",
				"and",
				"as",
				"binary",
				"bool",
				"boolean",
				"break",
				"callable",
				"case",
				"catch",
				"class",
				"clone",
				"const",
				"continue",
				"declare",
				"default",
				"do",
				"double",
				"else",
				"elseif",
				"empty",
				"enddeclare",
				"endfor",
				"endforeach",
				"endif",
				"endswitch",
				"endwhile",
				"enum",
				"eval",
				"extends",
				"final",
				"finally",
				"float",
				"for",
				"foreach",
				"from",
				"global",
				"goto",
				"if",
				"implements",
				"instanceof",
				"insteadof",
				"int",
				"integer",
				"interface",
				"isset",
				"iterable",
				"list",
				"match|0",
				"mixed",
				"new",
				"never",
				"object",
				"or",
				"private",
				"protected",
				"public",
				"readonly",
				"real",
				"return",
				"string",
				"switch",
				"throw",
				"trait",
				"try",
				"unset",
				"use",
				"var",
				"void",
				"while",
				"xor",
				"yield"
			];
			const BUILT_INS = [
				"Error|0",
				"AppendIterator",
				"ArgumentCountError",
				"ArithmeticError",
				"ArrayIterator",
				"ArrayObject",
				"AssertionError",
				"BadFunctionCallException",
				"BadMethodCallException",
				"CachingIterator",
				"CallbackFilterIterator",
				"CompileError",
				"Countable",
				"DirectoryIterator",
				"DivisionByZeroError",
				"DomainException",
				"EmptyIterator",
				"ErrorException",
				"Exception",
				"FilesystemIterator",
				"FilterIterator",
				"GlobIterator",
				"InfiniteIterator",
				"InvalidArgumentException",
				"IteratorIterator",
				"LengthException",
				"LimitIterator",
				"LogicException",
				"MultipleIterator",
				"NoRewindIterator",
				"OutOfBoundsException",
				"OutOfRangeException",
				"OuterIterator",
				"OverflowException",
				"ParentIterator",
				"ParseError",
				"RangeException",
				"RecursiveArrayIterator",
				"RecursiveCachingIterator",
				"RecursiveCallbackFilterIterator",
				"RecursiveDirectoryIterator",
				"RecursiveFilterIterator",
				"RecursiveIterator",
				"RecursiveIteratorIterator",
				"RecursiveRegexIterator",
				"RecursiveTreeIterator",
				"RegexIterator",
				"RuntimeException",
				"SeekableIterator",
				"SplDoublyLinkedList",
				"SplFileInfo",
				"SplFileObject",
				"SplFixedArray",
				"SplHeap",
				"SplMaxHeap",
				"SplMinHeap",
				"SplObjectStorage",
				"SplObserver",
				"SplPriorityQueue",
				"SplQueue",
				"SplStack",
				"SplSubject",
				"SplTempFileObject",
				"TypeError",
				"UnderflowException",
				"UnexpectedValueException",
				"UnhandledMatchError",
				"ArrayAccess",
				"BackedEnum",
				"Closure",
				"Fiber",
				"Generator",
				"Iterator",
				"IteratorAggregate",
				"Serializable",
				"Stringable",
				"Throwable",
				"Traversable",
				"UnitEnum",
				"WeakReference",
				"WeakMap",
				"Directory",
				"__PHP_Incomplete_Class",
				"parent",
				"php_user_filter",
				"self",
				"static",
				"stdClass"
			];
			const dualCase = (items) => {
				const result = [];
				items.forEach((item) => {
					result.push(item);
					if (item.toLowerCase() === item) result.push(item.toUpperCase());
					else result.push(item.toLowerCase());
				});
				return result;
			};
			const KEYWORDS = {
				keyword: KWS,
				literal: dualCase(LITERALS),
				built_in: BUILT_INS
			};
			const normalizeKeywords = (items) => {
				return items.map((item) => {
					return item.replace(/\|\d+$/, "");
				});
			};
			const CONSTRUCTOR_CALL = { variants: [{
				match: [
					/new/,
					regex.concat(WHITESPACE, "+"),
					regex.concat("(?!", normalizeKeywords(BUILT_INS).join("\\b|"), "\\b)"),
					PASCAL_CASE_CLASS_NAME_RE
				],
				scope: {
					1: "keyword",
					4: "title.class"
				}
			}] };
			const CONSTANT_REFERENCE = regex.concat(IDENT_RE, "\\b(?!\\()");
			const LEFT_AND_RIGHT_SIDE_OF_DOUBLE_COLON = { variants: [
				{
					match: [regex.concat(/::/, regex.lookahead(/(?!class\b)/)), CONSTANT_REFERENCE],
					scope: { 2: "variable.constant" }
				},
				{
					match: [/::/, /class/],
					scope: { 2: "variable.language" }
				},
				{
					match: [
						PASCAL_CASE_CLASS_NAME_RE,
						regex.concat(/::/, regex.lookahead(/(?!class\b)/)),
						CONSTANT_REFERENCE
					],
					scope: {
						1: "title.class",
						3: "variable.constant"
					}
				},
				{
					match: [PASCAL_CASE_CLASS_NAME_RE, regex.concat("::", regex.lookahead(/(?!class\b)/))],
					scope: { 1: "title.class" }
				},
				{
					match: [
						PASCAL_CASE_CLASS_NAME_RE,
						/::/,
						/class/
					],
					scope: {
						1: "title.class",
						3: "variable.language"
					}
				}
			] };
			const NAMED_ARGUMENT = {
				scope: "attr",
				match: regex.concat(IDENT_RE, regex.lookahead(":"), regex.lookahead(/(?!::)/))
			};
			const PARAMS_MODE = {
				relevance: 0,
				begin: /\(/,
				end: /\)/,
				keywords: KEYWORDS,
				contains: [
					NAMED_ARGUMENT,
					VARIABLE,
					LEFT_AND_RIGHT_SIDE_OF_DOUBLE_COLON,
					hljs.C_BLOCK_COMMENT_MODE,
					hljs.C_LINE_COMMENT_MODE,
					hljs.HASH_COMMENT_MODE,
					STRING,
					NUMBER,
					CONSTRUCTOR_CALL
				]
			};
			const FUNCTION_INVOKE = {
				relevance: 0,
				match: [
					/\b/,
					regex.concat("(?!fn\\b|function\\b|", normalizeKeywords(KWS).join("\\b|"), "|", normalizeKeywords(BUILT_INS).join("\\b|"), "\\b)"),
					IDENT_RE,
					regex.concat(WHITESPACE, "*"),
					regex.lookahead(/(?=\()/)
				],
				scope: { 3: "title.function.invoke" },
				contains: [PARAMS_MODE]
			};
			PARAMS_MODE.contains.push(FUNCTION_INVOKE);
			const ATTRIBUTE_CONTAINS = [
				NAMED_ARGUMENT,
				LEFT_AND_RIGHT_SIDE_OF_DOUBLE_COLON,
				hljs.C_BLOCK_COMMENT_MODE,
				hljs.C_LINE_COMMENT_MODE,
				hljs.HASH_COMMENT_MODE,
				STRING,
				NUMBER,
				CONSTRUCTOR_CALL
			];
			const ATTRIBUTES = {
				begin: regex.concat(/#\[\s*\\?/, regex.either(PASCAL_CASE_CLASS_NAME_RE, UPCASE_NAME_RE)),
				beginScope: "meta",
				end: /]/,
				endScope: "meta",
				keywords: {
					literal: LITERALS,
					keyword: ["new", "array"]
				},
				contains: [
					{
						begin: /\[/,
						end: /]/,
						keywords: {
							literal: LITERALS,
							keyword: ["new", "array"]
						},
						contains: ["self", ...ATTRIBUTE_CONTAINS]
					},
					...ATTRIBUTE_CONTAINS,
					{
						scope: "meta",
						variants: [{ match: PASCAL_CASE_CLASS_NAME_RE }, { match: UPCASE_NAME_RE }]
					}
				]
			};
			return {
				case_insensitive: false,
				keywords: KEYWORDS,
				contains: [
					ATTRIBUTES,
					hljs.HASH_COMMENT_MODE,
					hljs.COMMENT("//", "$"),
					hljs.COMMENT("/\\*", "\\*/", { contains: [{
						scope: "doctag",
						match: "@[A-Za-z]+"
					}] }),
					{
						match: /__halt_compiler\(\);/,
						keywords: "__halt_compiler",
						starts: {
							scope: "comment",
							end: hljs.MATCH_NOTHING_RE,
							contains: [{
								match: /\?>/,
								scope: "meta",
								endsParent: true
							}]
						}
					},
					PREPROCESSOR,
					{
						scope: "variable.language",
						match: /\$this\b/
					},
					VARIABLE,
					FUNCTION_INVOKE,
					LEFT_AND_RIGHT_SIDE_OF_DOUBLE_COLON,
					{
						match: [
							/const/,
							/\s/,
							IDENT_RE
						],
						scope: {
							1: "keyword",
							3: "variable.constant"
						}
					},
					CONSTRUCTOR_CALL,
					{
						scope: "function",
						relevance: 0,
						beginKeywords: "fn function",
						end: /[;{]/,
						excludeEnd: true,
						illegal: "[$%\\[]",
						contains: [
							{ beginKeywords: "use" },
							hljs.UNDERSCORE_TITLE_MODE,
							{
								begin: "=>",
								endsParent: true
							},
							{
								scope: "params",
								begin: "\\(",
								end: "\\)",
								excludeBegin: true,
								excludeEnd: true,
								keywords: KEYWORDS,
								contains: [
									"self",
									ATTRIBUTES,
									VARIABLE,
									LEFT_AND_RIGHT_SIDE_OF_DOUBLE_COLON,
									hljs.C_BLOCK_COMMENT_MODE,
									hljs.C_LINE_COMMENT_MODE,
									hljs.HASH_COMMENT_MODE,
									STRING,
									NUMBER
								]
							}
						]
					},
					{
						scope: "class",
						variants: [{
							beginKeywords: "enum",
							illegal: /[($"]/
						}, {
							beginKeywords: "class interface trait",
							illegal: /[:($"]/
						}],
						relevance: 0,
						end: /\{/,
						excludeEnd: true,
						contains: [{ beginKeywords: "extends implements" }, hljs.UNDERSCORE_TITLE_MODE]
					},
					{
						beginKeywords: "namespace",
						relevance: 0,
						end: ";",
						illegal: /[.']/,
						contains: [hljs.inherit(hljs.UNDERSCORE_TITLE_MODE, { scope: "title.class" })]
					},
					{
						beginKeywords: "use",
						relevance: 0,
						end: ";",
						contains: [{
							match: /\b(as|const|function)\b/,
							scope: "keyword"
						}, hljs.UNDERSCORE_TITLE_MODE]
					},
					STRING,
					NUMBER
				]
			};
		}
		module.exports = php;
	}));
	var require_php_template = __commonJSMin(((exports, module) => {
		function phpTemplate(hljs) {
			return {
				name: "PHP template",
				subLanguage: "xml",
				contains: [{
					begin: /<\?(php|=)?/,
					end: /\?>/,
					subLanguage: "php",
					contains: [
						{
							begin: "/\\*",
							end: "\\*/",
							skip: true
						},
						{
							begin: "b\"",
							end: "\"",
							skip: true
						},
						{
							begin: "b'",
							end: "'",
							skip: true
						},
						hljs.inherit(hljs.APOS_STRING_MODE, {
							illegal: null,
							className: null,
							contains: null,
							skip: true
						}),
						hljs.inherit(hljs.QUOTE_STRING_MODE, {
							illegal: null,
							className: null,
							contains: null,
							skip: true
						})
					]
				}]
			};
		}
		module.exports = phpTemplate;
	}));
	var require_plaintext = __commonJSMin(((exports, module) => {
		function plaintext(hljs) {
			return {
				name: "Plain text",
				aliases: ["text", "txt"],
				disableAutodetect: true
			};
		}
		module.exports = plaintext;
	}));
	var require_python = __commonJSMin(((exports, module) => {
		function python(hljs) {
			const regex = hljs.regex;
			const IDENT_RE = /[\p{XID_Start}_]\p{XID_Continue}*/u;
			const RESERVED_WORDS = [
				"and",
				"as",
				"assert",
				"async",
				"await",
				"break",
				"case",
				"class",
				"continue",
				"def",
				"del",
				"elif",
				"else",
				"except",
				"finally",
				"for",
				"from",
				"global",
				"if",
				"import",
				"in",
				"is",
				"lambda",
				"lazy",
				"match",
				"nonlocal|10",
				"not",
				"or",
				"pass",
				"raise",
				"return",
				"try",
				"while",
				"with",
				"yield"
			];
			const KEYWORDS = {
				$pattern: /[A-Za-z]\w+|__\w+__/,
				keyword: RESERVED_WORDS,
				built_in: [
					"__import__",
					"abs",
					"aiter",
					"all",
					"anext",
					"any",
					"ascii",
					"bin",
					"bool",
					"breakpoint",
					"bytearray",
					"bytes",
					"callable",
					"chr",
					"classmethod",
					"compile",
					"complex",
					"delattr",
					"dict",
					"dir",
					"divmod",
					"enumerate",
					"eval",
					"exec",
					"filter",
					"float",
					"format",
					"frozendict",
					"frozenset",
					"getattr",
					"globals",
					"hasattr",
					"hash",
					"help",
					"hex",
					"id",
					"input",
					"int",
					"isinstance",
					"issubclass",
					"iter",
					"len",
					"list",
					"locals",
					"map",
					"max",
					"memoryview",
					"min",
					"next",
					"object",
					"oct",
					"open",
					"ord",
					"pow",
					"print",
					"property",
					"range",
					"repr",
					"reversed",
					"round",
					"sentinel",
					"set",
					"setattr",
					"slice",
					"sorted",
					"staticmethod",
					"str",
					"sum",
					"super",
					"tuple",
					"type",
					"vars",
					"zip"
				],
				literal: [
					"__debug__",
					"Ellipsis",
					"False",
					"None",
					"NotImplemented",
					"True"
				],
				type: [
					"Any",
					"Callable",
					"Coroutine",
					"Dict",
					"List",
					"Literal",
					"Generic",
					"Optional",
					"Sequence",
					"Set",
					"Tuple",
					"Type",
					"Union"
				]
			};
			const PROMPT = {
				className: "meta",
				begin: /^(>>>|\.\.\.) /
			};
			const SUBST = {
				className: "subst",
				begin: /\{/,
				end: /\}/,
				keywords: KEYWORDS,
				illegal: /#/
			};
			const LITERAL_BRACKET = {
				begin: /\{\{/,
				relevance: 0
			};
			const STRING = {
				className: "string",
				contains: [hljs.BACKSLASH_ESCAPE],
				variants: [
					{
						begin: /([uU]|[bB]|[rR]|[bB][rR]|[rR][bB])?'''/,
						end: /'''/,
						contains: [hljs.BACKSLASH_ESCAPE, PROMPT],
						relevance: 10
					},
					{
						begin: /([uU]|[bB]|[rR]|[bB][rR]|[rR][bB])?"""/,
						end: /"""/,
						contains: [hljs.BACKSLASH_ESCAPE, PROMPT],
						relevance: 10
					},
					{
						begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])'''/,
						end: /'''/,
						contains: [
							hljs.BACKSLASH_ESCAPE,
							PROMPT,
							LITERAL_BRACKET,
							SUBST
						]
					},
					{
						begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])"""/,
						end: /"""/,
						contains: [
							hljs.BACKSLASH_ESCAPE,
							PROMPT,
							LITERAL_BRACKET,
							SUBST
						]
					},
					{
						begin: /([uU]|[rR])'/,
						end: /'/,
						relevance: 10
					},
					{
						begin: /([uU]|[rR])"/,
						end: /"/,
						relevance: 10
					},
					{
						begin: /([bB]|[bB][rR]|[rR][bB])'/,
						end: /'/
					},
					{
						begin: /([bB]|[bB][rR]|[rR][bB])"/,
						end: /"/
					},
					{
						begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])'/,
						end: /'/,
						contains: [
							hljs.BACKSLASH_ESCAPE,
							LITERAL_BRACKET,
							SUBST
						]
					},
					{
						begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])"/,
						end: /"/,
						contains: [
							hljs.BACKSLASH_ESCAPE,
							LITERAL_BRACKET,
							SUBST
						]
					},
					hljs.APOS_STRING_MODE,
					hljs.QUOTE_STRING_MODE
				]
			};
			const digitpart = "[0-9](_?[0-9])*";
			const pointfloat = `(\\b(${digitpart}))?\\.(${digitpart})|\\b(${digitpart})\\.`;
			const lookahead = `\\b|${RESERVED_WORDS.join("|")}`;
			const NUMBER = {
				className: "number",
				relevance: 0,
				variants: [
					{ begin: `(\\b(${digitpart})|(${pointfloat}))[eE][+-]?(${digitpart})[jJ]?(?=${lookahead})` },
					{ begin: `(${pointfloat})[jJ]?` },
					{ begin: `\\b([1-9](_?[0-9])*|0+(_?0)*)[lLjJ]?(?=${lookahead})` },
					{ begin: `\\b0[bB](_?[01])+[lL]?(?=${lookahead})` },
					{ begin: `\\b0[oO](_?[0-7])+[lL]?(?=${lookahead})` },
					{ begin: `\\b0[xX](_?[0-9a-fA-F])+[lL]?(?=${lookahead})` },
					{ begin: `\\b(${digitpart})[jJ](?=${lookahead})` }
				]
			};
			const COMMENT_TYPE = {
				className: "comment",
				begin: regex.lookahead(/# type:/),
				end: /$/,
				keywords: KEYWORDS,
				contains: [{ begin: /# type:/ }, {
					begin: /#/,
					end: /\b\B/,
					endsWithParent: true
				}]
			};
			const PARAMS = {
				className: "params",
				variants: [{
					className: "",
					begin: /\(\s*\)/,
					skip: true
				}, {
					begin: /\(/,
					end: /\)/,
					excludeBegin: true,
					excludeEnd: true,
					keywords: KEYWORDS,
					contains: [
						"self",
						PROMPT,
						NUMBER,
						STRING,
						hljs.HASH_COMMENT_MODE
					]
				}]
			};
			SUBST.contains = [
				STRING,
				NUMBER,
				PROMPT
			];
			return {
				name: "Python",
				aliases: [
					"py",
					"gyp",
					"ipython"
				],
				unicodeRegex: true,
				keywords: KEYWORDS,
				illegal: /(<\/|\?)|=>/,
				contains: [
					PROMPT,
					NUMBER,
					{
						scope: "variable.language",
						match: /\bself\b/
					},
					{
						beginKeywords: "if",
						relevance: 0
					},
					{
						match: /\bor\b/,
						scope: "keyword"
					},
					STRING,
					COMMENT_TYPE,
					hljs.HASH_COMMENT_MODE,
					{
						match: [
							/\bdef/,
							/\s+/,
							IDENT_RE
						],
						scope: {
							1: "keyword",
							3: "title.function"
						},
						contains: [PARAMS]
					},
					{
						variants: [{ match: [
							/\bclass/,
							/\s+/,
							IDENT_RE,
							/\s*/,
							/\(\s*/,
							IDENT_RE,
							/\s*\)/
						] }, { match: [
							/\bclass/,
							/\s+/,
							IDENT_RE
						] }],
						scope: {
							1: "keyword",
							3: "title.class",
							6: "title.class.inherited"
						}
					},
					{
						className: "meta",
						begin: /^[\t ]*@/,
						end: /(?=#)|$/,
						contains: [
							NUMBER,
							PARAMS,
							STRING
						]
					}
				]
			};
		}
		module.exports = python;
	}));
	var require_python_repl = __commonJSMin(((exports, module) => {
		function pythonRepl(hljs) {
			return {
				aliases: ["pycon"],
				contains: [{
					className: "meta.prompt",
					starts: {
						end: / |$/,
						starts: {
							end: "$",
							subLanguage: "python"
						}
					},
					variants: [{ begin: /^>>>(?=[ ]|$)/ }, { begin: /^\.\.\.(?=[ ]|$)/ }]
				}]
			};
		}
		module.exports = pythonRepl;
	}));
	var require_r = __commonJSMin(((exports, module) => {
		function r(hljs) {
			const regex = hljs.regex;
			const IDENT_RE = /(?:(?:[a-zA-Z]|\.[._a-zA-Z])[._a-zA-Z0-9]*)|\.(?!\d)/;
			const NUMBER_TYPES_RE = regex.either(/0[xX][0-9a-fA-F]+\.[0-9a-fA-F]*[pP][+-]?\d+i?/, /0[xX][0-9a-fA-F]+(?:[pP][+-]?\d+)?[Li]?/, /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[Li]?/);
			const OPERATORS_RE = /[=!<>:]=|\|\||&&|:::?|<-|<<-|->>|->|\|>|[-+*\/?!$&|:<=>@^~]|\*\*/;
			const PUNCTUATION_RE = regex.either(/[()]/, /[{}]/, /\[\[/, /[[\]]/, /\\/, /,/);
			return {
				name: "R",
				keywords: {
					$pattern: IDENT_RE,
					keyword: "function if in break next repeat else for while",
					literal: "NULL NA TRUE FALSE Inf NaN NA_integer_|10 NA_real_|10 NA_character_|10 NA_complex_|10",
					built_in: "LETTERS letters month.abb month.name pi T F abs acos acosh all any anyNA Arg as.call as.character as.complex as.double as.environment as.integer as.logical as.null.default as.numeric as.raw asin asinh atan atanh attr attributes baseenv browser c call ceiling class Conj cos cosh cospi cummax cummin cumprod cumsum digamma dim dimnames emptyenv exp expression floor forceAndCall gamma gc.time globalenv Im interactive invisible is.array is.atomic is.call is.character is.complex is.double is.environment is.expression is.finite is.function is.infinite is.integer is.language is.list is.logical is.matrix is.na is.name is.nan is.null is.numeric is.object is.pairlist is.raw is.recursive is.single is.symbol lazyLoadDBfetch length lgamma list log max min missing Mod names nargs nzchar oldClass on.exit pos.to.env proc.time prod quote range Re rep retracemem return round seq_along seq_len seq.int sign signif sin sinh sinpi sqrt standardGeneric substitute sum switch tan tanh tanpi tracemem trigamma trunc unclass untracemem UseMethod xtfrm"
				},
				contains: [
					hljs.COMMENT(/#'/, /$/, { contains: [
						{
							scope: "doctag",
							match: /@examples/,
							starts: {
								end: regex.lookahead(regex.either(/\n^#'\s*(?=@[a-zA-Z]+)/, /\n^(?!#')/)),
								endsParent: true
							}
						},
						{
							scope: "doctag",
							begin: "@param",
							end: /$/,
							contains: [{
								scope: "variable",
								variants: [{ match: IDENT_RE }, { match: /`(?:\\.|[^`\\])+`/ }],
								endsParent: true
							}]
						},
						{
							scope: "doctag",
							match: /@[a-zA-Z]+/
						},
						{
							scope: "keyword",
							match: /\\[a-zA-Z]+/
						}
					] }),
					hljs.HASH_COMMENT_MODE,
					{
						scope: "string",
						contains: [hljs.BACKSLASH_ESCAPE],
						variants: [
							hljs.END_SAME_AS_BEGIN({
								begin: /[rR]"(-*)\(/,
								end: /\)(-*)"/
							}),
							hljs.END_SAME_AS_BEGIN({
								begin: /[rR]"(-*)\{/,
								end: /\}(-*)"/
							}),
							hljs.END_SAME_AS_BEGIN({
								begin: /[rR]"(-*)\[/,
								end: /\](-*)"/
							}),
							hljs.END_SAME_AS_BEGIN({
								begin: /[rR]'(-*)\(/,
								end: /\)(-*)'/
							}),
							hljs.END_SAME_AS_BEGIN({
								begin: /[rR]'(-*)\{/,
								end: /\}(-*)'/
							}),
							hljs.END_SAME_AS_BEGIN({
								begin: /[rR]'(-*)\[/,
								end: /\](-*)'/
							}),
							{
								begin: "\"",
								end: "\"",
								relevance: 0
							},
							{
								begin: "'",
								end: "'",
								relevance: 0
							}
						]
					},
					{
						relevance: 0,
						variants: [
							{
								scope: {
									1: "operator",
									2: "number"
								},
								match: [OPERATORS_RE, NUMBER_TYPES_RE]
							},
							{
								scope: {
									1: "operator",
									2: "number"
								},
								match: [/%[^%]*%/, NUMBER_TYPES_RE]
							},
							{
								scope: {
									1: "punctuation",
									2: "number"
								},
								match: [PUNCTUATION_RE, NUMBER_TYPES_RE]
							},
							{
								scope: { 2: "number" },
								match: [/[^a-zA-Z0-9._]|^/, NUMBER_TYPES_RE]
							}
						]
					},
					{
						scope: { 3: "operator" },
						match: [
							IDENT_RE,
							/\s+/,
							/<-/,
							/\s+/
						]
					},
					{
						scope: "operator",
						relevance: 0,
						variants: [{ match: OPERATORS_RE }, { match: /%[^%]*%/ }]
					},
					{
						scope: "punctuation",
						relevance: 0,
						match: PUNCTUATION_RE
					},
					{
						begin: "`",
						end: "`",
						contains: [{ begin: /\\./ }]
					}
				]
			};
		}
		module.exports = r;
	}));
	var require_rust = __commonJSMin(((exports, module) => {
		function rust(hljs) {
			const regex = hljs.regex;
			const RAW_IDENTIFIER = /(r#)?/;
			const UNDERSCORE_IDENT_RE = regex.concat(RAW_IDENTIFIER, hljs.UNDERSCORE_IDENT_RE);
			const IDENT_RE = regex.concat(RAW_IDENTIFIER, hljs.IDENT_RE);
			const FUNCTION_INVOKE = {
				scope: "title.function.invoke",
				relevance: 0,
				begin: regex.concat(/\b/, /(?!(?:let|for|while|if|else|match)\b)/, IDENT_RE, regex.lookahead(/\s*\(/))
			};
			const NUMBER_SUFFIX = "([ui](8|16|32|64|128|size)|f(16|32|64|128))?";
			const KEYWORDS = [
				"abstract",
				"as",
				"async",
				"await",
				"become",
				"box",
				"break",
				"const",
				"continue",
				"crate",
				"do",
				"dyn",
				"else",
				"enum",
				"extern",
				"false",
				"final",
				"fn",
				"for",
				"if",
				"impl",
				"in",
				"let",
				"loop",
				"macro",
				"match",
				"mod",
				"move",
				"mut",
				"override",
				"priv",
				"pub",
				"raw",
				"ref",
				"return",
				"self",
				"Self",
				"static",
				"struct",
				"super",
				"trait",
				"true",
				"try",
				"type",
				"typeof",
				"union",
				"unsafe",
				"unsized",
				"use",
				"virtual",
				"where",
				"while",
				"yield"
			];
			const LITERALS = [
				"true",
				"false",
				"Some",
				"None",
				"Ok",
				"Err"
			];
			const BUILTINS = [
				"drop ",
				"Copy",
				"Send",
				"Sized",
				"Sync",
				"Drop",
				"Fn",
				"FnMut",
				"FnOnce",
				"ToOwned",
				"Clone",
				"Debug",
				"PartialEq",
				"PartialOrd",
				"Eq",
				"Ord",
				"AsRef",
				"AsMut",
				"Into",
				"From",
				"Default",
				"Iterator",
				"Extend",
				"IntoIterator",
				"DoubleEndedIterator",
				"ExactSizeIterator",
				"SliceConcatExt",
				"ToString",
				"assert!",
				"assert_eq!",
				"bitflags!",
				"bytes!",
				"cfg!",
				"col!",
				"concat!",
				"concat_idents!",
				"debug_assert!",
				"debug_assert_eq!",
				"env!",
				"eprintln!",
				"panic!",
				"file!",
				"format!",
				"format_args!",
				"include_bytes!",
				"include_str!",
				"line!",
				"local_data_key!",
				"module_path!",
				"option_env!",
				"print!",
				"println!",
				"select!",
				"stringify!",
				"try!",
				"unimplemented!",
				"unreachable!",
				"vec!",
				"write!",
				"writeln!",
				"macro_rules!",
				"assert_ne!",
				"debug_assert_ne!"
			];
			const TYPES = [
				"i8",
				"i16",
				"i32",
				"i64",
				"i128",
				"isize",
				"u8",
				"u16",
				"u32",
				"u64",
				"u128",
				"usize",
				"f16",
				"f32",
				"f64",
				"f128",
				"str",
				"char",
				"bool",
				"Box",
				"Option",
				"Result",
				"String",
				"Vec"
			];
			return {
				name: "Rust",
				aliases: ["rs"],
				keywords: {
					$pattern: hljs.IDENT_RE + "!?",
					type: TYPES,
					keyword: KEYWORDS,
					literal: LITERALS,
					built_in: BUILTINS
				},
				illegal: "</",
				contains: [
					hljs.C_LINE_COMMENT_MODE,
					hljs.COMMENT("/\\*", "\\*/", { contains: ["self"] }),
					hljs.inherit(hljs.QUOTE_STRING_MODE, {
						begin: /b?"/,
						illegal: null
					}),
					{
						scope: "symbol",
						begin: /'[a-zA-Z_][a-zA-Z0-9_]*(?!')/
					},
					{
						scope: "string",
						variants: [{ begin: /b?r(#*)"(.|\n)*?"\1(?!#)/ }, {
							begin: /b?'/,
							end: /'/,
							contains: [{
								scope: "char.escape",
								match: /\\('|"|\\|\w|x\w{2}|u\w{4}|U\w{8})/
							}]
						}]
					},
					{
						scope: "number",
						variants: [
							{ begin: "\\b0b([01_]+)" + NUMBER_SUFFIX },
							{ begin: "\\b0o([0-7_]+)" + NUMBER_SUFFIX },
							{ begin: "\\b0x([A-Fa-f0-9_]+)" + NUMBER_SUFFIX },
							{ begin: "\\b(\\d[\\d_]*(\\.[0-9_]+)?([eE][+-]?[0-9_]+)?)" + NUMBER_SUFFIX }
						],
						relevance: 0
					},
					{
						begin: [
							/\bsafe/,
							/\s+/,
							/extern/
						],
						scope: {
							1: "keyword",
							3: "keyword"
						}
					},
					{
						begin: [
							/fn/,
							/\s+/,
							UNDERSCORE_IDENT_RE
						],
						scope: {
							1: "keyword",
							3: "title.function"
						}
					},
					{
						scope: "meta",
						begin: "#!?\\[",
						end: "\\]",
						contains: [{
							scope: "string",
							begin: /"/,
							end: /"/,
							contains: [hljs.BACKSLASH_ESCAPE]
						}]
					},
					{
						begin: [
							/let/,
							/\s+/,
							/(?:mut\s+)?/,
							UNDERSCORE_IDENT_RE
						],
						scope: {
							1: "keyword",
							3: "keyword",
							4: "variable"
						}
					},
					{
						begin: [
							/for/,
							/\s+/,
							UNDERSCORE_IDENT_RE,
							/\s+/,
							/in/
						],
						scope: {
							1: "keyword",
							3: "variable",
							5: "keyword"
						}
					},
					{
						begin: [
							/type/,
							/\s+/,
							UNDERSCORE_IDENT_RE
						],
						scope: {
							1: "keyword",
							3: "title.class"
						}
					},
					{
						begin: [
							/(?:trait|enum|struct|union|impl|for)/,
							/\s+/,
							UNDERSCORE_IDENT_RE
						],
						scope: {
							1: "keyword",
							3: "title.class"
						}
					},
					{
						begin: hljs.IDENT_RE + "::",
						keywords: {
							keyword: "Self",
							built_in: BUILTINS,
							type: TYPES
						}
					},
					{
						scope: "punctuation",
						begin: "->"
					},
					FUNCTION_INVOKE
				]
			};
		}
		module.exports = rust;
	}));
	var require_scss = __commonJSMin(((exports, module) => {
		var MODES = (hljs) => {
			return {
				IMPORTANT: {
					scope: "meta",
					begin: "!important"
				},
				BLOCK_COMMENT: hljs.C_BLOCK_COMMENT_MODE,
				HEXCOLOR: {
					scope: "number",
					begin: /#(([0-9a-fA-F]{3,4})|(([0-9a-fA-F]{2}){3,4}))\b/
				},
				UNICODE_RANGE: {
					scope: "number",
					begin: /\b[Uu]\+[0-9A-Fa-f][0-9A-Fa-f?]{0,5}(-[0-9A-Fa-f][0-9A-Fa-f]{0,5})?/
				},
				FUNCTION_DISPATCH: {
					className: "built_in",
					begin: /[\w-]+(?=\()/
				},
				ATTRIBUTE_SELECTOR_MODE: {
					scope: "selector-attr",
					begin: /\[/,
					end: /\]/,
					illegal: "$",
					contains: [hljs.APOS_STRING_MODE, hljs.QUOTE_STRING_MODE]
				},
				CSS_NUMBER_MODE: {
					scope: "number",
					begin: hljs.NUMBER_RE + "(%|em|ex|ch|rem|vw|vh|vmin|vmax|cm|mm|in|pt|pc|px|deg|grad|rad|turn|s|ms|Hz|kHz|dpi|dpcm|dppx)?",
					relevance: 0
				},
				CSS_VARIABLE: {
					className: "attr",
					begin: /--[A-Za-z_][A-Za-z0-9_-]*/
				}
			};
		};
		var HTML_TAGS = [
			"a",
			"abbr",
			"address",
			"article",
			"aside",
			"audio",
			"b",
			"blockquote",
			"body",
			"button",
			"canvas",
			"caption",
			"cite",
			"code",
			"dd",
			"del",
			"details",
			"dfn",
			"div",
			"dl",
			"dt",
			"em",
			"fieldset",
			"figcaption",
			"figure",
			"footer",
			"form",
			"h1",
			"h2",
			"h3",
			"h4",
			"h5",
			"h6",
			"header",
			"hgroup",
			"html",
			"i",
			"iframe",
			"img",
			"input",
			"ins",
			"kbd",
			"label",
			"legend",
			"li",
			"main",
			"mark",
			"menu",
			"nav",
			"object",
			"ol",
			"optgroup",
			"option",
			"p",
			"picture",
			"q",
			"quote",
			"samp",
			"section",
			"select",
			"source",
			"span",
			"strong",
			"summary",
			"sup",
			"table",
			"tbody",
			"td",
			"textarea",
			"tfoot",
			"th",
			"thead",
			"time",
			"tr",
			"ul",
			"var",
			"video"
		];
		var SVG_TAGS = [
			"defs",
			"g",
			"marker",
			"mask",
			"pattern",
			"svg",
			"switch",
			"symbol",
			"feBlend",
			"feColorMatrix",
			"feComponentTransfer",
			"feComposite",
			"feConvolveMatrix",
			"feDiffuseLighting",
			"feDisplacementMap",
			"feFlood",
			"feGaussianBlur",
			"feImage",
			"feMerge",
			"feMorphology",
			"feOffset",
			"feSpecularLighting",
			"feTile",
			"feTurbulence",
			"linearGradient",
			"radialGradient",
			"stop",
			"circle",
			"ellipse",
			"image",
			"line",
			"path",
			"polygon",
			"polyline",
			"rect",
			"text",
			"use",
			"textPath",
			"tspan",
			"foreignObject",
			"clipPath"
		];
		var TAGS = [...HTML_TAGS, ...SVG_TAGS];
		var MEDIA_FEATURES = [
			"any-hover",
			"any-pointer",
			"aspect-ratio",
			"color",
			"color-gamut",
			"color-index",
			"device-aspect-ratio",
			"device-height",
			"device-width",
			"display-mode",
			"forced-colors",
			"grid",
			"height",
			"hover",
			"inverted-colors",
			"monochrome",
			"orientation",
			"overflow-block",
			"overflow-inline",
			"pointer",
			"prefers-color-scheme",
			"prefers-contrast",
			"prefers-reduced-motion",
			"prefers-reduced-transparency",
			"resolution",
			"scan",
			"scripting",
			"update",
			"width",
			"min-width",
			"max-width",
			"min-height",
			"max-height"
		].sort().reverse();
		var PSEUDO_CLASSES = [
			"active",
			"any-link",
			"blank",
			"checked",
			"current",
			"default",
			"defined",
			"dir",
			"disabled",
			"drop",
			"empty",
			"enabled",
			"first",
			"first-child",
			"first-of-type",
			"fullscreen",
			"future",
			"focus",
			"focus-visible",
			"focus-within",
			"has",
			"host",
			"host-context",
			"hover",
			"indeterminate",
			"in-range",
			"invalid",
			"is",
			"lang",
			"last-child",
			"last-of-type",
			"left",
			"link",
			"local-link",
			"not",
			"nth-child",
			"nth-col",
			"nth-last-child",
			"nth-last-col",
			"nth-last-of-type",
			"nth-of-type",
			"only-child",
			"only-of-type",
			"optional",
			"out-of-range",
			"past",
			"placeholder-shown",
			"read-only",
			"read-write",
			"required",
			"right",
			"root",
			"scope",
			"target",
			"target-within",
			"user-invalid",
			"valid",
			"visited",
			"where"
		].sort().reverse();
		var PSEUDO_ELEMENTS = [
			"after",
			"backdrop",
			"before",
			"cue",
			"cue-region",
			"first-letter",
			"first-line",
			"grammar-error",
			"marker",
			"part",
			"placeholder",
			"selection",
			"slotted",
			"spelling-error"
		].sort().reverse();
		var ATTRIBUTES = [
			"accent-color",
			"align-content",
			"align-items",
			"align-self",
			"alignment-baseline",
			"all",
			"anchor-name",
			"animation",
			"animation-composition",
			"animation-delay",
			"animation-direction",
			"animation-duration",
			"animation-fill-mode",
			"animation-iteration-count",
			"animation-name",
			"animation-play-state",
			"animation-range",
			"animation-range-end",
			"animation-range-start",
			"animation-timeline",
			"animation-timing-function",
			"appearance",
			"aspect-ratio",
			"backdrop-filter",
			"backface-visibility",
			"background",
			"background-attachment",
			"background-blend-mode",
			"background-clip",
			"background-color",
			"background-image",
			"background-origin",
			"background-position",
			"background-position-x",
			"background-position-y",
			"background-repeat",
			"background-size",
			"baseline-shift",
			"block-size",
			"border",
			"border-block",
			"border-block-color",
			"border-block-end",
			"border-block-end-color",
			"border-block-end-style",
			"border-block-end-width",
			"border-block-start",
			"border-block-start-color",
			"border-block-start-style",
			"border-block-start-width",
			"border-block-style",
			"border-block-width",
			"border-bottom",
			"border-bottom-color",
			"border-bottom-left-radius",
			"border-bottom-right-radius",
			"border-bottom-style",
			"border-bottom-width",
			"border-collapse",
			"border-color",
			"border-end-end-radius",
			"border-end-start-radius",
			"border-image",
			"border-image-outset",
			"border-image-repeat",
			"border-image-slice",
			"border-image-source",
			"border-image-width",
			"border-inline",
			"border-inline-color",
			"border-inline-end",
			"border-inline-end-color",
			"border-inline-end-style",
			"border-inline-end-width",
			"border-inline-start",
			"border-inline-start-color",
			"border-inline-start-style",
			"border-inline-start-width",
			"border-inline-style",
			"border-inline-width",
			"border-left",
			"border-left-color",
			"border-left-style",
			"border-left-width",
			"border-radius",
			"border-right",
			"border-right-color",
			"border-right-style",
			"border-right-width",
			"border-spacing",
			"border-start-end-radius",
			"border-start-start-radius",
			"border-style",
			"border-top",
			"border-top-color",
			"border-top-left-radius",
			"border-top-right-radius",
			"border-top-style",
			"border-top-width",
			"border-width",
			"bottom",
			"box-align",
			"box-decoration-break",
			"box-direction",
			"box-flex",
			"box-flex-group",
			"box-lines",
			"box-ordinal-group",
			"box-orient",
			"box-pack",
			"box-shadow",
			"box-sizing",
			"break-after",
			"break-before",
			"break-inside",
			"caption-side",
			"caret-color",
			"clear",
			"clip",
			"clip-path",
			"clip-rule",
			"color",
			"color-interpolation",
			"color-interpolation-filters",
			"color-profile",
			"color-rendering",
			"color-scheme",
			"column-count",
			"column-fill",
			"column-gap",
			"column-rule",
			"column-rule-color",
			"column-rule-style",
			"column-rule-width",
			"column-span",
			"column-width",
			"columns",
			"contain",
			"contain-intrinsic-block-size",
			"contain-intrinsic-height",
			"contain-intrinsic-inline-size",
			"contain-intrinsic-size",
			"contain-intrinsic-width",
			"container",
			"container-name",
			"container-type",
			"content",
			"content-visibility",
			"corner-bottom-left-shape",
			"corner-bottom-right-shape",
			"corner-shape",
			"corner-top-left-shape",
			"corner-top-right-shape",
			"counter-increment",
			"counter-reset",
			"counter-set",
			"cue",
			"cue-after",
			"cue-before",
			"cursor",
			"cx",
			"cy",
			"direction",
			"display",
			"dominant-baseline",
			"empty-cells",
			"enable-background",
			"field-sizing",
			"fill",
			"fill-opacity",
			"fill-rule",
			"filter",
			"flex",
			"flex-basis",
			"flex-direction",
			"flex-flow",
			"flex-grow",
			"flex-shrink",
			"flex-wrap",
			"float",
			"flood-color",
			"flood-opacity",
			"flow",
			"font",
			"font-display",
			"font-family",
			"font-feature-settings",
			"font-kerning",
			"font-language-override",
			"font-optical-sizing",
			"font-palette",
			"font-size",
			"font-size-adjust",
			"font-smooth",
			"font-smoothing",
			"font-stretch",
			"font-style",
			"font-synthesis",
			"font-synthesis-position",
			"font-synthesis-small-caps",
			"font-synthesis-style",
			"font-synthesis-weight",
			"font-variant",
			"font-variant-alternates",
			"font-variant-caps",
			"font-variant-east-asian",
			"font-variant-emoji",
			"font-variant-ligatures",
			"font-variant-numeric",
			"font-variant-position",
			"font-variation-settings",
			"font-weight",
			"forced-color-adjust",
			"gap",
			"glyph-orientation-horizontal",
			"glyph-orientation-vertical",
			"grid",
			"grid-area",
			"grid-auto-columns",
			"grid-auto-flow",
			"grid-auto-rows",
			"grid-column",
			"grid-column-end",
			"grid-column-start",
			"grid-gap",
			"grid-row",
			"grid-row-end",
			"grid-row-start",
			"grid-template",
			"grid-template-areas",
			"grid-template-columns",
			"grid-template-rows",
			"hanging-punctuation",
			"height",
			"hyphenate-character",
			"hyphenate-limit-chars",
			"hyphens",
			"icon",
			"image-orientation",
			"image-rendering",
			"image-resolution",
			"ime-mode",
			"initial-letter",
			"initial-letter-align",
			"inline-size",
			"inset",
			"inset-area",
			"inset-block",
			"inset-block-end",
			"inset-block-start",
			"inset-inline",
			"inset-inline-end",
			"inset-inline-start",
			"isolation",
			"justify-content",
			"justify-items",
			"justify-self",
			"kerning",
			"left",
			"letter-spacing",
			"lighting-color",
			"line-break",
			"line-height",
			"line-height-step",
			"list-style",
			"list-style-image",
			"list-style-position",
			"list-style-type",
			"margin",
			"margin-block",
			"margin-block-end",
			"margin-block-start",
			"margin-bottom",
			"margin-inline",
			"margin-inline-end",
			"margin-inline-start",
			"margin-left",
			"margin-right",
			"margin-top",
			"margin-trim",
			"marker",
			"marker-end",
			"marker-mid",
			"marker-start",
			"marks",
			"mask",
			"mask-border",
			"mask-border-mode",
			"mask-border-outset",
			"mask-border-repeat",
			"mask-border-slice",
			"mask-border-source",
			"mask-border-width",
			"mask-clip",
			"mask-composite",
			"mask-image",
			"mask-mode",
			"mask-origin",
			"mask-position",
			"mask-repeat",
			"mask-size",
			"mask-type",
			"masonry-auto-flow",
			"math-depth",
			"math-shift",
			"math-style",
			"max-block-size",
			"max-height",
			"max-inline-size",
			"max-width",
			"min-block-size",
			"min-height",
			"min-inline-size",
			"min-width",
			"mix-blend-mode",
			"nav-down",
			"nav-index",
			"nav-left",
			"nav-right",
			"nav-up",
			"none",
			"normal",
			"object-fit",
			"object-position",
			"offset",
			"offset-anchor",
			"offset-distance",
			"offset-path",
			"offset-position",
			"offset-rotate",
			"opacity",
			"order",
			"orphans",
			"outline",
			"outline-color",
			"outline-offset",
			"outline-style",
			"outline-width",
			"overflow",
			"overflow-anchor",
			"overflow-block",
			"overflow-clip-margin",
			"overflow-inline",
			"overflow-wrap",
			"overflow-x",
			"overflow-y",
			"overlay",
			"overscroll-behavior",
			"overscroll-behavior-block",
			"overscroll-behavior-inline",
			"overscroll-behavior-x",
			"overscroll-behavior-y",
			"padding",
			"padding-block",
			"padding-block-end",
			"padding-block-start",
			"padding-bottom",
			"padding-inline",
			"padding-inline-end",
			"padding-inline-start",
			"padding-left",
			"padding-right",
			"padding-top",
			"page",
			"page-break-after",
			"page-break-before",
			"page-break-inside",
			"paint-order",
			"pause",
			"pause-after",
			"pause-before",
			"perspective",
			"perspective-origin",
			"place-content",
			"place-items",
			"place-self",
			"pointer-events",
			"position",
			"position-anchor",
			"position-visibility",
			"print-color-adjust",
			"quotes",
			"r",
			"resize",
			"rest",
			"rest-after",
			"rest-before",
			"right",
			"rotate",
			"row-gap",
			"ruby-align",
			"ruby-position",
			"scale",
			"scroll-behavior",
			"scroll-margin",
			"scroll-margin-block",
			"scroll-margin-block-end",
			"scroll-margin-block-start",
			"scroll-margin-bottom",
			"scroll-margin-inline",
			"scroll-margin-inline-end",
			"scroll-margin-inline-start",
			"scroll-margin-left",
			"scroll-margin-right",
			"scroll-margin-top",
			"scroll-padding",
			"scroll-padding-block",
			"scroll-padding-block-end",
			"scroll-padding-block-start",
			"scroll-padding-bottom",
			"scroll-padding-inline",
			"scroll-padding-inline-end",
			"scroll-padding-inline-start",
			"scroll-padding-left",
			"scroll-padding-right",
			"scroll-padding-top",
			"scroll-snap-align",
			"scroll-snap-stop",
			"scroll-snap-type",
			"scroll-timeline",
			"scroll-timeline-axis",
			"scroll-timeline-name",
			"scrollbar-color",
			"scrollbar-gutter",
			"scrollbar-width",
			"shape-image-threshold",
			"shape-margin",
			"shape-outside",
			"shape-rendering",
			"speak",
			"speak-as",
			"src",
			"stop-color",
			"stop-opacity",
			"stroke",
			"stroke-dasharray",
			"stroke-dashoffset",
			"stroke-linecap",
			"stroke-linejoin",
			"stroke-miterlimit",
			"stroke-opacity",
			"stroke-width",
			"tab-size",
			"table-layout",
			"text-align",
			"text-align-all",
			"text-align-last",
			"text-anchor",
			"text-combine-upright",
			"text-decoration",
			"text-decoration-color",
			"text-decoration-line",
			"text-decoration-skip",
			"text-decoration-skip-ink",
			"text-decoration-style",
			"text-decoration-thickness",
			"text-emphasis",
			"text-emphasis-color",
			"text-emphasis-position",
			"text-emphasis-style",
			"text-indent",
			"text-justify",
			"text-orientation",
			"text-overflow",
			"text-rendering",
			"text-shadow",
			"text-size-adjust",
			"text-transform",
			"text-underline-offset",
			"text-underline-position",
			"text-wrap",
			"text-wrap-mode",
			"text-wrap-style",
			"timeline-scope",
			"top",
			"touch-action",
			"transform",
			"transform-box",
			"transform-origin",
			"transform-style",
			"transition",
			"transition-behavior",
			"transition-delay",
			"transition-duration",
			"transition-property",
			"transition-timing-function",
			"translate",
			"unicode-bidi",
			"unicode-range",
			"user-modify",
			"user-select",
			"vector-effect",
			"vertical-align",
			"view-timeline",
			"view-timeline-axis",
			"view-timeline-inset",
			"view-timeline-name",
			"view-transition-name",
			"visibility",
			"voice-balance",
			"voice-duration",
			"voice-family",
			"voice-pitch",
			"voice-range",
			"voice-rate",
			"voice-stress",
			"voice-volume",
			"white-space",
			"white-space-collapse",
			"widows",
			"width",
			"will-change",
			"word-break",
			"word-spacing",
			"word-wrap",
			"writing-mode",
			"x",
			"y",
			"z-index",
			"zoom"
		].sort().reverse();
		function scss(hljs) {
			const modes = MODES(hljs);
			const PSEUDO_ELEMENTS$1 = PSEUDO_ELEMENTS;
			const PSEUDO_CLASSES$1 = PSEUDO_CLASSES;
			const AT_IDENTIFIER = "@[a-z-]+";
			const AT_MODIFIERS = "and or not only";
			const VARIABLE = {
				className: "variable",
				begin: "(\\$[a-zA-Z-][a-zA-Z0-9_-]*)\\b",
				relevance: 0
			};
			return {
				name: "SCSS",
				case_insensitive: true,
				illegal: "[=/|']",
				contains: [
					hljs.C_LINE_COMMENT_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					modes.CSS_NUMBER_MODE,
					{
						className: "selector-id",
						begin: "#[A-Za-z0-9_-]+",
						relevance: 0
					},
					{
						className: "selector-class",
						begin: "\\.[A-Za-z0-9_-]+",
						relevance: 0
					},
					modes.ATTRIBUTE_SELECTOR_MODE,
					{
						className: "selector-tag",
						begin: "\\b(" + TAGS.join("|") + ")\\b",
						relevance: 0
					},
					{
						className: "selector-pseudo",
						begin: ":(" + PSEUDO_CLASSES$1.join("|") + ")"
					},
					{
						className: "selector-pseudo",
						begin: ":(:)?(" + PSEUDO_ELEMENTS$1.join("|") + ")"
					},
					VARIABLE,
					{
						begin: /\(/,
						end: /\)/,
						contains: [modes.CSS_NUMBER_MODE]
					},
					modes.CSS_VARIABLE,
					{
						className: "attribute",
						begin: "\\b(" + ATTRIBUTES.join("|") + ")\\b"
					},
					{ begin: "\\b(whitespace|wait|w-resize|visible|vertical-text|vertical-ideographic|uppercase|upper-roman|upper-alpha|underline|transparent|top|thin|thick|text|text-top|text-bottom|tb-rl|table-header-group|table-footer-group|sw-resize|super|strict|static|square|solid|small-caps|separate|se-resize|scroll|s-resize|rtl|row-resize|ridge|right|repeat|repeat-y|repeat-x|relative|progress|pointer|overline|outside|outset|oblique|nowrap|not-allowed|normal|none|nw-resize|no-repeat|no-drop|newspaper|ne-resize|n-resize|move|middle|medium|ltr|lr-tb|lowercase|lower-roman|lower-alpha|loose|list-item|line|line-through|line-edge|lighter|left|keep-all|justify|italic|inter-word|inter-ideograph|inside|inset|inline|inline-block|inherit|inactive|ideograph-space|ideograph-parenthesis|ideograph-numeric|ideograph-alpha|horizontal|hidden|help|hand|groove|fixed|ellipsis|e-resize|double|dotted|distribute|distribute-space|distribute-letter|distribute-all-lines|disc|disabled|default|decimal|dashed|crosshair|collapse|col-resize|circle|char|center|capitalize|break-word|break-all|bottom|both|bolder|bold|block|bidi-override|below|baseline|auto|always|all-scroll|absolute|table|table-cell)\\b" },
					{
						begin: /:/,
						end: /[;}{]/,
						relevance: 0,
						contains: [
							modes.BLOCK_COMMENT,
							VARIABLE,
							modes.HEXCOLOR,
							modes.CSS_NUMBER_MODE,
							modes.UNICODE_RANGE,
							hljs.QUOTE_STRING_MODE,
							hljs.APOS_STRING_MODE,
							modes.IMPORTANT,
							modes.FUNCTION_DISPATCH
						]
					},
					{
						begin: "@(page|font-face)",
						keywords: {
							$pattern: AT_IDENTIFIER,
							keyword: "@page @font-face"
						}
					},
					{
						begin: "@",
						end: "[{;]",
						returnBegin: true,
						keywords: {
							$pattern: /[a-z-]+/,
							keyword: AT_MODIFIERS,
							attribute: MEDIA_FEATURES.join(" ")
						},
						contains: [
							{
								begin: AT_IDENTIFIER,
								className: "keyword"
							},
							{
								begin: /[a-z-]+(?=:)/,
								className: "attribute"
							},
							VARIABLE,
							hljs.QUOTE_STRING_MODE,
							hljs.APOS_STRING_MODE,
							modes.HEXCOLOR,
							modes.CSS_NUMBER_MODE
						]
					},
					modes.FUNCTION_DISPATCH
				]
			};
		}
		module.exports = scss;
	}));
	var require_shell = __commonJSMin(((exports, module) => {
		function shell(hljs) {
			return {
				name: "Shell Session",
				aliases: ["console", "shellsession"],
				contains: [{
					className: "meta.prompt",
					begin: /^\s{0,3}[./~\w\d[\]()@-]*[>%$#][ ]?/,
					starts: {
						end: /[^\\](?=\s*$)/,
						subLanguage: "bash"
					}
				}]
			};
		}
		module.exports = shell;
	}));
	var require_sql = __commonJSMin(((exports, module) => {
		function sql(hljs) {
			const regex = hljs.regex;
			const COMMENT_MODE = hljs.COMMENT("--", "$");
			const STRING = {
				scope: "string",
				variants: [{
					begin: /'/,
					end: /'/,
					contains: [{ match: /''/ }]
				}]
			};
			const QUOTED_IDENTIFIER = {
				begin: /"/,
				end: /"/,
				contains: [{ match: /""/ }]
			};
			const LITERALS = [
				"true",
				"false",
				"unknown"
			];
			const MULTI_WORD_TYPES = [
				"double precision",
				"large object",
				"with timezone",
				"without timezone"
			];
			const TYPES = [
				"bigint",
				"binary",
				"blob",
				"boolean",
				"char",
				"character",
				"clob",
				"date",
				"dec",
				"decfloat",
				"decimal",
				"float",
				"int",
				"integer",
				"interval",
				"nchar",
				"nclob",
				"national",
				"numeric",
				"real",
				"row",
				"smallint",
				"time",
				"timestamp",
				"varchar",
				"varying",
				"varbinary"
			];
			const NON_RESERVED_WORDS = [
				"add",
				"asc",
				"collation",
				"desc",
				"final",
				"first",
				"last",
				"view"
			];
			const RESERVED_WORDS = [
				"abs",
				"acos",
				"all",
				"allocate",
				"alter",
				"and",
				"any",
				"are",
				"array",
				"array_agg",
				"array_max_cardinality",
				"as",
				"asensitive",
				"asin",
				"asymmetric",
				"at",
				"atan",
				"atomic",
				"authorization",
				"avg",
				"begin",
				"begin_frame",
				"begin_partition",
				"between",
				"bigint",
				"binary",
				"blob",
				"boolean",
				"both",
				"by",
				"call",
				"called",
				"cardinality",
				"cascaded",
				"case",
				"cast",
				"ceil",
				"ceiling",
				"char",
				"char_length",
				"character",
				"character_length",
				"check",
				"classifier",
				"clob",
				"close",
				"coalesce",
				"collate",
				"collect",
				"column",
				"commit",
				"condition",
				"connect",
				"constraint",
				"contains",
				"convert",
				"copy",
				"corr",
				"corresponding",
				"cos",
				"cosh",
				"count",
				"covar_pop",
				"covar_samp",
				"create",
				"cross",
				"cube",
				"cume_dist",
				"current",
				"current_catalog",
				"current_date",
				"current_default_transform_group",
				"current_path",
				"current_role",
				"current_row",
				"current_schema",
				"current_time",
				"current_timestamp",
				"current_path",
				"current_role",
				"current_transform_group_for_type",
				"current_user",
				"cursor",
				"cycle",
				"date",
				"day",
				"deallocate",
				"dec",
				"decimal",
				"decfloat",
				"declare",
				"default",
				"define",
				"delete",
				"dense_rank",
				"deref",
				"describe",
				"deterministic",
				"disconnect",
				"distinct",
				"double",
				"drop",
				"dynamic",
				"each",
				"element",
				"else",
				"empty",
				"end",
				"end_frame",
				"end_partition",
				"end-exec",
				"equals",
				"escape",
				"every",
				"except",
				"exec",
				"execute",
				"exists",
				"exp",
				"external",
				"extract",
				"false",
				"fetch",
				"filter",
				"first_value",
				"float",
				"floor",
				"for",
				"foreign",
				"frame_row",
				"free",
				"from",
				"full",
				"function",
				"fusion",
				"get",
				"global",
				"grant",
				"group",
				"grouping",
				"groups",
				"having",
				"hold",
				"hour",
				"identity",
				"in",
				"indicator",
				"initial",
				"inner",
				"inout",
				"insensitive",
				"insert",
				"int",
				"integer",
				"intersect",
				"intersection",
				"interval",
				"into",
				"is",
				"join",
				"json_array",
				"json_arrayagg",
				"json_exists",
				"json_object",
				"json_objectagg",
				"json_query",
				"json_table",
				"json_table_primitive",
				"json_value",
				"lag",
				"language",
				"large",
				"last_value",
				"lateral",
				"lead",
				"leading",
				"left",
				"like",
				"like_regex",
				"listagg",
				"ln",
				"local",
				"localtime",
				"localtimestamp",
				"log",
				"log10",
				"lower",
				"match",
				"match_number",
				"match_recognize",
				"matches",
				"max",
				"member",
				"merge",
				"method",
				"min",
				"minute",
				"mod",
				"modifies",
				"module",
				"month",
				"multiset",
				"national",
				"natural",
				"nchar",
				"nclob",
				"new",
				"no",
				"none",
				"normalize",
				"not",
				"nth_value",
				"ntile",
				"null",
				"nullif",
				"numeric",
				"octet_length",
				"occurrences_regex",
				"of",
				"offset",
				"old",
				"omit",
				"on",
				"one",
				"only",
				"open",
				"or",
				"order",
				"out",
				"outer",
				"over",
				"overlaps",
				"overlay",
				"parameter",
				"partition",
				"pattern",
				"per",
				"percent",
				"percent_rank",
				"percentile_cont",
				"percentile_disc",
				"period",
				"portion",
				"position",
				"position_regex",
				"power",
				"precedes",
				"precision",
				"prepare",
				"primary",
				"procedure",
				"ptf",
				"range",
				"rank",
				"reads",
				"real",
				"recursive",
				"ref",
				"references",
				"referencing",
				"regr_avgx",
				"regr_avgy",
				"regr_count",
				"regr_intercept",
				"regr_r2",
				"regr_slope",
				"regr_sxx",
				"regr_sxy",
				"regr_syy",
				"release",
				"result",
				"return",
				"returns",
				"revoke",
				"right",
				"rollback",
				"rollup",
				"row",
				"row_number",
				"rows",
				"running",
				"savepoint",
				"scope",
				"scroll",
				"search",
				"second",
				"seek",
				"select",
				"sensitive",
				"session_user",
				"set",
				"show",
				"similar",
				"sin",
				"sinh",
				"skip",
				"smallint",
				"some",
				"specific",
				"specifictype",
				"sql",
				"sqlexception",
				"sqlstate",
				"sqlwarning",
				"sqrt",
				"start",
				"static",
				"stddev_pop",
				"stddev_samp",
				"submultiset",
				"subset",
				"substring",
				"substring_regex",
				"succeeds",
				"sum",
				"symmetric",
				"system",
				"system_time",
				"system_user",
				"table",
				"tablesample",
				"tan",
				"tanh",
				"then",
				"time",
				"timestamp",
				"timezone_hour",
				"timezone_minute",
				"to",
				"trailing",
				"translate",
				"translate_regex",
				"translation",
				"treat",
				"trigger",
				"trim",
				"trim_array",
				"true",
				"truncate",
				"uescape",
				"union",
				"unique",
				"unknown",
				"unnest",
				"update",
				"upper",
				"user",
				"using",
				"value",
				"values",
				"value_of",
				"var_pop",
				"var_samp",
				"varbinary",
				"varchar",
				"varying",
				"versioning",
				"when",
				"whenever",
				"where",
				"width_bucket",
				"window",
				"with",
				"within",
				"without",
				"year"
			];
			const RESERVED_FUNCTIONS = [
				"abs",
				"acos",
				"array_agg",
				"asin",
				"atan",
				"avg",
				"cast",
				"ceil",
				"ceiling",
				"coalesce",
				"corr",
				"cos",
				"cosh",
				"count",
				"covar_pop",
				"covar_samp",
				"cume_dist",
				"dense_rank",
				"deref",
				"element",
				"exp",
				"extract",
				"first_value",
				"floor",
				"json_array",
				"json_arrayagg",
				"json_exists",
				"json_object",
				"json_objectagg",
				"json_query",
				"json_table",
				"json_table_primitive",
				"json_value",
				"lag",
				"last_value",
				"lead",
				"listagg",
				"ln",
				"log",
				"log10",
				"lower",
				"max",
				"min",
				"mod",
				"nth_value",
				"ntile",
				"nullif",
				"percent_rank",
				"percentile_cont",
				"percentile_disc",
				"position",
				"position_regex",
				"power",
				"rank",
				"regr_avgx",
				"regr_avgy",
				"regr_count",
				"regr_intercept",
				"regr_r2",
				"regr_slope",
				"regr_sxx",
				"regr_sxy",
				"regr_syy",
				"row_number",
				"sin",
				"sinh",
				"sqrt",
				"stddev_pop",
				"stddev_samp",
				"substring",
				"substring_regex",
				"sum",
				"tan",
				"tanh",
				"translate",
				"translate_regex",
				"treat",
				"trim",
				"trim_array",
				"unnest",
				"upper",
				"value_of",
				"var_pop",
				"var_samp",
				"width_bucket"
			];
			const POSSIBLE_WITHOUT_PARENS = [
				"current_catalog",
				"current_date",
				"current_default_transform_group",
				"current_path",
				"current_role",
				"current_schema",
				"current_transform_group_for_type",
				"current_user",
				"session_user",
				"system_time",
				"system_user",
				"current_time",
				"localtime",
				"current_timestamp",
				"localtimestamp"
			];
			const COMBOS = [
				"create table",
				"insert into",
				"primary key",
				"foreign key",
				"not null",
				"alter table",
				"add constraint",
				"grouping sets",
				"on overflow",
				"character set",
				"respect nulls",
				"ignore nulls",
				"nulls first",
				"nulls last",
				"depth first",
				"breadth first"
			];
			const FUNCTIONS = RESERVED_FUNCTIONS;
			const KEYWORDS = [...RESERVED_WORDS, ...NON_RESERVED_WORDS].filter((keyword) => {
				return !RESERVED_FUNCTIONS.includes(keyword);
			});
			const VARIABLE = {
				scope: "variable",
				match: /@[a-z0-9][a-z0-9_]*/
			};
			const OPERATOR = {
				scope: "operator",
				match: /[-+*/=%^~]|&&?|\|\|?|!=?|<(?:=>?|<|>)?|>[>=]?/,
				relevance: 0
			};
			const FUNCTION_CALL = {
				match: regex.concat(/\b/, regex.either(...FUNCTIONS), /\s*\(/),
				relevance: 0,
				keywords: { built_in: FUNCTIONS }
			};
			function kws_to_regex(list) {
				return regex.concat(/\b/, regex.either(...list.map((kw) => {
					return kw.replace(/\s+/, "\\s+");
				})), /\b/);
			}
			const MULTI_WORD_KEYWORDS = {
				scope: "keyword",
				match: kws_to_regex(COMBOS),
				relevance: 0
			};
			function reduceRelevancy(list, { exceptions, when } = {}) {
				const qualifyFn = when;
				exceptions = exceptions || [];
				return list.map((item) => {
					if (item.match(/\|\d+$/) || exceptions.includes(item)) return item;
					else if (qualifyFn(item)) return `${item}|0`;
					else return item;
				});
			}
			return {
				name: "SQL",
				case_insensitive: true,
				illegal: /[{}]|<\//,
				keywords: {
					$pattern: /\b[\w\.]+/,
					keyword: reduceRelevancy(KEYWORDS, { when: (x) => x.length < 3 }),
					literal: LITERALS,
					type: TYPES,
					built_in: POSSIBLE_WITHOUT_PARENS
				},
				contains: [
					{
						scope: "type",
						match: kws_to_regex(MULTI_WORD_TYPES)
					},
					MULTI_WORD_KEYWORDS,
					FUNCTION_CALL,
					VARIABLE,
					STRING,
					QUOTED_IDENTIFIER,
					hljs.C_NUMBER_MODE,
					hljs.C_BLOCK_COMMENT_MODE,
					COMMENT_MODE,
					OPERATOR
				]
			};
		}
		module.exports = sql;
	}));
	var require_swift = __commonJSMin(((exports, module) => {
		function source(re) {
			if (!re) return null;
			if (typeof re === "string") return re;
			return re.source;
		}
		function lookahead(re) {
			return concat("(?=", re, ")");
		}
		function concat(...args) {
			return args.map((x) => source(x)).join("");
		}
		function stripOptionsFromArgs(args) {
			const opts = args[args.length - 1];
			if (typeof opts === "object" && opts.constructor === Object) {
				args.splice(args.length - 1, 1);
				return opts;
			} else return {};
		}
		function either(...args) {
			return "(" + (stripOptionsFromArgs(args).capture ? "" : "?:") + args.map((x) => source(x)).join("|") + ")";
		}
		new RegExp(either(/\[(?:[^\\\]]|\\.)*\]/, /\(\?<(?![=!])[^>]+>/, /\(\?'[^']+'/, /\(\??/, /\\([1-9][0-9]*)/, /\\./));
		var keywordWrapper = (keyword) => concat(/\b/, keyword, /\w$/.test(keyword) ? /\b/ : /\B/);
		var dotKeywords = ["Protocol", "Type"].map(keywordWrapper);
		var optionalDotKeywords = ["init", "self"].map(keywordWrapper);
		var keywordTypes = ["Any", "Self"];
		var keywords = [
			"actor",
			"any",
			"associatedtype",
			"async",
			"await",
			/as\?/,
			/as!/,
			"as",
			"borrowing",
			"break",
			"case",
			"catch",
			"class",
			"consume",
			"consuming",
			"continue",
			"convenience",
			"copy",
			"default",
			"defer",
			"deinit",
			"didSet",
			"distributed",
			"do",
			"dynamic",
			"each",
			"else",
			"enum",
			"extension",
			"fallthrough",
			/fileprivate\(set\)/,
			"fileprivate",
			"final",
			"for",
			"func",
			"get",
			"guard",
			"if",
			"import",
			"indirect",
			"infix",
			/init\?/,
			/init!/,
			"inout",
			/internal\(set\)/,
			"internal",
			"in",
			"is",
			"isolated",
			"nonisolated",
			"lazy",
			"let",
			"macro",
			"mutating",
			"nonmutating",
			/open\(set\)/,
			"open",
			"operator",
			"optional",
			"override",
			"package",
			"postfix",
			"precedencegroup",
			"prefix",
			/private\(set\)/,
			"private",
			"protocol",
			/public\(set\)/,
			"public",
			"repeat",
			"required",
			"rethrows",
			"return",
			"set",
			"some",
			"static",
			"struct",
			"subscript",
			"super",
			"switch",
			"throws",
			"throw",
			/try\?/,
			/try!/,
			"try",
			"typealias",
			/unowned\(safe\)/,
			/unowned\(unsafe\)/,
			"unowned",
			"var",
			"weak",
			"where",
			"while",
			"willSet"
		];
		var literals = [
			"false",
			"nil",
			"true"
		];
		var precedencegroupKeywords = [
			"assignment",
			"associativity",
			"higherThan",
			"left",
			"lowerThan",
			"none",
			"right"
		];
		var numberSignKeywords = [
			"#colorLiteral",
			"#column",
			"#dsohandle",
			"#else",
			"#elseif",
			"#endif",
			"#error",
			"#file",
			"#fileID",
			"#fileLiteral",
			"#filePath",
			"#function",
			"#if",
			"#imageLiteral",
			"#keyPath",
			"#line",
			"#selector",
			"#sourceLocation",
			"#warning"
		];
		var builtIns = [
			"abs",
			"all",
			"any",
			"assert",
			"assertionFailure",
			"debugPrint",
			"dump",
			"fatalError",
			"getVaList",
			"isKnownUniquelyReferenced",
			"max",
			"min",
			"numericCast",
			"pointwiseMax",
			"pointwiseMin",
			"precondition",
			"preconditionFailure",
			"print",
			"readLine",
			"repeatElement",
			"sequence",
			"stride",
			"swap",
			"swift_unboxFromSwiftValueWithType",
			"transcode",
			"type",
			"unsafeBitCast",
			"unsafeDowncast",
			"withExtendedLifetime",
			"withUnsafeMutablePointer",
			"withUnsafePointer",
			"withVaList",
			"withoutActuallyEscaping",
			"zip"
		];
		var operatorHead = either(/[/=\-+!*%<>&|^~?]/, /[\u00A1-\u00A7]/, /[\u00A9\u00AB]/, /[\u00AC\u00AE]/, /[\u00B0\u00B1]/, /[\u00B6\u00BB\u00BF\u00D7\u00F7]/, /[\u2016-\u2017]/, /[\u2020-\u2027]/, /[\u2030-\u203E]/, /[\u2041-\u2053]/, /[\u2055-\u205E]/, /[\u2190-\u23FF]/, /[\u2500-\u2775]/, /[\u2794-\u2BFF]/, /[\u2E00-\u2E7F]/, /[\u3001-\u3003]/, /[\u3008-\u3020]/, /[\u3030]/);
		var operatorCharacter = either(operatorHead, /[\u0300-\u036F]/, /[\u1DC0-\u1DFF]/, /[\u20D0-\u20FF]/, /[\uFE00-\uFE0F]/, /[\uFE20-\uFE2F]/);
		var operator = concat(operatorHead, operatorCharacter, "*");
		var identifierHead = either(/[a-zA-Z_]/, /[\u00A8\u00AA\u00AD\u00AF\u00B2-\u00B5\u00B7-\u00BA]/, /[\u00BC-\u00BE\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]/, /[\u0100-\u02FF\u0370-\u167F\u1681-\u180D\u180F-\u1DBF]/, /[\u1E00-\u1FFF]/, /[\u200B-\u200D\u202A-\u202E\u203F-\u2040\u2054\u2060-\u206F]/, /[\u2070-\u20CF\u2100-\u218F\u2460-\u24FF\u2776-\u2793]/, /[\u2C00-\u2DFF\u2E80-\u2FFF]/, /[\u3004-\u3007\u3021-\u302F\u3031-\u303F\u3040-\uD7FF]/, /[\uF900-\uFD3D\uFD40-\uFDCF\uFDF0-\uFE1F\uFE30-\uFE44]/, /[\uFE47-\uFEFE\uFF00-\uFFFD]/);
		var identifierCharacter = either(identifierHead, /\d/, /[\u0300-\u036F\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]/);
		var identifier = concat(identifierHead, identifierCharacter, "*");
		var typeIdentifier = concat(/[A-Z]/, identifierCharacter, "*");
		var keywordAttributes = [
			"attached",
			"autoclosure",
			concat(/convention\(/, either("swift", "block", "c"), /\)/),
			"discardableResult",
			"dynamicCallable",
			"dynamicMemberLookup",
			"escaping",
			"freestanding",
			"frozen",
			"GKInspectable",
			"IBAction",
			"IBDesignable",
			"IBInspectable",
			"IBOutlet",
			"IBSegueAction",
			"inlinable",
			"main",
			"nonobjc",
			"NSApplicationMain",
			"NSCopying",
			"NSManaged",
			concat(/objc\(/, identifier, /\)/),
			"objc",
			"objcMembers",
			"propertyWrapper",
			"requires_stored_property_inits",
			"resultBuilder",
			"Sendable",
			"testable",
			"UIApplicationMain",
			"unchecked",
			"unknown",
			"usableFromInline",
			"warn_unqualified_access"
		];
		var availabilityKeywords = [
			"iOS",
			"iOSApplicationExtension",
			"macOS",
			"macOSApplicationExtension",
			"macCatalyst",
			"macCatalystApplicationExtension",
			"watchOS",
			"watchOSApplicationExtension",
			"tvOS",
			"tvOSApplicationExtension",
			"swift"
		];
		function swift(hljs) {
			const WHITESPACE = {
				match: /\s+/,
				relevance: 0
			};
			const BLOCK_COMMENT = hljs.COMMENT("/\\*", "\\*/", { contains: ["self"] });
			const COMMENTS = [hljs.C_LINE_COMMENT_MODE, BLOCK_COMMENT];
			const DOT_KEYWORD = {
				match: [/\./, either(...dotKeywords, ...optionalDotKeywords)],
				className: { 2: "keyword" }
			};
			const KEYWORD_GUARD = {
				match: concat(/\./, either(...keywords)),
				relevance: 0
			};
			const PLAIN_KEYWORDS = keywords.filter((kw) => typeof kw === "string").concat(["_|0"]);
			const KEYWORD = { variants: [{
				className: "keyword",
				match: either(...keywords.filter((kw) => typeof kw !== "string").concat(keywordTypes).map(keywordWrapper), ...optionalDotKeywords)
			}] };
			const KEYWORDS = {
				$pattern: either(/\b\w+/, /#\w+/),
				keyword: PLAIN_KEYWORDS.concat(numberSignKeywords),
				literal: literals
			};
			const KEYWORD_MODES = [
				DOT_KEYWORD,
				KEYWORD_GUARD,
				KEYWORD
			];
			const BUILT_INS = [{
				match: concat(/\./, either(...builtIns)),
				relevance: 0
			}, {
				className: "built_in",
				match: concat(/\b/, either(...builtIns), /(?=\()/)
			}];
			const OPERATOR_GUARD = {
				match: /->/,
				relevance: 0
			};
			const OPERATORS = [OPERATOR_GUARD, {
				className: "operator",
				relevance: 0,
				variants: [{ match: operator }, { match: `\\.(\\.|${operatorCharacter})+` }]
			}];
			const decimalDigits = "([0-9]_*)+";
			const hexDigits = "([0-9a-fA-F]_*)+";
			const NUMBER = {
				className: "number",
				relevance: 0,
				variants: [
					{ match: `\\b(${decimalDigits})(\\.(${decimalDigits}))?([eE][+-]?(${decimalDigits}))?\\b` },
					{ match: `\\b0x(${hexDigits})(\\.(${hexDigits}))?([pP][+-]?(${decimalDigits}))?\\b` },
					{ match: /\b0o([0-7]_*)+\b/ },
					{ match: /\b0b([01]_*)+\b/ }
				]
			};
			const ESCAPED_CHARACTER = (rawDelimiter = "") => ({
				className: "subst",
				variants: [{ match: concat(/\\/, rawDelimiter, /[0\\tnr"']/) }, { match: concat(/\\/, rawDelimiter, /u\{[0-9a-fA-F]{1,8}\}/) }]
			});
			const ESCAPED_NEWLINE = (rawDelimiter = "") => ({
				className: "subst",
				match: concat(/\\/, rawDelimiter, /[\t ]*(?:[\r\n]|\r\n)/)
			});
			const INTERPOLATION = (rawDelimiter = "") => ({
				className: "subst",
				label: "interpol",
				begin: concat(/\\/, rawDelimiter, /\(/),
				end: /\)/
			});
			const MULTILINE_STRING = (rawDelimiter = "") => ({
				begin: concat(rawDelimiter, /"""/),
				end: concat(/"""/, rawDelimiter),
				contains: [
					ESCAPED_CHARACTER(rawDelimiter),
					ESCAPED_NEWLINE(rawDelimiter),
					INTERPOLATION(rawDelimiter)
				]
			});
			const SINGLE_LINE_STRING = (rawDelimiter = "") => ({
				begin: concat(rawDelimiter, /"/),
				end: concat(/"/, rawDelimiter),
				contains: [ESCAPED_CHARACTER(rawDelimiter), INTERPOLATION(rawDelimiter)]
			});
			const STRING = {
				className: "string",
				variants: [
					MULTILINE_STRING(),
					MULTILINE_STRING("#"),
					MULTILINE_STRING("##"),
					MULTILINE_STRING("###"),
					SINGLE_LINE_STRING(),
					SINGLE_LINE_STRING("#"),
					SINGLE_LINE_STRING("##"),
					SINGLE_LINE_STRING("###")
				]
			};
			const REGEXP_CONTENTS = [hljs.BACKSLASH_ESCAPE, {
				begin: /\[/,
				end: /\]/,
				relevance: 0,
				contains: [hljs.BACKSLASH_ESCAPE]
			}];
			const BARE_REGEXP_LITERAL = {
				begin: /\/[^\s](?=[^/\n]*\/)/,
				end: /\//,
				contains: REGEXP_CONTENTS
			};
			const EXTENDED_REGEXP_LITERAL = (rawDelimiter) => {
				const begin = concat(rawDelimiter, /\//);
				const end = concat(/\//, rawDelimiter);
				return {
					begin,
					end,
					contains: [...REGEXP_CONTENTS, {
						scope: "comment",
						begin: `#(?!.*${end})`,
						end: /$/
					}]
				};
			};
			const REGEXP = {
				scope: "regexp",
				variants: [
					EXTENDED_REGEXP_LITERAL("###"),
					EXTENDED_REGEXP_LITERAL("##"),
					EXTENDED_REGEXP_LITERAL("#"),
					BARE_REGEXP_LITERAL
				]
			};
			const QUOTED_IDENTIFIER = { match: concat(/`/, identifier, /`/) };
			const IDENTIFIERS = [
				QUOTED_IDENTIFIER,
				{
					className: "variable",
					match: /\$\d+/
				},
				{
					className: "variable",
					match: `\\$${identifierCharacter}+`
				}
			];
			const ATTRIBUTES = [
				{
					match: /(@|#(un)?)available/,
					scope: "keyword",
					starts: { contains: [{
						begin: /\(/,
						end: /\)/,
						keywords: availabilityKeywords,
						contains: [
							...OPERATORS,
							NUMBER,
							STRING
						]
					}] }
				},
				{
					scope: "keyword",
					match: concat(/@/, either(...keywordAttributes), lookahead(either(/\(/, /\s+/)))
				},
				{
					scope: "meta",
					match: concat(/@/, identifier)
				}
			];
			const TYPE = {
				match: lookahead(/\b[A-Z]/),
				relevance: 0,
				contains: [
					{
						className: "type",
						match: concat(/(AV|CA|CF|CG|CI|CL|CM|CN|CT|MK|MP|MTK|MTL|NS|SCN|SK|UI|WK|XC)/, identifierCharacter, "+")
					},
					{
						className: "type",
						match: typeIdentifier,
						relevance: 0
					},
					{
						match: /[?!]+/,
						relevance: 0
					},
					{
						match: /\.\.\./,
						relevance: 0
					},
					{
						match: concat(/\s+&\s+/, lookahead(typeIdentifier)),
						relevance: 0
					}
				]
			};
			const GENERIC_ARGUMENTS = {
				begin: /</,
				end: />/,
				keywords: KEYWORDS,
				contains: [
					...COMMENTS,
					...KEYWORD_MODES,
					...ATTRIBUTES,
					OPERATOR_GUARD,
					TYPE
				]
			};
			TYPE.contains.push(GENERIC_ARGUMENTS);
			const TUPLE = {
				begin: /\(/,
				end: /\)/,
				relevance: 0,
				keywords: KEYWORDS,
				contains: [
					"self",
					{
						match: concat(identifier, /\s*:/),
						keywords: "_|0",
						relevance: 0
					},
					...COMMENTS,
					REGEXP,
					...KEYWORD_MODES,
					...BUILT_INS,
					...OPERATORS,
					NUMBER,
					STRING,
					...IDENTIFIERS,
					...ATTRIBUTES,
					TYPE
				]
			};
			const GENERIC_PARAMETERS = {
				begin: /</,
				end: />/,
				keywords: "repeat each",
				contains: [...COMMENTS, TYPE]
			};
			const FUNCTION_PARAMETERS = {
				begin: /\(/,
				end: /\)/,
				keywords: KEYWORDS,
				contains: [
					{
						begin: either(lookahead(concat(identifier, /\s*:/)), lookahead(concat(identifier, /\s+/, identifier, /\s*:/))),
						end: /:/,
						relevance: 0,
						contains: [{
							className: "keyword",
							match: /\b_\b/
						}, {
							className: "params",
							match: identifier
						}]
					},
					...COMMENTS,
					...KEYWORD_MODES,
					...OPERATORS,
					NUMBER,
					STRING,
					...ATTRIBUTES,
					TYPE,
					TUPLE
				],
				endsParent: true,
				illegal: /["']/
			};
			const FUNCTION_OR_MACRO = {
				match: [
					/(func|macro)/,
					/\s+/,
					either(QUOTED_IDENTIFIER.match, identifier, operator)
				],
				className: {
					1: "keyword",
					3: "title.function"
				},
				contains: [
					GENERIC_PARAMETERS,
					FUNCTION_PARAMETERS,
					WHITESPACE
				],
				illegal: [/\[/, /%/]
			};
			const INIT_SUBSCRIPT = {
				match: [/\b(?:subscript|init[?!]?)/, /\s*(?=[<(])/],
				className: { 1: "keyword" },
				contains: [
					GENERIC_PARAMETERS,
					FUNCTION_PARAMETERS,
					WHITESPACE
				],
				illegal: /\[|%/
			};
			const OPERATOR_DECLARATION = {
				match: [
					/operator/,
					/\s+/,
					operator
				],
				className: {
					1: "keyword",
					3: "title"
				}
			};
			const PRECEDENCEGROUP = {
				begin: [
					/precedencegroup/,
					/\s+/,
					typeIdentifier
				],
				className: {
					1: "keyword",
					3: "title"
				},
				contains: [TYPE],
				keywords: [...precedencegroupKeywords, ...literals],
				end: /}/
			};
			const CLASS_FUNC_DECLARATION = {
				match: [
					/class\b/,
					/\s+/,
					/func\b/,
					/\s+/,
					/\b[A-Za-z_][A-Za-z0-9_]*\b/
				],
				scope: {
					1: "keyword",
					3: "keyword",
					5: "title.function"
				}
			};
			const CLASS_VAR_DECLARATION = {
				match: [
					/class\b/,
					/\s+/,
					/var\b/
				],
				scope: {
					1: "keyword",
					3: "keyword"
				}
			};
			const TYPE_DECLARATION = {
				begin: [
					/(struct|protocol|class|extension|enum|actor)/,
					/\s+/,
					identifier,
					/\s*/
				],
				beginScope: {
					1: "keyword",
					3: "title.class"
				},
				keywords: KEYWORDS,
				contains: [
					GENERIC_PARAMETERS,
					...KEYWORD_MODES,
					{
						begin: /:/,
						end: /\{/,
						keywords: KEYWORDS,
						contains: [{
							scope: "title.class.inherited",
							match: typeIdentifier
						}, ...KEYWORD_MODES],
						relevance: 0
					}
				]
			};
			for (const variant of STRING.variants) {
				const interpolation = variant.contains.find((mode) => mode.label === "interpol");
				interpolation.keywords = KEYWORDS;
				const submodes = [
					...KEYWORD_MODES,
					...BUILT_INS,
					...OPERATORS,
					NUMBER,
					STRING,
					...IDENTIFIERS
				];
				interpolation.contains = [...submodes, {
					begin: /\(/,
					end: /\)/,
					contains: ["self", ...submodes]
				}];
			}
			return {
				name: "Swift",
				keywords: KEYWORDS,
				contains: [
					...COMMENTS,
					FUNCTION_OR_MACRO,
					INIT_SUBSCRIPT,
					CLASS_FUNC_DECLARATION,
					CLASS_VAR_DECLARATION,
					TYPE_DECLARATION,
					OPERATOR_DECLARATION,
					PRECEDENCEGROUP,
					{
						beginKeywords: "import",
						end: /$/,
						contains: [...COMMENTS],
						relevance: 0
					},
					REGEXP,
					...KEYWORD_MODES,
					...BUILT_INS,
					...OPERATORS,
					NUMBER,
					STRING,
					...IDENTIFIERS,
					...ATTRIBUTES,
					TYPE,
					TUPLE
				]
			};
		}
		module.exports = swift;
	}));
	var require_yaml = __commonJSMin(((exports, module) => {
		function yaml(hljs) {
			const LITERALS = "true false yes no null";
			const URI_CHARACTERS = "[\\w#;/?:@&=+$,.~*'()[\\]]+";
			const KEY = {
				className: "attr",
				variants: [
					{ begin: /[\w*@][\w*@ :()\./-]*:(?=[ \t]|$)/ },
					{ begin: /"[\w*@][\w*@ :()\./-]*":(?=[ \t]|$)/ },
					{ begin: /'[\w*@][\w*@ :()\./-]*':(?=[ \t]|$)/ }
				]
			};
			const TEMPLATE_VARIABLES = {
				className: "template-variable",
				variants: [{
					begin: /\{\{/,
					end: /\}\}/
				}, {
					begin: /%\{/,
					end: /\}/
				}]
			};
			const SINGLE_QUOTE_STRING = {
				className: "string",
				relevance: 0,
				begin: /'/,
				end: /'/,
				contains: [{
					match: /''/,
					scope: "char.escape",
					relevance: 0
				}]
			};
			const STRING = {
				className: "string",
				relevance: 0,
				variants: [{
					begin: /"/,
					end: /"/
				}, { begin: /\S+/ }],
				contains: [hljs.BACKSLASH_ESCAPE, TEMPLATE_VARIABLES]
			};
			const CONTAINER_STRING = hljs.inherit(STRING, { variants: [
				{
					begin: /'/,
					end: /'/,
					contains: [{
						begin: /''/,
						relevance: 0
					}]
				},
				{
					begin: /"/,
					end: /"/
				},
				{ begin: /[^\s,{}[\]]+/ }
			] });
			const TIMESTAMP = {
				className: "number",
				begin: "\\b[0-9]{4}(-[0-9][0-9]){0,2}([Tt \\t][0-9][0-9]?(:[0-9][0-9]){2})?(\\.[0-9]*)?([ \\t])*(Z|[-+][0-9][0-9]?(:[0-9][0-9])?)?\\b"
			};
			const VALUE_CONTAINER = {
				end: ",",
				endsWithParent: true,
				excludeEnd: true,
				keywords: LITERALS,
				relevance: 0
			};
			const OBJECT = {
				begin: /\{/,
				end: /\}/,
				contains: [VALUE_CONTAINER],
				illegal: "\\n",
				relevance: 0
			};
			const ARRAY = {
				begin: "\\[",
				end: "\\]",
				contains: [VALUE_CONTAINER],
				illegal: "\\n",
				relevance: 0
			};
			const MODES = [
				KEY,
				{
					className: "meta",
					begin: "^---\\s*$",
					relevance: 10
				},
				{
					className: "string",
					begin: "[\\|>]([1-9]?[+-])?[ ]*\\n( +)[^ ][^\\n]*\\n(\\2[^\\n]+\\n?)*"
				},
				{
					begin: "<%[%=-]?",
					end: "[%-]?%>",
					subLanguage: "ruby",
					excludeBegin: true,
					excludeEnd: true,
					relevance: 0
				},
				{
					className: "type",
					begin: "!\\w+!" + URI_CHARACTERS
				},
				{
					className: "type",
					begin: "!<" + URI_CHARACTERS + ">"
				},
				{
					className: "type",
					begin: "!" + URI_CHARACTERS
				},
				{
					className: "type",
					begin: "!!" + URI_CHARACTERS
				},
				{
					className: "meta",
					begin: "&" + hljs.UNDERSCORE_IDENT_RE + "$"
				},
				{
					className: "meta",
					begin: "\\*" + hljs.UNDERSCORE_IDENT_RE + "$"
				},
				{
					className: "bullet",
					begin: "-(?=[ ]|$)",
					relevance: 0
				},
				hljs.HASH_COMMENT_MODE,
				{
					beginKeywords: LITERALS,
					keywords: { literal: LITERALS }
				},
				TIMESTAMP,
				{
					className: "number",
					begin: hljs.C_NUMBER_RE + "\\b",
					relevance: 0
				},
				OBJECT,
				ARRAY,
				SINGLE_QUOTE_STRING,
				STRING
			];
			const VALUE_MODES = [...MODES];
			VALUE_MODES.pop();
			VALUE_MODES.push(CONTAINER_STRING);
			VALUE_CONTAINER.contains = VALUE_MODES;
			return {
				name: "YAML",
				case_insensitive: true,
				aliases: ["yml"],
				contains: MODES
			};
		}
		module.exports = yaml;
	}));
	var require_typescript = __commonJSMin(((exports, module) => {
		var IDENT_RE = "[A-Za-z$_][0-9A-Za-z$_]*";
		var KEYWORDS = [
			"as",
			"in",
			"of",
			"if",
			"for",
			"while",
			"finally",
			"var",
			"new",
			"function",
			"do",
			"return",
			"void",
			"else",
			"break",
			"catch",
			"instanceof",
			"with",
			"throw",
			"case",
			"default",
			"try",
			"switch",
			"continue",
			"typeof",
			"delete",
			"let",
			"yield",
			"const",
			"class",
			"debugger",
			"async",
			"await",
			"static",
			"import",
			"from",
			"export",
			"extends",
			"using"
		];
		var LITERALS = [
			"true",
			"false",
			"null",
			"undefined",
			"NaN",
			"Infinity"
		];
		var TYPES = [
			"Object",
			"Function",
			"Boolean",
			"Symbol",
			"Math",
			"Date",
			"Number",
			"BigInt",
			"String",
			"RegExp",
			"Array",
			"Float32Array",
			"Float64Array",
			"Int8Array",
			"Uint8Array",
			"Uint8ClampedArray",
			"Int16Array",
			"Int32Array",
			"Uint16Array",
			"Uint32Array",
			"BigInt64Array",
			"BigUint64Array",
			"Set",
			"Map",
			"WeakSet",
			"WeakMap",
			"ArrayBuffer",
			"SharedArrayBuffer",
			"Atomics",
			"DataView",
			"JSON",
			"Promise",
			"Generator",
			"GeneratorFunction",
			"AsyncFunction",
			"Reflect",
			"Proxy",
			"Intl",
			"WebAssembly"
		];
		var ERROR_TYPES = [
			"Error",
			"EvalError",
			"InternalError",
			"RangeError",
			"ReferenceError",
			"SyntaxError",
			"TypeError",
			"URIError"
		];
		var BUILT_IN_GLOBALS = [
			"setInterval",
			"setTimeout",
			"clearInterval",
			"clearTimeout",
			"require",
			"exports",
			"eval",
			"isFinite",
			"isNaN",
			"parseFloat",
			"parseInt",
			"decodeURI",
			"decodeURIComponent",
			"encodeURI",
			"encodeURIComponent",
			"escape",
			"unescape"
		];
		var BUILT_IN_VARIABLES = [
			"arguments",
			"this",
			"super",
			"console",
			"window",
			"document",
			"localStorage",
			"sessionStorage",
			"module",
			"self",
			"global"
		];
		var BUILT_INS = [].concat(BUILT_IN_GLOBALS, TYPES, ERROR_TYPES);
		function javascript(hljs) {
			const regex = hljs.regex;
			const hasClosingTag = (match, { after }) => {
				const tag = "</" + match[0].slice(1);
				return match.input.indexOf(tag, after) !== -1;
			};
			const IDENT_RE$1 = IDENT_RE;
			const FRAGMENT = {
				begin: "<>",
				end: "</>"
			};
			const XML_SELF_CLOSING = /<[A-Za-z0-9\\._:-]+\s*\/>/;
			const XML_TAG = {
				begin: /<[A-Za-z0-9\\._:-]+/,
				end: /\/[A-Za-z0-9\\._:-]+>|\/>/,
				isTrulyOpeningTag: (match, response) => {
					const afterMatchIndex = match[0].length + match.index;
					const nextChar = match.input[afterMatchIndex];
					if (nextChar === "<" || nextChar === ",") {
						response.ignoreMatch();
						return;
					}
					if (nextChar === ">") {
						if (!hasClosingTag(match, { after: afterMatchIndex })) response.ignoreMatch();
					}
					let m;
					const afterMatch = match.input.substring(afterMatchIndex);
					if (m = afterMatch.match(/^\s*=/)) {
						response.ignoreMatch();
						return;
					}
					if (m = afterMatch.match(/^\s+extends\s+/)) {
						if (m.index === 0) {
							response.ignoreMatch();
							return;
						}
					}
				}
			};
			const KEYWORDS$1 = {
				$pattern: IDENT_RE,
				keyword: KEYWORDS,
				literal: LITERALS,
				built_in: BUILT_INS,
				"variable.language": BUILT_IN_VARIABLES
			};
			const decimalDigits = "[0-9](_?[0-9])*";
			const frac = `\\.(${decimalDigits})`;
			const decimalInteger = `0|[1-9](_?[0-9])*|0[0-7]*[89][0-9]*`;
			const NUMBER = {
				className: "number",
				variants: [
					{ begin: `(\\b(${decimalInteger})((${frac})|\\.)?|(${frac}))[eE][+-]?(${decimalDigits})\\b` },
					{ begin: `\\b(${decimalInteger})\\b((${frac})\\b|\\.)?|(${frac})\\b` },
					{ begin: `\\b(0|[1-9](_?[0-9])*)n\\b` },
					{ begin: "\\b0[xX][0-9a-fA-F](_?[0-9a-fA-F])*n?\\b" },
					{ begin: "\\b0[bB][0-1](_?[0-1])*n?\\b" },
					{ begin: "\\b0[oO][0-7](_?[0-7])*n?\\b" },
					{ begin: "\\b0[0-7]+n?\\b" }
				],
				relevance: 0
			};
			const SUBST = {
				className: "subst",
				begin: "\\$\\{",
				end: "\\}",
				keywords: KEYWORDS$1,
				contains: []
			};
			const HTML_TEMPLATE = {
				begin: ".?html`",
				end: "",
				starts: {
					end: "`",
					returnEnd: false,
					contains: [hljs.BACKSLASH_ESCAPE, SUBST],
					subLanguage: "xml"
				}
			};
			const CSS_TEMPLATE = {
				begin: ".?css`",
				end: "",
				starts: {
					end: "`",
					returnEnd: false,
					contains: [hljs.BACKSLASH_ESCAPE, SUBST],
					subLanguage: "css"
				}
			};
			const GRAPHQL_TEMPLATE = {
				begin: ".?gql`",
				end: "",
				starts: {
					end: "`",
					returnEnd: false,
					contains: [hljs.BACKSLASH_ESCAPE, SUBST],
					subLanguage: "graphql"
				}
			};
			const TEMPLATE_STRING = {
				className: "string",
				begin: "`",
				end: "`",
				contains: [hljs.BACKSLASH_ESCAPE, SUBST]
			};
			const COMMENT = {
				className: "comment",
				variants: [
					hljs.COMMENT(/\/\*\*(?!\/)/, "\\*/", {
						relevance: 0,
						contains: [{
							begin: "(?=@[A-Za-z]+)",
							relevance: 0,
							contains: [
								{
									className: "doctag",
									begin: "@[A-Za-z]+"
								},
								{
									className: "type",
									begin: "\\{",
									end: "\\}",
									excludeEnd: true,
									excludeBegin: true,
									relevance: 0
								},
								{
									className: "variable",
									begin: IDENT_RE$1 + "(?=\\s*(-)|$)",
									endsParent: true,
									relevance: 0
								},
								{
									begin: /(?=[^\n])\s/,
									relevance: 0
								}
							]
						}]
					}),
					hljs.C_BLOCK_COMMENT_MODE,
					hljs.C_LINE_COMMENT_MODE
				]
			};
			const SUBST_INTERNALS = [
				hljs.APOS_STRING_MODE,
				hljs.QUOTE_STRING_MODE,
				HTML_TEMPLATE,
				CSS_TEMPLATE,
				GRAPHQL_TEMPLATE,
				TEMPLATE_STRING,
				{ match: /\$\d+/ },
				NUMBER
			];
			SUBST.contains = SUBST_INTERNALS.concat({
				begin: /\{/,
				end: /\}/,
				keywords: KEYWORDS$1,
				contains: ["self"].concat(SUBST_INTERNALS)
			});
			const SUBST_AND_COMMENTS = [].concat(COMMENT, SUBST.contains);
			const PARAMS_CONTAINS = SUBST_AND_COMMENTS.concat([{
				begin: /(\s*)\(/,
				end: /\)/,
				keywords: KEYWORDS$1,
				contains: ["self"].concat(SUBST_AND_COMMENTS)
			}]);
			const PARAMS = {
				className: "params",
				begin: /(\s*)\(/,
				end: /\)/,
				excludeBegin: true,
				excludeEnd: true,
				keywords: KEYWORDS$1,
				contains: PARAMS_CONTAINS
			};
			const CLASS_OR_EXTENDS = { variants: [{
				match: [
					/class/,
					/\s+/,
					IDENT_RE$1,
					/\s+/,
					/extends/,
					/\s+/,
					regex.concat(IDENT_RE$1, "(", regex.concat(/\./, IDENT_RE$1), ")*")
				],
				scope: {
					1: "keyword",
					3: "title.class",
					5: "keyword",
					7: "title.class.inherited"
				}
			}, {
				match: [
					/class/,
					/\s+/,
					IDENT_RE$1
				],
				scope: {
					1: "keyword",
					3: "title.class"
				}
			}] };
			const CLASS_REFERENCE = {
				relevance: 0,
				match: regex.either(/\bJSON/, /\b[A-Z][a-z]+([A-Z][a-z]*|\d)*/, /\b[A-Z]{2,}([A-Z][a-z]+|\d)+([A-Z][a-z]*)*/, /\b[A-Z]{2,}[a-z]+([A-Z][a-z]+|\d)*([A-Z][a-z]*)*/),
				className: "title.class",
				keywords: { _: [...TYPES, ...ERROR_TYPES] }
			};
			const USE_STRICT = {
				label: "use_strict",
				className: "meta",
				relevance: 10,
				begin: /^\s*['"]use (strict|asm)['"]/
			};
			const FUNCTION_DEFINITION = {
				variants: [{ match: [
					/function/,
					/\s+/,
					IDENT_RE$1,
					/(?=\s*\()/
				] }, { match: [/function/, /\s*(?=\()/] }],
				className: {
					1: "keyword",
					3: "title.function"
				},
				label: "func.def",
				contains: [PARAMS],
				illegal: /%/
			};
			const UPPER_CASE_CONSTANT = {
				relevance: 0,
				match: /\b[A-Z][A-Z_0-9]+\b/,
				className: "variable.constant"
			};
			function noneOf(list) {
				return regex.concat("(?!", list.join("|"), ")");
			}
			const FUNCTION_CALL = {
				match: regex.concat(/\b/, noneOf([
					...BUILT_IN_GLOBALS,
					"super",
					"import",
					"await"
				].map((x) => `${x}\\s*\\(`)), IDENT_RE$1, regex.lookahead(/\s*\(/)),
				className: "title.function",
				relevance: 0
			};
			const PROPERTY_ACCESS = {
				begin: regex.concat(/\./, regex.lookahead(regex.concat(IDENT_RE$1, /(?![0-9A-Za-z$_(])/))),
				end: IDENT_RE$1,
				excludeBegin: true,
				keywords: "prototype",
				className: "property",
				relevance: 0
			};
			const GETTER_OR_SETTER = {
				match: [
					/get|set/,
					/\s+/,
					IDENT_RE$1,
					/(?=\()/
				],
				className: {
					1: "keyword",
					3: "title.function"
				},
				contains: [{ begin: /\(\)/ }, PARAMS]
			};
			const FUNC_LEAD_IN_RE = "(\\([^()]*(\\([^()]*(\\([^()]*\\)[^()]*)*\\)[^()]*)*\\)|" + hljs.UNDERSCORE_IDENT_RE + ")\\s*=>";
			const FUNCTION_VARIABLE = {
				match: [
					/const|var|let/,
					/\s+/,
					IDENT_RE$1,
					/\s*/,
					/=\s*/,
					/(async\s*)?/,
					regex.lookahead(FUNC_LEAD_IN_RE)
				],
				keywords: "async",
				className: {
					1: "keyword",
					3: "title.function"
				},
				contains: [PARAMS]
			};
			return {
				name: "JavaScript",
				aliases: [
					"js",
					"jsx",
					"mjs",
					"cjs"
				],
				keywords: KEYWORDS$1,
				exports: {
					PARAMS_CONTAINS,
					CLASS_REFERENCE
				},
				illegal: /#(?![$_A-Za-z])/,
				contains: [
					hljs.SHEBANG({
						label: "shebang",
						binary: "node",
						relevance: 5
					}),
					USE_STRICT,
					hljs.APOS_STRING_MODE,
					hljs.QUOTE_STRING_MODE,
					HTML_TEMPLATE,
					CSS_TEMPLATE,
					GRAPHQL_TEMPLATE,
					TEMPLATE_STRING,
					COMMENT,
					{ match: /\$\d+/ },
					NUMBER,
					CLASS_REFERENCE,
					{
						scope: "attr",
						match: IDENT_RE$1 + regex.lookahead(":"),
						relevance: 0
					},
					FUNCTION_VARIABLE,
					{
						begin: "(" + hljs.RE_STARTERS_RE + "|\\b(case|return|throw)\\b)\\s*",
						keywords: "return throw case",
						relevance: 0,
						contains: [
							COMMENT,
							hljs.REGEXP_MODE,
							{
								className: "function",
								begin: FUNC_LEAD_IN_RE,
								returnBegin: true,
								end: "\\s*=>",
								contains: [{
									className: "params",
									variants: [
										{
											begin: hljs.UNDERSCORE_IDENT_RE,
											relevance: 0
										},
										{
											className: null,
											begin: /\(\s*\)/,
											skip: true
										},
										{
											begin: /(\s*)\(/,
											end: /\)/,
											excludeBegin: true,
											excludeEnd: true,
											keywords: KEYWORDS$1,
											contains: PARAMS_CONTAINS
										}
									]
								}]
							},
							{
								begin: /,/,
								relevance: 0
							},
							{
								match: /\s+/,
								relevance: 0
							},
							{
								variants: [
									{
										begin: FRAGMENT.begin,
										end: FRAGMENT.end
									},
									{ match: XML_SELF_CLOSING },
									{
										begin: XML_TAG.begin,
										"on:begin": XML_TAG.isTrulyOpeningTag,
										end: XML_TAG.end
									}
								],
								subLanguage: "xml",
								contains: [{
									begin: XML_TAG.begin,
									end: XML_TAG.end,
									skip: true,
									contains: ["self"]
								}]
							}
						]
					},
					FUNCTION_DEFINITION,
					{ beginKeywords: "while if switch catch for" },
					{
						begin: "\\b(?!function)" + hljs.UNDERSCORE_IDENT_RE + "\\([^()]*(\\([^()]*(\\([^()]*\\)[^()]*)*\\)[^()]*)*\\)\\s*\\{",
						returnBegin: true,
						label: "func.def",
						contains: [PARAMS, hljs.inherit(hljs.TITLE_MODE, {
							begin: IDENT_RE$1,
							className: "title.function"
						})]
					},
					{
						match: /\.\.\./,
						relevance: 0
					},
					PROPERTY_ACCESS,
					{
						match: "\\$" + IDENT_RE$1,
						relevance: 0
					},
					{
						match: [/\bconstructor(?=\s*\()/],
						className: { 1: "title.function" },
						contains: [PARAMS]
					},
					FUNCTION_CALL,
					UPPER_CASE_CONSTANT,
					CLASS_OR_EXTENDS,
					GETTER_OR_SETTER,
					{ match: /\$[(.]/ }
				]
			};
		}
		function typescript(hljs) {
			const regex = hljs.regex;
			const tsLanguage = javascript(hljs);
			const IDENT_RE$1 = IDENT_RE;
			const TYPES = [
				"any",
				"void",
				"number",
				"boolean",
				"string",
				"object",
				"never",
				"symbol",
				"bigint",
				"unknown"
			];
			const NAMESPACE = {
				begin: [
					/namespace/,
					/\s+/,
					hljs.IDENT_RE
				],
				beginScope: {
					1: "keyword",
					3: "title.class"
				}
			};
			const INTERFACE = {
				beginKeywords: "interface",
				end: /\{/,
				excludeEnd: true,
				keywords: {
					keyword: "interface extends",
					built_in: TYPES
				},
				contains: [tsLanguage.exports.CLASS_REFERENCE]
			};
			const USE_STRICT = {
				className: "meta",
				relevance: 10,
				begin: /^\s*['"]use strict['"]/
			};
			const KEYWORDS$1 = {
				$pattern: IDENT_RE,
				keyword: KEYWORDS.concat([
					"type",
					"interface",
					"public",
					"private",
					"protected",
					"implements",
					"declare",
					"abstract",
					"readonly",
					"enum",
					"override",
					"satisfies"
				]),
				literal: LITERALS,
				built_in: BUILT_INS.concat(TYPES),
				"variable.language": BUILT_IN_VARIABLES
			};
			const DECORATOR = {
				className: "meta",
				begin: "@" + IDENT_RE$1
			};
			const swapMode = (mode, label, replacement) => {
				const indx = mode.contains.findIndex((m) => m.label === label);
				if (indx === -1) throw new Error("can not find mode to replace");
				mode.contains.splice(indx, 1, replacement);
			};
			Object.assign(tsLanguage.keywords, KEYWORDS$1);
			tsLanguage.exports.PARAMS_CONTAINS.push(DECORATOR);
			const ATTRIBUTE_HIGHLIGHT = tsLanguage.contains.find((c) => c.scope === "attr");
			const OPTIONAL_KEY_OR_ARGUMENT = Object.assign({}, ATTRIBUTE_HIGHLIGHT, { match: regex.concat(IDENT_RE$1, regex.lookahead(/\s*\?:/)) });
			tsLanguage.exports.PARAMS_CONTAINS.push([
				tsLanguage.exports.CLASS_REFERENCE,
				ATTRIBUTE_HIGHLIGHT,
				OPTIONAL_KEY_OR_ARGUMENT
			]);
			tsLanguage.contains = tsLanguage.contains.concat([
				DECORATOR,
				NAMESPACE,
				INTERFACE,
				OPTIONAL_KEY_OR_ARGUMENT
			]);
			swapMode(tsLanguage, "shebang", hljs.SHEBANG());
			swapMode(tsLanguage, "use_strict", USE_STRICT);
			const functionDeclaration = tsLanguage.contains.find((m) => m.label === "func.def");
			functionDeclaration.relevance = 0;
			Object.assign(tsLanguage, {
				name: "TypeScript",
				aliases: [
					"ts",
					"tsx",
					"mts",
					"cts"
				]
			});
			return tsLanguage;
		}
		module.exports = typescript;
	}));
	var require_vbnet = __commonJSMin(((exports, module) => {
		function vbnet(hljs) {
			const regex = hljs.regex;
			const CHARACTER = {
				className: "string",
				begin: /"(""|[^/n])"C\b/
			};
			const STRING = {
				className: "string",
				begin: /"/,
				end: /"/,
				illegal: /\n/,
				contains: [{ begin: /""/ }]
			};
			const MM_DD_YYYY = /\d{1,2}\/\d{1,2}\/\d{4}/;
			const YYYY_MM_DD = /\d{4}-\d{1,2}-\d{1,2}/;
			const TIME_12H = /(\d|1[012])(:\d+){0,2} *(AM|PM)/;
			const TIME_24H = /\d{1,2}(:\d{1,2}){1,2}/;
			const DATE = {
				className: "literal",
				variants: [
					{ begin: regex.concat(/# */, regex.either(YYYY_MM_DD, MM_DD_YYYY), / *#/) },
					{ begin: regex.concat(/# */, TIME_24H, / *#/) },
					{ begin: regex.concat(/# */, TIME_12H, / *#/) },
					{ begin: regex.concat(/# */, regex.either(YYYY_MM_DD, MM_DD_YYYY), / +/, regex.either(TIME_12H, TIME_24H), / *#/) }
				]
			};
			const NUMBER = {
				className: "number",
				relevance: 0,
				variants: [
					{ begin: /\b\d[\d_]*((\.[\d_]+(E[+-]?[\d_]+)?)|(E[+-]?[\d_]+))[RFD@!#]?/ },
					{ begin: /\b\d[\d_]*((U?[SIL])|[%&])?/ },
					{ begin: /&H[\dA-F_]+((U?[SIL])|[%&])?/ },
					{ begin: /&O[0-7_]+((U?[SIL])|[%&])?/ },
					{ begin: /&B[01_]+((U?[SIL])|[%&])?/ }
				]
			};
			const LABEL = {
				className: "label",
				begin: /^\w+:/
			};
			const DOC_COMMENT = hljs.COMMENT(/'''/, /$/, { contains: [{
				className: "doctag",
				begin: /<\/?/,
				end: />/
			}] });
			const COMMENT = hljs.COMMENT(null, /$/, { variants: [{ begin: /'/ }, { begin: /([\t ]|^)REM(?=\s)/ }] });
			return {
				name: "Visual Basic .NET",
				aliases: ["vb"],
				case_insensitive: true,
				classNameAliases: { label: "symbol" },
				keywords: {
					keyword: "addhandler alias aggregate ansi as async assembly auto binary by byref byval call case catch class compare const continue custom declare default delegate dim distinct do each equals else elseif end enum erase error event exit explicit finally for friend from function get global goto group handles if implements imports in inherits interface into iterator join key let lib loop me mid module mustinherit mustoverride mybase myclass namespace narrowing new next notinheritable notoverridable of off on operator option optional order overloads overridable overrides paramarray partial preserve private property protected public raiseevent readonly redim removehandler resume return select set shadows shared skip static step stop structure strict sub synclock take text then throw to try unicode until using when where while widening with withevents writeonly yield",
					built_in: "addressof and andalso await directcast gettype getxmlnamespace is isfalse isnot istrue like mod nameof new not or orelse trycast typeof xor cbool cbyte cchar cdate cdbl cdec cint clng cobj csbyte cshort csng cstr cuint culng cushort",
					type: "boolean byte char date decimal double integer long object sbyte short single string uinteger ulong ushort",
					literal: "true false nothing"
				},
				illegal: "//|\\{|\\}|endif|gosub|variant|wend|^\\$ ",
				contains: [
					CHARACTER,
					STRING,
					DATE,
					NUMBER,
					LABEL,
					DOC_COMMENT,
					COMMENT,
					{
						className: "meta",
						begin: /[\t ]*#(const|disable|else|elseif|enable|end|externalsource|if|region)\b/,
						end: /$/,
						keywords: { keyword: "const disable else elseif enable end externalsource if region then" },
						contains: [COMMENT]
					}
				]
			};
		}
		module.exports = vbnet;
	}));
	var require_wasm = __commonJSMin(((exports, module) => {
		function wasm(hljs) {
			hljs.regex;
			const BLOCK_COMMENT = hljs.COMMENT(/\(;/, /;\)/);
			BLOCK_COMMENT.contains.push("self");
			return {
				name: "WebAssembly",
				keywords: {
					$pattern: /[\w.]+/,
					keyword: [
						"anyfunc",
						"block",
						"br",
						"br_if",
						"br_table",
						"call",
						"call_indirect",
						"data",
						"drop",
						"elem",
						"else",
						"end",
						"export",
						"func",
						"global.get",
						"global.set",
						"local.get",
						"local.set",
						"local.tee",
						"get_global",
						"get_local",
						"global",
						"if",
						"import",
						"local",
						"loop",
						"memory",
						"memory.grow",
						"memory.size",
						"module",
						"mut",
						"nop",
						"offset",
						"param",
						"result",
						"return",
						"select",
						"set_global",
						"set_local",
						"start",
						"table",
						"tee_local",
						"then",
						"type",
						"unreachable"
					]
				},
				contains: [
					hljs.COMMENT(/;;/, /$/),
					BLOCK_COMMENT,
					{
						match: [
							/(?:offset|align)/,
							/\s*/,
							/=/
						],
						className: {
							1: "keyword",
							3: "operator"
						}
					},
					{
						className: "variable",
						begin: /\$[\w_]+/
					},
					{
						match: /(\((?!;)|\))+/,
						className: "punctuation",
						relevance: 0
					},
					{
						begin: [
							/(?:func|call|call_indirect)/,
							/\s+/,
							/\$[^\s)]+/
						],
						className: {
							1: "keyword",
							3: "title.function"
						}
					},
					hljs.QUOTE_STRING_MODE,
					{
						match: /(i32|i64|f32|f64)(?!\.)/,
						className: "type"
					},
					{
						className: "keyword",
						match: /\b(f32|f64|i32|i64)(?:\.(?:abs|add|and|ceil|clz|const|convert_[su]\/i(?:32|64)|copysign|ctz|demote\/f64|div(?:_[su])?|eqz?|extend_[su]\/i32|floor|ge(?:_[su])?|gt(?:_[su])?|le(?:_[su])?|load(?:(?:8|16|32)_[su])?|lt(?:_[su])?|max|min|mul|nearest|neg?|or|popcnt|promote\/f32|reinterpret\/[fi](?:32|64)|rem_[su]|rot[lr]|shl|shr_[su]|store(?:8|16|32)?|sqrt|sub|trunc(?:_[su]\/f(?:32|64))?|wrap\/i64|xor))\b/
					},
					{
						className: "number",
						relevance: 0,
						match: /[+-]?\b(?:\d(?:_?\d)*(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?|0x[\da-fA-F](?:_?[\da-fA-F])*(?:\.[\da-fA-F](?:_?[\da-fA-D])*)?(?:[pP][+-]?\d(?:_?\d)*)?)\b|\binf\b|\bnan(?::0x[\da-fA-F](?:_?[\da-fA-D])*)?\b/
					}
				]
			};
		}
		module.exports = wasm;
	}));
	var common_default = __toESM(__commonJSMin(((exports, module) => {
		var hljs = require_core();
		hljs.registerLanguage("xml", require_xml());
		hljs.registerLanguage("bash", require_bash());
		hljs.registerLanguage("c", require_c());
		hljs.registerLanguage("cpp", require_cpp());
		hljs.registerLanguage("csharp", require_csharp());
		hljs.registerLanguage("css", require_css());
		hljs.registerLanguage("markdown", require_markdown());
		hljs.registerLanguage("diff", require_diff());
		hljs.registerLanguage("ruby", require_ruby());
		hljs.registerLanguage("go", require_go());
		hljs.registerLanguage("graphql", require_graphql());
		hljs.registerLanguage("ini", require_ini());
		hljs.registerLanguage("java", require_java());
		hljs.registerLanguage("javascript", require_javascript());
		hljs.registerLanguage("json", require_json());
		hljs.registerLanguage("kotlin", require_kotlin());
		hljs.registerLanguage("less", require_less());
		hljs.registerLanguage("lua", require_lua());
		hljs.registerLanguage("makefile", require_makefile());
		hljs.registerLanguage("perl", require_perl());
		hljs.registerLanguage("objectivec", require_objectivec());
		hljs.registerLanguage("php", require_php());
		hljs.registerLanguage("php-template", require_php_template());
		hljs.registerLanguage("plaintext", require_plaintext());
		hljs.registerLanguage("python", require_python());
		hljs.registerLanguage("python-repl", require_python_repl());
		hljs.registerLanguage("r", require_r());
		hljs.registerLanguage("rust", require_rust());
		hljs.registerLanguage("scss", require_scss());
		hljs.registerLanguage("shell", require_shell());
		hljs.registerLanguage("sql", require_sql());
		hljs.registerLanguage("swift", require_swift());
		hljs.registerLanguage("yaml", require_yaml());
		hljs.registerLanguage("typescript", require_typescript());
		hljs.registerLanguage("vbnet", require_vbnet());
		hljs.registerLanguage("wasm", require_wasm());
		hljs.HighlightJS = hljs;
		hljs.default = hljs;
		module.exports = hljs;
	}))()).default;
	var ESC = {
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"\"": "&quot;",
		"'": "&#39;"
	};
	function escapeHtml(s) {
		return s.replace(/[&<>"']/g, (c) => ESC[c]);
	}
	function hasLanguage(lang) {
		return !!lang && !!common_default.getLanguage(lang);
	}
	function highlightCode(code, lang, opts = {}) {
		if (code.length > 524288) return escapeHtml(code);
		try {
			if (hasLanguage(lang)) return common_default.highlight(code, {
				language: lang,
				ignoreIllegals: true
			}).value;
			if (opts.auto && code.length <= 20480) return common_default.highlightAuto(code).value;
		} catch {}
		return escapeHtml(code);
	}
	var TAG_RE = /<\/?span[^>]*>/g;
	function splitHighlightedLines(html) {
		const out = [];
		const stack = [];
		let cur = "";
		let last = 0;
		const pushText = (text) => {
			const parts = text.split("\n");
			for (let p = 0; p < parts.length; p++) {
				if (p > 0) {
					cur += "</span>".repeat(stack.length);
					out.push(cur);
					cur = stack.join("");
				}
				cur += parts[p];
			}
		};
		TAG_RE.lastIndex = 0;
		let m;
		while (m = TAG_RE.exec(html)) {
			pushText(html.slice(last, m.index));
			const tag = m[0];
			if (tag.startsWith("</")) stack.pop();
			else stack.push(tag);
			cur += tag;
			last = m.index + tag.length;
		}
		pushText(html.slice(last));
		out.push(cur);
		return out;
	}
	function wrapRanges(html, ranges, cls) {
		if (!ranges.length) return html;
		let out = "";
		let pos = 0;
		let r = 0;
		let open = false;
		const openTag = `<span class="${cls}">`;
		const tokenRe = /(<[^>]+>)|(&[#a-zA-Z0-9]+;)|([^<&]+)|(&)/g;
		let m;
		while (m = tokenRe.exec(html)) {
			if (m[1]) {
				if (open) out += "</span>";
				out += m[1];
				if (open) out += openTag;
				continue;
			}
			const chunk = m[2] || m[4] ? [m[0]] : Array.from(m[3]);
			for (const ch of chunk) {
				while (r < ranges.length && pos >= ranges[r].end) {
					if (open) {
						out += "</span>";
						open = false;
					}
					r++;
				}
				const inRange = r < ranges.length && pos >= ranges[r].start && pos < ranges[r].end;
				if (inRange && !open) {
					out += openTag;
					open = true;
				}
				if (!inRange && open) {
					out += "</span>";
					open = false;
				}
				out += ch;
				pos += ch.length > 1 && ch.startsWith("&") ? 1 : ch.length;
			}
		}
		if (open) out += "</span>";
		return out.replace(new RegExp(`${openTag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</span>`, "g"), "");
	}
	var ROW_H = 20;
	var OVERSCAN = 60;
	var ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
	function stripAnsi(s) {
		return s.includes("\x1B") ? s.replace(ANSI_RE, "") : s;
	}
	function splitLines(text) {
		const lines = text.split(/\r?\n/);
		if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
		return lines;
	}
	function rowHtml(no, html) {
		return `<div class="cl"><span class="ln">${no}</span><span class="lc">${html || " "}</span></div>`;
	}
	function renderCodeView(container, rawText, opts) {
		const text = stripAnsi(rawText);
		const lines = splitLines(text);
		const n = lines.length;
		const digits = String(n).length;
		const highlight = hasLanguage(opts.language) && text.length <= 524288;
		let htmlLines;
		if (highlight) htmlLines = splitHighlightedLines(highlightCode(text, opts.language));
		const lineHtml = (i) => htmlLines ? htmlLines[i] ?? "" : escapeHtml(lines[i]);
		const code = document.createElement("div");
		code.className = "code";
		code.style.setProperty("--ln-w", `calc(${digits}ch + 22px)`);
		if (n <= 4e3) {
			let html = "";
			for (let i = 0; i < n; i++) html += rowHtml(i + 1, lineHtml(i));
			code.innerHTML = html;
			code.classList.toggle("wrap", opts.wrap);
			container.append(code);
			return {
				canWrap: true,
				lineCount: n,
				setWrap: (w) => code.classList.toggle("wrap", w)
			};
		}
		let maxLen = 0;
		for (let i = 0; i < n; i++) if (lines[i].length > maxLen) maxLen = lines[i].length;
		const list = document.createElement("div");
		list.className = "vlist";
		list.style.height = `${n * ROW_H + 24}px`;
		list.style.minWidth = `calc(${Math.min(maxLen, 4e3)}ch + ${digits}ch + 80px)`;
		code.style.width = "100%";
		list.append(code);
		container.append(list);
		let start = -1;
		let end = -1;
		let raf = 0;
		const update = () => {
			raf = 0;
			const top = opts.scroller.scrollTop - list.offsetTop;
			const vis = Math.ceil(opts.scroller.clientHeight / ROW_H);
			const s = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN);
			const e = Math.min(n, s + vis + 120);
			if (s === start && e === end) return;
			if (start !== -1 && s >= start && e <= end && s - start < OVERSCAN / 2) return;
			start = s;
			end = e;
			let html = "";
			for (let i = s; i < e; i++) html += rowHtml(i + 1, lineHtml(i));
			code.innerHTML = html;
			code.style.transform = `translateY(${s * ROW_H}px)`;
		};
		const onScroll = () => {
			if (!raf) raf = requestAnimationFrame(update);
		};
		opts.scroller.addEventListener("scroll", onScroll, { passive: true });
		const ro = new ResizeObserver(onScroll);
		ro.observe(opts.scroller);
		opts.onCleanup(() => {
			opts.scroller.removeEventListener("scroll", onScroll);
			ro.disconnect();
			if (raf) cancelAnimationFrame(raf);
		});
		update();
		return {
			canWrap: false,
			lineCount: n,
			setWrap: () => {}
		};
	}
	var Diff = class {
		diff(oldStr, newStr, options = {}) {
			let callback;
			if (typeof options === "function") {
				callback = options;
				options = {};
			} else if ("callback" in options) callback = options.callback;
			const oldString = this.castInput(oldStr, options);
			const newString = this.castInput(newStr, options);
			const oldTokens = this.removeEmpty(this.tokenize(oldString, options));
			const newTokens = this.removeEmpty(this.tokenize(newString, options));
			return this.diffWithOptionsObj(oldTokens, newTokens, options, callback);
		}
		diffWithOptionsObj(oldTokens, newTokens, options, callback) {
			var _a;
			const done = (value) => {
				value = this.postProcess(value, options);
				if (callback) {
					setTimeout(function() {
						callback(value);
					}, 0);
					return;
				} else return value;
			};
			const newLen = newTokens.length, oldLen = oldTokens.length;
			let editLength = 1;
			let maxEditLength = newLen + oldLen;
			if (options.maxEditLength != null) maxEditLength = Math.min(maxEditLength, options.maxEditLength);
			const maxExecutionTime = (_a = options.timeout) !== null && _a !== void 0 ? _a : 1e400;
			const abortAfterTimestamp = Date.now() + maxExecutionTime;
			const bestPath = [{
				oldPos: -1,
				lastComponent: void 0
			}];
			let newPos = this.extractCommon(bestPath[0], newTokens, oldTokens, 0, options);
			if (bestPath[0].oldPos + 1 >= oldLen && newPos + 1 >= newLen) return done(this.buildValues(bestPath[0].lastComponent, newTokens, oldTokens));
			let minDiagonalToConsider = -1e400, maxDiagonalToConsider = 1e400;
			const execEditLength = () => {
				for (let diagonalPath = Math.max(minDiagonalToConsider, -editLength); diagonalPath <= Math.min(maxDiagonalToConsider, editLength); diagonalPath += 2) {
					let basePath;
					const removePath = bestPath[diagonalPath - 1], addPath = bestPath[diagonalPath + 1];
					if (removePath) bestPath[diagonalPath - 1] = void 0;
					let canAdd = false;
					if (addPath) {
						const addPathNewPos = addPath.oldPos - diagonalPath;
						canAdd = addPath && 0 <= addPathNewPos && addPathNewPos < newLen;
					}
					const canRemove = removePath && removePath.oldPos + 1 < oldLen;
					if (!canAdd && !canRemove) {
						bestPath[diagonalPath] = void 0;
						continue;
					}
					if (!canRemove || canAdd && removePath.oldPos < addPath.oldPos) basePath = this.addToPath(addPath, true, false, 0, options);
					else basePath = this.addToPath(removePath, false, true, 1, options);
					newPos = this.extractCommon(basePath, newTokens, oldTokens, diagonalPath, options);
					if (basePath.oldPos + 1 >= oldLen && newPos + 1 >= newLen) return done(this.buildValues(basePath.lastComponent, newTokens, oldTokens)) || true;
					else {
						bestPath[diagonalPath] = basePath;
						if (basePath.oldPos + 1 >= oldLen) maxDiagonalToConsider = Math.min(maxDiagonalToConsider, diagonalPath - 1);
						if (newPos + 1 >= newLen) minDiagonalToConsider = Math.max(minDiagonalToConsider, diagonalPath + 1);
					}
				}
				editLength++;
			};
			if (callback) (function exec() {
				setTimeout(function() {
					if (editLength > maxEditLength || Date.now() > abortAfterTimestamp) return callback(void 0);
					if (!execEditLength()) exec();
				}, 0);
			})();
			else while (editLength <= maxEditLength && Date.now() <= abortAfterTimestamp) {
				const ret = execEditLength();
				if (ret) return ret;
			}
		}
		addToPath(path, added, removed, oldPosInc, options) {
			const last = path.lastComponent;
			if (last && !options.oneChangePerToken && last.added === added && last.removed === removed) return {
				oldPos: path.oldPos + oldPosInc,
				lastComponent: {
					count: last.count + 1,
					added,
					removed,
					previousComponent: last.previousComponent
				}
			};
			else return {
				oldPos: path.oldPos + oldPosInc,
				lastComponent: {
					count: 1,
					added,
					removed,
					previousComponent: last
				}
			};
		}
		extractCommon(basePath, newTokens, oldTokens, diagonalPath, options) {
			const newLen = newTokens.length, oldLen = oldTokens.length;
			let oldPos = basePath.oldPos, newPos = oldPos - diagonalPath, commonCount = 0;
			while (newPos + 1 < newLen && oldPos + 1 < oldLen && this.equals(oldTokens[oldPos + 1], newTokens[newPos + 1], options)) {
				newPos++;
				oldPos++;
				commonCount++;
				if (options.oneChangePerToken) basePath.lastComponent = {
					count: 1,
					previousComponent: basePath.lastComponent,
					added: false,
					removed: false
				};
			}
			if (commonCount && !options.oneChangePerToken) basePath.lastComponent = {
				count: commonCount,
				previousComponent: basePath.lastComponent,
				added: false,
				removed: false
			};
			basePath.oldPos = oldPos;
			return newPos;
		}
		equals(left, right, options) {
			if (options.comparator) return options.comparator(left, right);
			else return left === right || !!options.ignoreCase && left.toLowerCase() === right.toLowerCase();
		}
		removeEmpty(array) {
			const ret = [];
			for (let i = 0; i < array.length; i++) if (array[i]) ret.push(array[i]);
			return ret;
		}
		castInput(value, options) {
			return value;
		}
		tokenize(value, options) {
			return Array.from(value);
		}
		join(chars) {
			return chars.join("");
		}
		postProcess(changeObjects, options) {
			return changeObjects;
		}
		get useLongestToken() {
			return false;
		}
		buildValues(lastComponent, newTokens, oldTokens) {
			const components = [];
			let nextComponent;
			while (lastComponent) {
				components.push(lastComponent);
				nextComponent = lastComponent.previousComponent;
				delete lastComponent.previousComponent;
				lastComponent = nextComponent;
			}
			components.reverse();
			const componentLen = components.length;
			let componentPos = 0, newPos = 0, oldPos = 0;
			for (; componentPos < componentLen; componentPos++) {
				const component = components[componentPos];
				if (!component.removed) {
					if (!component.added && this.useLongestToken) {
						let value = newTokens.slice(newPos, newPos + component.count);
						value = value.map(function(value, i) {
							const oldValue = oldTokens[oldPos + i];
							return oldValue.length > value.length ? oldValue : value;
						});
						component.value = this.join(value);
					} else component.value = this.join(newTokens.slice(newPos, newPos + component.count));
					newPos += component.count;
					if (!component.added) oldPos += component.count;
				} else {
					component.value = this.join(oldTokens.slice(oldPos, oldPos + component.count));
					oldPos += component.count;
				}
			}
			return components;
		}
	};
	var CharacterDiff = class extends Diff {};
	new CharacterDiff();
	function longestCommonPrefix(str1, str2) {
		let i = 0;
		for (; i < str1.length && i < str2.length; i++) if (str1[i] != str2[i]) return str1.slice(0, i);
		return str1.slice(0, i);
	}
	function longestCommonSuffix(str1, str2) {
		let i;
		if (!str1 || !str2 || str1[str1.length - 1] != str2[str2.length - 1]) return "";
		for (i = 0; i < str1.length && i < str2.length; i++) if (str1[str1.length - (i + 1)] != str2[str2.length - (i + 1)]) return str1.slice(-i);
		return str1.slice(-i);
	}
	function replacePrefix(string, oldPrefix, newPrefix) {
		if (string.slice(0, oldPrefix.length) != oldPrefix) throw Error(`string ${JSON.stringify(string)} doesn't start with prefix ${JSON.stringify(oldPrefix)}; this is a bug`);
		return newPrefix + string.slice(oldPrefix.length);
	}
	function replaceSuffix(string, oldSuffix, newSuffix) {
		if (!oldSuffix) return string + newSuffix;
		if (string.slice(-oldSuffix.length) != oldSuffix) throw Error(`string ${JSON.stringify(string)} doesn't end with suffix ${JSON.stringify(oldSuffix)}; this is a bug`);
		return string.slice(0, -oldSuffix.length) + newSuffix;
	}
	function removePrefix(string, oldPrefix) {
		return replacePrefix(string, oldPrefix, "");
	}
	function removeSuffix(string, oldSuffix) {
		return replaceSuffix(string, oldSuffix, "");
	}
	function maximumOverlap(string1, string2) {
		return string2.slice(0, overlapCount(string1, string2));
	}
	function overlapCount(a, b) {
		let startA = 0;
		if (a.length > b.length) startA = a.length - b.length;
		let endB = b.length;
		if (a.length < b.length) endB = a.length;
		const map = Array(endB);
		let k = 0;
		map[0] = 0;
		for (let j = 1; j < endB; j++) {
			if (b[j] == b[k]) map[j] = map[k];
			else map[j] = k;
			while (k > 0 && b[j] != b[k]) k = map[k];
			if (b[j] == b[k]) k++;
		}
		k = 0;
		for (let i = startA; i < a.length; i++) {
			while (k > 0 && a[i] != b[k]) k = map[k];
			if (a[i] == b[k]) k++;
		}
		return k;
	}
	function segment(string, segmenter) {
		const parts = [];
		for (const segmentObj of Array.from(segmenter.segment(string))) {
			const segment = segmentObj.segment;
			if (parts.length && /\s/.test(parts[parts.length - 1]) && /\s/.test(segment)) parts[parts.length - 1] += segment;
			else parts.push(segment);
		}
		return parts;
	}
	function trailingWs(string, segmenter) {
		if (segmenter) return leadingAndTrailingWs(string, segmenter)[1];
		let i;
		for (i = string.length - 1; i >= 0; i--) if (!string[i].match(/\s/)) break;
		return string.substring(i + 1);
	}
	function leadingWs(string, segmenter) {
		if (segmenter) return leadingAndTrailingWs(string, segmenter)[0];
		const match = string.match(/^\s*/);
		return match ? match[0] : "";
	}
	function leadingAndTrailingWs(string, segmenter) {
		if (!segmenter) return [leadingWs(string), trailingWs(string)];
		if (segmenter.resolvedOptions().granularity != "word") throw new Error("The segmenter passed must have a granularity of \"word\"");
		const segments = segment(string, segmenter);
		const firstSeg = segments[0];
		const lastSeg = segments[segments.length - 1];
		return [/\s/.test(firstSeg) ? firstSeg : "", /\s/.test(lastSeg) ? lastSeg : ""];
	}
	var extendedWordChars = "a-zA-Z0-9_\\u{AD}\\u{C0}-\\u{D6}\\u{D8}-\\u{F6}\\u{F8}-\\u{2C6}\\u{2C8}-\\u{2D7}\\u{2DE}-\\u{2FF}\\u{1E00}-\\u{1EFF}";
	var tokenizeIncludingWhitespace = new RegExp(`[${extendedWordChars}]+|\\s+|[^${extendedWordChars}]`, "ug");
	var WordDiff = class extends Diff {
		equals(left, right, options) {
			if (options.ignoreCase) {
				left = left.toLowerCase();
				right = right.toLowerCase();
			}
			return left.trim() === right.trim();
		}
		tokenize(value, options = {}) {
			let parts;
			if (options.intlSegmenter) {
				const segmenter = options.intlSegmenter;
				if (segmenter.resolvedOptions().granularity != "word") throw new Error("The segmenter passed must have a granularity of \"word\"");
				parts = segment(value, segmenter);
			} else parts = value.match(tokenizeIncludingWhitespace) || [];
			const tokens = [];
			let prevPart = null;
			parts.forEach((part) => {
				if (/\s/.test(part)) {
					if (prevPart == null) tokens.push(part);
					else tokens.push(tokens.pop() + part);
				} else if (prevPart != null && /\s/.test(prevPart)) {
					if (tokens[tokens.length - 1] == prevPart) tokens.push(tokens.pop() + part);
					else tokens.push(prevPart + part);
				} else tokens.push(part);
				prevPart = part;
			});
			return tokens;
		}
		join(tokens) {
			return tokens.map((token, i) => {
				if (i == 0) return token;
				else return token.replace(/^\s+/, "");
			}).join("");
		}
		postProcess(changes, options) {
			if (!changes || options.oneChangePerToken) return changes;
			let lastKeep = null;
			let insertion = null;
			let deletion = null;
			changes.forEach((change) => {
				if (change.added) insertion = change;
				else if (change.removed) deletion = change;
				else {
					if (insertion || deletion) dedupeWhitespaceInChangeObjects(lastKeep, deletion, insertion, change, options.intlSegmenter);
					lastKeep = change;
					insertion = null;
					deletion = null;
				}
			});
			if (insertion || deletion) dedupeWhitespaceInChangeObjects(lastKeep, deletion, insertion, null, options.intlSegmenter);
			return changes;
		}
	};
	new WordDiff();
	function dedupeWhitespaceInChangeObjects(startKeep, deletion, insertion, endKeep, segmenter) {
		if (deletion && insertion) {
			const [oldWsPrefix, oldWsSuffix] = leadingAndTrailingWs(deletion.value, segmenter);
			const [newWsPrefix, newWsSuffix] = leadingAndTrailingWs(insertion.value, segmenter);
			if (startKeep) {
				const commonWsPrefix = longestCommonPrefix(oldWsPrefix, newWsPrefix);
				startKeep.value = replaceSuffix(startKeep.value, newWsPrefix, commonWsPrefix);
				deletion.value = removePrefix(deletion.value, commonWsPrefix);
				insertion.value = removePrefix(insertion.value, commonWsPrefix);
			}
			if (endKeep) {
				const commonWsSuffix = longestCommonSuffix(oldWsSuffix, newWsSuffix);
				endKeep.value = replacePrefix(endKeep.value, newWsSuffix, commonWsSuffix);
				deletion.value = removeSuffix(deletion.value, commonWsSuffix);
				insertion.value = removeSuffix(insertion.value, commonWsSuffix);
			}
		} else if (insertion) {
			if (startKeep) {
				const ws = leadingWs(insertion.value, segmenter);
				insertion.value = insertion.value.substring(ws.length);
			}
			if (endKeep) {
				const ws = leadingWs(endKeep.value, segmenter);
				endKeep.value = endKeep.value.substring(ws.length);
			}
		} else if (startKeep && endKeep) {
			const newWsFull = leadingWs(endKeep.value, segmenter), [delWsStart, delWsEnd] = leadingAndTrailingWs(deletion.value, segmenter);
			const newWsStart = longestCommonPrefix(newWsFull, delWsStart);
			deletion.value = removePrefix(deletion.value, newWsStart);
			const newWsEnd = longestCommonSuffix(removePrefix(newWsFull, newWsStart), delWsEnd);
			deletion.value = removeSuffix(deletion.value, newWsEnd);
			endKeep.value = replacePrefix(endKeep.value, newWsFull, newWsEnd);
			startKeep.value = replaceSuffix(startKeep.value, newWsFull, newWsFull.slice(0, newWsFull.length - newWsEnd.length));
		} else if (endKeep) {
			const endKeepWsPrefix = leadingWs(endKeep.value, segmenter);
			const overlap = maximumOverlap(trailingWs(deletion.value, segmenter), endKeepWsPrefix);
			deletion.value = removeSuffix(deletion.value, overlap);
		} else if (startKeep) {
			const overlap = maximumOverlap(trailingWs(startKeep.value, segmenter), leadingWs(deletion.value, segmenter));
			deletion.value = removePrefix(deletion.value, overlap);
		}
	}
	var WordsWithSpaceDiff = class extends Diff {
		tokenize(value) {
			const regex = new RegExp(`(\\r?\\n)|[${extendedWordChars}]+|[^\\S\\n\\r]+|[^${extendedWordChars}]`, "ug");
			return value.match(regex) || [];
		}
	};
	var wordsWithSpaceDiff = new WordsWithSpaceDiff();
	function diffWordsWithSpace(oldStr, newStr, options) {
		return wordsWithSpaceDiff.diff(oldStr, newStr, options);
	}
	var LineDiff = class extends Diff {
		constructor() {
			super(...arguments);
			this.tokenize = tokenize;
		}
		equals(left, right, options) {
			if (options.ignoreWhitespace) {
				if (!options.newlineIsToken || !left.includes("\n")) left = left.trim();
				if (!options.newlineIsToken || !right.includes("\n")) right = right.trim();
			} else if (options.ignoreNewlineAtEof && !options.newlineIsToken) {
				if (left.endsWith("\n")) left = left.slice(0, -1);
				if (right.endsWith("\n")) right = right.slice(0, -1);
			}
			return super.equals(left, right, options);
		}
	};
	new LineDiff();
	function tokenize(value, options) {
		if (options.stripTrailingCr) value = value.replace(/\r\n/g, "\n");
		const retLines = [], linesAndNewlines = value.split(/(\n|\r\n)/);
		if (!linesAndNewlines[linesAndNewlines.length - 1]) linesAndNewlines.pop();
		for (let i = 0; i < linesAndNewlines.length; i++) {
			const line = linesAndNewlines[i];
			if (i % 2 && !options.newlineIsToken) retLines[retLines.length - 1] += line;
			else retLines.push(line);
		}
		return retLines;
	}
	function isSentenceEndPunct(char) {
		return char == "." || char == "!" || char == "?";
	}
	var SentenceDiff = class extends Diff {
		tokenize(value) {
			var _a;
			const result = [];
			let tokenStartI = 0;
			for (let i = 0; i < value.length; i++) {
				if (i == value.length - 1) {
					result.push(value.slice(tokenStartI));
					break;
				}
				if (isSentenceEndPunct(value[i]) && value[i + 1].match(/\s/)) {
					result.push(value.slice(tokenStartI, i + 1));
					i = tokenStartI = i + 1;
					while ((_a = value[i + 1]) === null || _a === void 0 ? void 0 : _a.match(/\s/)) i++;
					result.push(value.slice(tokenStartI, i + 1));
					tokenStartI = i + 1;
				}
			}
			return result;
		}
	};
	new SentenceDiff();
	var CssDiff = class extends Diff {
		tokenize(value) {
			return value.split(/([{}:;,]|\s+)/);
		}
	};
	new CssDiff();
	var JsonDiff = class extends Diff {
		constructor() {
			super(...arguments);
			this.tokenize = tokenize;
		}
		get useLongestToken() {
			return true;
		}
		castInput(value, options) {
			const { undefinedReplacement, stringifyReplacer = (k, v) => typeof v === "undefined" ? undefinedReplacement : v } = options;
			return typeof value === "string" ? value : JSON.stringify(canonicalize(value, null, null, stringifyReplacer), null, "  ");
		}
		equals(left, right, options) {
			return super.equals(left.replace(/,([\r\n])/g, "$1"), right.replace(/,([\r\n])/g, "$1"), options);
		}
	};
	new JsonDiff();
	function canonicalize(obj, stack, replacementStack, replacer, key) {
		stack = stack || [];
		replacementStack = replacementStack || [];
		if (replacer) obj = replacer(key === void 0 ? "" : key, obj);
		let i = 0;
		for (; i < stack.length; i += 1) if (stack[i] === obj) return replacementStack[i];
		let canonicalizedObj;
		if ("[object Array]" === Object.prototype.toString.call(obj)) {
			stack.push(obj);
			canonicalizedObj = new Array(obj.length);
			replacementStack.push(canonicalizedObj);
			for (i = 0; i < obj.length; i += 1) canonicalizedObj[i] = canonicalize(obj[i], stack, replacementStack, replacer, String(i));
			stack.pop();
			replacementStack.pop();
			return canonicalizedObj;
		}
		if (obj && obj.toJSON) obj = obj.toJSON();
		if (typeof obj === "object" && obj !== null) {
			stack.push(obj);
			canonicalizedObj = {};
			replacementStack.push(canonicalizedObj);
			const sortedKeys = [];
			let key;
			for (key in obj) if (Object.prototype.hasOwnProperty.call(obj, key)) sortedKeys.push(key);
			sortedKeys.sort();
			for (i = 0; i < sortedKeys.length; i += 1) {
				key = sortedKeys[i];
				canonicalizedObj[key] = canonicalize(obj[key], stack, replacementStack, replacer, key);
			}
			stack.pop();
			replacementStack.pop();
		} else canonicalizedObj = obj;
		return canonicalizedObj;
	}
	var ArrayDiff = class extends Diff {
		tokenize(value) {
			return value.slice();
		}
		join(value) {
			return value;
		}
		removeEmpty(value) {
			return value;
		}
	};
	new ArrayDiff();
	function wordDiffRanges(oldLine, newLine) {
		if (oldLine.length > 1e3 || newLine.length > 1e3) return void 0;
		if (oldLine === newLine) return {
			old: [],
			new: []
		};
		const parts = diffWordsWithSpace(oldLine, newLine);
		const oldR = [];
		const newR = [];
		let o = 0;
		let n = 0;
		let common = 0;
		for (const p of parts) {
			const len = p.value.length;
			if (p.added) {
				pushRange(newR, n, n + len);
				n += len;
			} else if (p.removed) {
				pushRange(oldR, o, o + len);
				o += len;
			} else {
				common += len;
				o += len;
				n += len;
			}
		}
		const total = Math.max(oldLine.length, newLine.length);
		if (total > 0 && common / total < .4) return void 0;
		return {
			old: oldR,
			new: newR
		};
	}
	function pushRange(list, start, end) {
		const last = list[list.length - 1];
		if (last && last.end === start) last.end = end;
		else list.push({
			start,
			end
		});
	}
	var svg$2 = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
	var ICONS = {
		close: svg$2("<path d=\"M6 6l12 12M18 6L6 18\"/>"),
		copy: svg$2("<rect x=\"9\" y=\"9\" width=\"11\" height=\"11\" rx=\"2\"/><path d=\"M5 15V6a2 2 0 0 1 2-2h9\"/>"),
		check: svg$2("<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>"),
		download: svg$2("<path d=\"M12 4v11M7 10.5l5 5 5-5M5 19.5h14\"/>"),
		expand: svg$2("<path d=\"M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5\"/>"),
		shrink: svg$2("<path d=\"M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5\"/>"),
		wrap: svg$2("<path d=\"M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M4 18h5\"/><path d=\"M14.5 16l-2 2 2 2\"/>"),
		chevron: svg$2("<path d=\"M6 9l6 6 6-6\"/>"),
		eye: svg$2("<path d=\"M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>"),
		image: svg$2("<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"8.5\" cy=\"9.5\" r=\"1.5\"/><path d=\"M21 16l-5-5-9 9\"/>"),
		file: svg$2("<path d=\"M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z\"/><path d=\"M14 3v5h5\"/>"),
		fold: svg$2("<path d=\"M7 20l5-5 5 5M7 4l5 5 5-5\"/>"),
		unfold: svg$2("<path d=\"M7 15l5 5 5-5M7 9l5-5 5 5\"/>")
	};
	var ROW_BUDGET = 600;
	var LARGE_FILE_LINES = 3e3;
	var HIGHLIGHT_FILE_CHARS = 307200;
	var GENERATED_RE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|composer\.lock|Gemfile\.lock|go\.sum)$|\.min\.(js|css)$|\.map$/;
	var STATUS_LABEL = {
		modified: "修改",
		added: "新增",
		deleted: "删除",
		renamed: "重命名",
		copied: "复制"
	};
	var STATUS_LETTER = {
		modified: "M",
		added: "A",
		deleted: "D",
		renamed: "R",
		copied: "C"
	};
	function prepareHunk(hunk, language) {
		const oldLines = [];
		const newLines = [];
		for (const l of hunk.lines) {
			if (l.type !== "add") oldLines.push(l);
			if (l.type !== "del") newLines.push(l);
		}
		const html = new Map();
		const side = (list) => {
			if (!list.length) return;
			if (language) {
				const out = splitHighlightedLines(highlightCode(list.map((l) => l.content).join("\n"), language));
				list.forEach((l, i) => html.set(l, out[i] ?? escapeHtml(l.content)));
			} else for (const l of list) html.set(l, escapeHtml(l.content));
		};
		side(oldLines);
		side(newLines);
		for (const row of toSplitRows(hunk.lines)) if (row.left?.type === "del" && row.right?.type === "add") {
			const r = wordDiffRanges(row.left.content, row.right.content);
			if (r) {
				mark(html, row.left, r.old, "wd");
				mark(html, row.right, r.new, "wa");
			}
		}
		return {
			hunk,
			html
		};
	}
	function mark(html, line, ranges, cls) {
		if (!ranges.length) return;
		html.set(line, wrapRanges(html.get(line) ?? "", ranges, cls));
	}
	var nonl = (l) => l?.noNewline ? "<span class=\"nonl\" title=\"文件末尾没有换行符\">⊘</span>" : "";
	var cell = (s) => s || " ";
	function hunkHeaderRow(h, mode) {
		const range = `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`;
		const section = h.section ? `<span class="hc">${escapeHtml(h.section)}</span>` : "";
		const left = mode === "split" ? 1 : 2;
		const right = mode === "split" ? 3 : 2;
		return `<tr class="hunk" title="点击折叠/展开此块"><td class="n" colspan="${left}">${ICONS.chevron}</td><td class="c" colspan="${right}">${escapeHtml(range)}${section}</td></tr>`;
	}
	function unifiedRows(p) {
		let s = "";
		for (const l of p.hunk.lines) {
			const sign = l.type === "add" ? "+" : l.type === "del" ? "-" : " ";
			const cls = l.type === "ctx" ? "" : ` class="${l.type}"`;
			s += `<tr${cls}><td class="n">${l.oldNo ?? ""}</td><td class="n">${l.newNo ?? ""}</td><td class="m">${sign}</td><td class="c">${cell(p.html.get(l) ?? "")}${nonl(l)}</td></tr>`;
		}
		return s;
	}
	function splitRows(p) {
		let s = "";
		for (const row of toSplitRows(p.hunk.lines)) {
			const { left, right } = row;
			const lt = left ? left.type === "ctx" ? "" : " del" : " empty";
			const rt = right ? right.type === "ctx" ? "" : " add" : " empty";
			s += `<tr><td class="n${lt}">${left?.oldNo ?? ""}</td><td class="c l${lt}">${left ? cell(p.html.get(left) ?? "") + nonl(left) : ""}</td><td class="n${rt}">${right?.newNo ?? ""}</td><td class="c${rt}">${right ? cell(p.html.get(right) ?? "") + nonl(right) : ""}</td></tr>`;
		}
		return s;
	}
	function colgroup(mode) {
		return mode === "split" ? "<colgroup><col class=\"n\"><col><col class=\"n\"><col></colgroup>" : "<colgroup><col class=\"n\"><col class=\"n\"><col class=\"m\"><col></colgroup>";
	}
	function statBlocks(a, d) {
		const total = a + d;
		if (!total) return "";
		const blocks = 5;
		let na = Math.round(a / total * blocks);
		let nd = Math.round(d / total * blocks);
		if (a && !na) na = 1;
		if (d && !nd) nd = 1;
		while (na + nd > blocks) na > nd ? na-- : nd--;
		return `<span class="blocks">${"<i class=\"a\"></i>".repeat(na)}${"<i class=\"d\"></i>".repeat(nd)}${"<i></i>".repeat(blocks - na - nd)}</span>`;
	}
	function maxLineNo(f) {
		let m = 0;
		for (const h of f.hunks) m = Math.max(m, h.oldStart + h.oldLines, h.newStart + h.newLines);
		return m;
	}
	function renderDiffView(container, parsed, opts) {
		let mode = opts.mode;
		const root = document.createElement("div");
		root.className = "diff";
		root.classList.toggle("wrap", opts.wrap);
		container.append(root);
		const collapsed = new Set();
		const forced = new Set();
		parsed.files.forEach((f, i) => {
			if (GENERATED_RE.test(f.newPath) && f.additions + f.deletions > 50) collapsed.add(i);
		});
		let io;
		opts.onCleanup(() => io?.disconnect());
		const renderBody = (f, idx, body) => {
			body.replaceChildren();
			body.style.minHeight = "";
			const msg = (text, btn) => {
				const d = document.createElement("div");
				d.className = "dmsg";
				d.textContent = text;
				if (btn) {
					const b = document.createElement("button");
					b.className = "btn";
					b.type = "button";
					b.textContent = btn.label;
					b.addEventListener("click", btn.onClick);
					d.append(b);
				}
				body.append(d);
			};
			if (f.isBinary) return msg("二进制文件，不显示差异内容");
			if (!f.hunks.length) {
				if (f.oldMode && f.newMode) return msg(`文件权限变更：${f.oldMode} → ${f.newMode}`);
				if (f.status === "renamed") return msg("仅重命名，内容未改变");
				return msg(f.status === "added" ? "新增空文件" : f.status === "deleted" ? "删除空文件" : "没有内容差异");
			}
			const changed = f.additions + f.deletions;
			if (changed > LARGE_FILE_LINES && !forced.has(idx)) return msg(`此文件改动较大（${changed} 行），为保证流畅已暂不渲染。`, {
				label: "加载差异",
				onClick: () => {
					forced.add(idx);
					renderBody(f, idx, body);
				}
			});
			const info = classifyByName(f.newPath || f.oldPath);
			const totalChars = f.hunks.reduce((s, h) => s + h.lines.reduce((t, l) => t + l.content.length, 0), 0);
			const lang = info.kind === "code" || info.kind === "markdown" ? info.language ?? (info.kind === "markdown" ? "markdown" : void 0) : void 0;
			const language = hasLanguage(lang) && totalChars <= HIGHLIGHT_FILE_CHARS ? lang : void 0;
			const table = document.createElement("table");
			table.className = `dt ${mode}`;
			table.style.setProperty("--num-w", `calc(${String(maxLineNo(f)).length}ch + 22px)`);
			table.innerHTML = colgroup(mode);
			body.append(table);
			let next = 0;
			const renderBatch = () => {
				let rows = 0;
				while (next < f.hunks.length && (rows < ROW_BUDGET || rows === 0)) {
					const h = f.hunks[next++];
					const tb = document.createElement("tbody");
					tb.innerHTML = hunkHeaderRow(h, mode) + (mode === "split" ? splitRows(prepareHunk(h, language)) : unifiedRows(prepareHunk(h, language)));
					table.append(tb);
					rows += h.lines.length + 1;
				}
				if (next < f.hunks.length) {
					const remaining = f.hunks.slice(next).reduce((s, h) => s + h.lines.length, 0);
					const more = document.createElement("tbody");
					more.innerHTML = `<tr class="more"><td colspan="4"><button class="btn" type="button">显示剩余 ${remaining} 行</button></td></tr>`;
					table.append(more);
					const go = () => {
						moreIo.disconnect();
						more.remove();
						renderBatch();
					};
					more.querySelector("button").addEventListener("click", go);
					const moreIo = new IntersectionObserver((en) => en.some((e) => e.isIntersecting) && go(), {
						root: opts.scroller,
						rootMargin: "600px 0px"
					});
					moreIo.observe(more);
					opts.onCleanup(() => moreIo.disconnect());
				}
			};
			renderBatch();
		};
		const render = () => {
			io?.disconnect();
			root.replaceChildren();
			const { files, commits } = parsed;
			const sum = document.createElement("div");
			sum.className = "dsum";
			sum.innerHTML = `<span><b>${files.length}</b> 个文件变更</span><span><span class="n-add">+${parsed.additions}</span>&nbsp;<span class="n-del">−${parsed.deletions}</span></span><span class="sp"></span>`;
			const mkBtn = (label, fn) => {
				const b = document.createElement("button");
				b.className = "btn";
				b.type = "button";
				b.textContent = label;
				b.addEventListener("click", fn);
				sum.append(b);
			};
			mkBtn("全部折叠", () => setAll(true));
			mkBtn("全部展开", () => setAll(false));
			root.append(sum);
			for (const c of commits) {
				const card = document.createElement("div");
				card.className = "commit";
				const subj = document.createElement("div");
				subj.className = "subj";
				subj.textContent = c.subject || "(无标题提交)";
				const who = document.createElement("div");
				who.className = "who";
				who.innerHTML = [
					c.author && escapeHtml(c.author),
					c.date && escapeHtml(c.date),
					c.hash && `<code>${escapeHtml(c.hash.slice(0, 10))}</code>`
				].filter(Boolean).join(" · ");
				card.append(subj, who);
				if (c.body) {
					const pre = document.createElement("pre");
					pre.textContent = c.body;
					card.append(pre);
				}
				root.append(card);
			}
			const cards = [];
			if (files.length > 1) {
				const list = document.createElement("ul");
				list.className = "flist";
				files.forEach((f, i) => {
					const li = document.createElement("li");
					li.innerHTML = `<span class="st ${f.status === "added" ? "n-add" : f.status === "deleted" ? "n-del" : ""}" title="${STATUS_LABEL[f.status]}">${STATUS_LETTER[f.status]}</span><span class="p" title="${escapeHtml(displayPath(f))}"><bdi>${escapeHtml(displayPath(f))}</bdi></span><span class="st"><span class="n-add">+${f.additions}</span> <span class="n-del">−${f.deletions}</span></span>`;
					li.addEventListener("click", () => {
						collapsed.delete(i);
						cards[i].classList.remove("collapsed");
						cards[i].scrollIntoView({ block: "start" });
					});
					list.append(li);
				});
				root.append(list);
			}
			io = new IntersectionObserver((entries) => {
				for (const en of entries) {
					if (!en.isIntersecting) continue;
					const card = en.target;
					io.unobserve(card);
					const idx = Number(card.dataset.idx);
					renderBody(files[idx], idx, card.querySelector(".dbody"));
				}
			}, {
				root: opts.scroller,
				rootMargin: "1200px 0px"
			});
			files.forEach((f, i) => {
				const card = document.createElement("section");
				card.className = "dfile";
				card.dataset.idx = String(i);
				if (collapsed.has(i)) card.classList.add("collapsed");
				const head = document.createElement("div");
				head.className = "dhead";
				const tog = document.createElement("button");
				tog.type = "button";
				tog.className = "ibtn tog";
				tog.title = "折叠/展开文件";
				tog.innerHTML = ICONS.chevron;
				tog.addEventListener("click", () => {
					if (card.classList.toggle("collapsed")) collapsed.add(i);
					else collapsed.delete(i);
				});
				const path = document.createElement("span");
				path.className = "dpath";
				path.textContent = displayPath(f);
				path.title = displayPath(f);
				head.append(tog, path);
				if (f.status !== "modified") {
					const b = document.createElement("span");
					b.className = `badge ${f.status}`;
					b.textContent = STATUS_LABEL[f.status] + (f.similarity !== void 0 && f.status !== "added" ? ` ${f.similarity}%` : "");
					head.append(b);
				}
				if (f.oldMode && f.newMode && f.oldMode !== f.newMode) {
					const b = document.createElement("span");
					b.className = "badge";
					b.textContent = `${f.oldMode} → ${f.newMode}`;
					head.append(b);
				}
				if (f.isBinary) {
					const b = document.createElement("span");
					b.className = "badge";
					b.textContent = "二进制";
					head.append(b);
				}
				const stat = document.createElement("span");
				stat.className = "dstat";
				stat.innerHTML = `<span class="n-add">+${f.additions}</span><span class="n-del">−${f.deletions}</span>${statBlocks(f.additions, f.deletions)}`;
				head.append(stat);
				const body = document.createElement("div");
				body.className = "dbody";
				const est = Math.min(ROW_BUDGET, f.hunks.reduce((s, h) => s + h.lines.length + 1, 0));
				body.style.minHeight = `${Math.max(1, est) * 20}px`;
				card.append(head, body);
				root.append(card);
				cards.push(card);
				io.observe(card);
			});
		};
		const setAll = (fold) => {
			root.querySelectorAll(".dfile").forEach((card) => {
				const i = Number(card.dataset.idx);
				card.classList.toggle("collapsed", fold);
				if (fold) collapsed.add(i);
				else collapsed.delete(i);
			});
			if (!fold) root.querySelectorAll("tbody.folded").forEach((tb) => tb.classList.remove("folded"));
		};
		root.addEventListener("click", (e) => {
			const tr = e.target.closest?.("tr.hunk");
			if (!tr) return;
			if (window.getSelection()?.toString()) return;
			tr.parentElement?.classList.toggle("folded");
		});
		render();
		return {
			setMode(m) {
				if (m === mode) return;
				mode = m;
				const top = opts.scroller.getBoundingClientRect().top;
				const idx = Array.from(root.querySelectorAll(".dfile")).find((c) => c.getBoundingClientRect().bottom > top + 50)?.dataset.idx;
				render();
				if (idx !== void 0) root.querySelector(`.dfile[data-idx="${idx}"]`)?.scrollIntoView({ block: "start" });
			},
			setWrap(w) {
				root.classList.toggle("wrap", w);
			}
		};
	}
	function G() {
		return {
			async: !1,
			breaks: !1,
			extensions: null,
			gfm: !0,
			hooks: null,
			pedantic: !1,
			renderer: null,
			silent: !1,
			tokenizer: null,
			walkTokens: null
		};
	}
	var _ = G();
	function pe(l) {
		_ = l;
	}
	var v = { exec: () => null };
	function H(l) {
		let e = [];
		return (t) => {
			let n = Math.max(0, Math.min(3, t - 1)), r = e[n];
			return r || (r = l(n), e[n] = r), r;
		};
	}
	function d(l, e = "") {
		let t = typeof l == "string" ? l : l.source, n = {
			replace: (r, s) => {
				let o = typeof s == "string" ? s : s.source;
				return o = o.replace(T.caret, "$1"), t = t.replace(r, o), n;
			},
			getRegex: () => new RegExp(t, e)
		};
		return n;
	}
	var $e = ((l = "") => {
		try {
			return !!new RegExp("(?<=1)(?<!1)" + l);
		} catch {
			return !1;
		}
	})();
	var Ce = "^ *([^\\n ].*)\\n {0,3}((?:\\| *)?:?-+:? *(?:\\| *:?-+:? *)*(?:\\| *)?)";
	var T = {
		codeRemoveIndent: /^(?: {0,3}\t| {1,4})/gm,
		listInterruptsParagraph: /^ {0,3}(?:[*+-]|1[.)])[ \t]+[^ \t\n]/,
		outputLinkReplace: /\\([\[\]])/g,
		indentCodeCompensation: /^(\s+)(?:```)/,
		beginningSpace: /^\s+/,
		endingHash: /#$/,
		startingSpaceChar: /^ /,
		endingSpaceChar: / $/,
		endingSpaceTabChar: /[ \t]$/,
		nonSpaceChar: /[^ ]/,
		newLineCharGlobal: /\n/g,
		tabCharGlobal: /\t/g,
		leadingSpaceTab: /^[ \t]+/,
		multipleSpaceGlobal: /\s+/g,
		blankLine: /^[ \t]*$/,
		doubleBlankLine: /\n[ \t]*\n[ \t]*$/,
		textIndentedContinuation: /^(?:\n(?: {4}| {0,3}\t)[ \t]*[^ \t\n][^\n]*)+/,
		blockquoteStart: /^ {0,3}>/,
		blockquoteSetextReplace: /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g,
		blockquoteSetextReplace2: /^ {0,3}>[ \t]?/gm,
		blockquoteMarkerWhitespace: /^( {0,3}>)(\t[ \t]*)/gm,
		blockquoteFenceOpen: /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/,
		blockquoteFenceClose: /^ {0,3}(`{3,}|~{3,})[ \t]*$/,
		blockquoteListItemStart: /^ {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)/,
		nestedBlockMarker: /^ {0,3}(?:(?:[*+-]|\d{1,9}[.)])(?: |$)|> ?)/,
		listReplaceNesting: /^ {1,4}(?=( {4})*[^ ])/g,
		listIsTask: /^\[[ xX]\][ \t]+\S/,
		listReplaceTask: /^\[[ xX]\][ \t]+/,
		listTaskCheckbox: /\[[ xX]\]/,
		anyLine: /\n.*\n/,
		hrefBrackets: /^<(.*)>$/,
		tableHeader: new RegExp(Ce + "(?:\\n|$)"),
		tableDelimiter: /[:|]/,
		tableAlignChars: /^\||\| *$/g,
		tableRowBlankLine: /\n[ \t]*$/,
		tableAlignRight: /^ *-+: *$/,
		tableAlignCenter: /^ *:-+: *$/,
		tableAlignLeft: /^ *:-+ *$/,
		startATag: /^<a /i,
		endATag: /^<\/a>/i,
		startPreScriptTag: /^<(pre|code|kbd|script)(\s|>)/i,
		endPreScriptTag: /^<\/(pre|code|kbd|script)(\s|>)/i,
		startAngleBracket: /^</,
		endAngleBracket: />$/,
		pedanticHrefTitle: /^([^'"]*[^\s])\s+(['"])(.*)\2/,
		unicodeAlphaNumeric: /[\p{L}\p{N}]/u,
		numericCharacterReference: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));/,
		numericCharacterReferenceOrAmpersand: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g,
		escapeTest: /[&<>"']/,
		escapeReplace: /[&<>"']/g,
		escapeTestNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/,
		escapeReplaceNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g,
		caret: /(^|[^\[])\^/g,
		percentDecode: /%25/g,
		findPipe: /\|/g,
		splitPipe: / \|/,
		slashPipe: /\\\|/g,
		carriageReturn: /\r\n|\r/g,
		spaceLine: /^ +$/gm,
		notSpaceStart: /^\S*/,
		endingNewline: /\n$/,
		listItemRegex: (l) => new RegExp(`^( {0,3}${l})((?:[	 ][^\\n]*)?(?:\\n|$))`),
		nextBulletRegex: H((l) => new RegExp(`^ {0,${l}}(?:[*+-]|\\d{1,9}[.)])((?:[ 	][^\\n]*)?(?:\\n|$))`)),
		hrRegex: H((l) => new RegExp(`^ {0,${l}}((?:-[ 	]*){3,}|(?:_[ 	]*){3,}|(?:\\*[ 	]*){3,})(?:\\n+|$)`)),
		fencesBeginRegex: H((l) => new RegExp(`^ {0,${l}}(?:\`\`\`|~~~)`)),
		headingBeginRegex: H((l) => new RegExp(`^ {0,${l}}#{1,6}(?:\\s|$)`)),
		pedanticHeadingBeginRegex: H((l) => new RegExp(`^ {0,${l}}#`)),
		htmlBeginRegex: H((l) => new RegExp(`^ {0,${l}}(?:</?(?:${ge})(?:[ \\t]+|$|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)`, "i")),
		blockquoteBeginRegex: H((l) => new RegExp(`^ {0,${l}}>`)),
		nestedContainerMarkers: /^(?: {0,3}(?:(?:[*+-]|\d{1,9}[.)])[ \t]+|>[ \t]?))+/
	};
	var Ue = /^(?:[ \t]*(?:\n|$))+/;
	var Ke = /^((?: {4}| {0,3}\t)[^\n]+(?:\n(?:[ \t]*(?:\n|$))*)?)+/;
	var Xe = /^ {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([^\n]*)(?:\n|$)(?:|([\s\S]*?)(?:\n|$))(?: {0,3}(?:(?=`)\1`*|(?=~)\1~*)[ \t]*(?=\n|$)|$)/;
	var V = /^ {0,3}((?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/;
	var Ve = /^ {0,3}(#{1,6})(?=\s|$)(.*)(?:\n+|$)/;
	var de = / {0,3}(?:[*+-]|\d{1,9}[.)])/;
	var ge = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
	var J = d(" {0,3}(?:</?(?:tag)(?:[ \\t]+|\\n|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)").replace("tag", ge).getRegex();
	var Le = /^(?!bull |blockCode|fences|blockquote|heading|html|table)((?:.|\n(?!\s*?\n|bull |fences|blockquote|heading|hr|html|table))+?)\n {0,3}(=+|-+)[ \t]*(?:\n+|$)/;
	var Ie = d(Le).replace(/bull/g, de).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}(?:\s|$)/).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/\|table/g, "").replace(/html/g, J).getRegex();
	var Je = d(Le).replace(/bull/g, de).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}(?:\s|$)/).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/table/g, / {0,3}\|?(?:[:\- ]*\|)+[\:\- ]*\n/).replace(/html/g, J).getRegex();
	var ke = /^([^\n]+(?:\n(?!hr|heading|lheading|blockquote|fences|list|html|table|[ \t]+\n)[^\n]+)*)/;
	var Ye = /^[^\n]+/;
	var fe = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\\n]|\n(?![ \t]*\n))+/;
	var et = d(/^ {0,3}\[(label)\]: *(?:\n[ \t]*)?([^<\s][^\s]*|<(?:\\.|[^\n<>\\])*>)(?:(?: +(?:\n[ \t]*)?| *\n[ \t]*)(title))? *(?:\n+|$)/).replace("label", fe).replace("title", /(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\\n]|\n(?!\n))*'|\((?:\\[\s\S]|[^()\\])*\))/).getRegex();
	var tt = d(/^(bull)([ \t][^\n]*?)?(?:\n|$)/).replace(/bull/g, de).getRegex();
	var me = /<!--(?:-?>|[\s\S]*?(?:-->|$))/;
	var nt = d("^ {0,3}(?:<(script|pre|style|textarea)[\\s>][\\s\\S]*?(?:</\\1>[^\\n]*\\n*|$)|comment[^\\n]*(\\n+|$)|<\\?[\\s\\S]*?(?:\\?>[^\\n]*\\n*|$)|<![A-Z][\\s\\S]*?(?:>[^\\n]*\\n*|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>[^\\n]*\\n*|$)|</?(tag)(?:[ \\t]+|\\n|/?>|$)[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|<(?!(?:script|pre|style|textarea)(?![a-z0-9-]))([a-z][a-z0-9-]*)(?:attribute)*?[ \\t]*/?>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|</[a-z][a-z0-9-]*\\s*>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$))", "i").replace("comment", me).replace("tag", ge).replace("attribute", /[ \t]+[a-zA-Z:_][\w.:-]*(?:[ \t]*=[ \t]*"[^"\n]*"|[ \t]*=[ \t]*'[^'\n]*'|[ \t]*=[ \t]*[^\s"'=<>`]+)?/).getRegex();
	var Ae = (l) => d(ke).replace("hr", V).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("|table", "").replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", l).replace("html", J).getRegex();
	var rt = Ae(/ {0,3}(?:[*+-]|1[.)])[ \t]+[^ \t\n]/);
	var st = Ae(/ {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|\n|$)/);
	var ye = / {0,3}> ?(?:(?!blank)(paragraph)|[^\n]*)(?:\n|$)/;
	var xe = {
		blockquote: d(/^(first)(?:next)*/).replace("first", d(ye).replace("blank", /[ \t]*(?:\n|$)| {4}/).getRegex()).replace("next", d(ye).replace("blank", /[ \t]*(?:\n|$)/).getRegex()).replace(/paragraph/g, st).getRegex(),
		code: Ke,
		def: et,
		fences: Xe,
		heading: Ve,
		hr: V,
		html: nt,
		lheading: Ie,
		list: tt,
		newline: Ue,
		paragraph: rt,
		table: v,
		text: Ye
	};
	var ot = d(Ce + "(?:\\n((?:(?! *\\n|hr|heading|blockquote|code|fences|list|html).*(?:\\n|$))*)\\n*|$)").replace("hr", V).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("blockquote", " {0,3}>").replace("code", "(?: {4}| {0,3}	)[^\\n]").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", " {0,3}(?:[*+-]|1[.)])[ \\t]").replace("html", J).getRegex();
	var at = {
		...xe,
		lheading: Je,
		table: ot,
		paragraph: d(ke).replace("hr", V).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("table", T.tableHeader).replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", " {0,3}(?:[*+-]|1[.)])[ \\t]+[^ \\t\\n]").replace("html", J).getRegex()
	};
	var lt = {
		...xe,
		html: d(`^ *(?:comment(?: *\\n|\\s*$)|<(tag)[\\s\\S]+?</\\1>(?: *\\n{2,}|\\s*$)|<tag(?:"[^"]*"|'[^']*'|\\s[^'"/>\\s]*)*?/?>(?: *\\n{2,}|\\s*$))`).replace("comment", me).replace(/tag/g, "(?!(?:a|em|strong|small|s|cite|q|dfn|abbr|data|time|code|var|samp|kbd|sub|sup|i|b|u|mark|ruby|rt|rp|bdi|bdo|span|br|wbr|ins|del|img)\\b)\\w+(?!:|[^\\w\\s@]*@)\\b").getRegex(),
		def: /^ *\[([^\]]+)\]: *<?([^\s>]+)>?(?: +(["(][^\n]+[")]))? *(?:\n+|$)/,
		heading: /^(#{1,6})(.*)(?:\n+|$)/,
		fences: v,
		lheading: /^(.+?)\n {0,3}(=+|-+) *(?:\n+|$)/,
		paragraph: d(ke).replace("hr", V).replace("heading", ` *#{1,6} *[^
]`).replace("|table", "").replace("blockquote", " {0,3}>").replace("|fences", "").replace("|list", "").replace("|html", "").replace("|tag", "").replace("lheading", Ie).getRegex()
	};
	var ut = /^\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/;
	var ct = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
	var Ee = /^( {2,}|\\)\n(?!\s*$)[ \t]*/;
	var pt = /^(`+|[^`])(?:(?= {2,}\n)|[\s\S]*?(?:(?=[\\<!\[`*_]|\b_|$)|[^ ](?= {2,}\n)))/;
	var I = /[\p{P}\p{S}]/u;
	var N = /[\s\p{P}\p{S}]/u;
	var Y = /[^\s\p{P}\p{S}]/u;
	var ht = d(/^((?![*_])punctSpace)/, "u").replace(/punctSpace/g, N).getRegex();
	var dt = /[\p{Pi}\p{Ps}"']/u;
	var ze = /(?!~)[\p{P}\p{S}]/u;
	var gt = /(?!~)[\s\p{P}\p{S}]/u;
	var kt = /(?:[^\s\p{P}\p{S}]|~)/u;
	var ft = d(/link|precode-code|html/, "g").replace("link", /\[(?:[^\[\]`]|(?<a>`+)[^`]+\k<a>(?!`))*?\]\((?:\\[\s\S]|[^\\\(\)]|\((?:\\[\s\S]|[^\\\(\)])*\))*\)/).replace("precode-", $e ? "(?<!`)()" : "(^^|[^`])").replace("code", /(?<b>`+)[^`]+\k<b>(?!`)/).replace("html", /<(?! )[^<>]*?>/).getRegex();
	var Me = /^(?:\*+(?:((?!\*)punct)|([^\s*]))?)|^_+(?:((?!_)punct)|([^\s_]))?/;
	var mt = d(Me, "u").replace(/punct/g, I).getRegex();
	var xt = d(Me, "u").replace(/punct/g, ze).getRegex();
	var Rt = d(/^(?:\*+(?:((?!\*)(?!openQuote)punct)|([^\s*]))?)|^_+(?:((?!_)(?!openQuote)punct)|([^\s_]))?/, "u").replace(/openQuote/g, dt).replace(/punct/g, I).getRegex();
	var Be = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)punctSpace(\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|notPunctSpace(\\*+)(?=notPunctSpace)";
	var Tt = d(Be, "gu").replace(/notPunctSpace/g, Y).replace(/punctSpace/g, N).replace(/punct/g, I).getRegex();
	var Ot = d(Be, "gu").replace(/notPunctSpace/g, kt).replace(/punctSpace/g, gt).replace(/punct/g, ze).getRegex();
	var Pt = d("^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)[\\s](\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|(?:(?!\\*)punct|notPunctSpace)(\\*+)(?!\\*)(?=notPunctSpace)", "gu").replace(/notPunctSpace/g, Y).replace(/punctSpace/g, N).replace(/punct/g, I).getRegex();
	var yt = d("^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)punctSpace(_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)", "gu").replace(/notPunctSpace/g, Y).replace(/punctSpace/g, N).replace(/punct/g, I).getRegex();
	var _t = d("^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)[\\s](_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)|(?:(?!_)punct|notPunctSpace)(_+)(?!_)(?=notPunctSpace)", "gu").replace(/notPunctSpace/g, Y).replace(/punctSpace/g, N).replace(/punct/g, I).getRegex();
	var $t = d(/^~~?(?:((?!~)punct)|[^\s~])/, "u").replace(/punct/g, I).getRegex();
	var Lt = d("^[^~]+(?=[^~])|(?!~)punct(~~?)(?=[\\s]|$)|notPunctSpace(~~?)(?!~)(?=punctSpace|$)|(?!~)punctSpace(~~?)(?=notPunctSpace)|[\\s](~~?)(?!~)(?=punct)|(?!~)punct(~~?)(?!~)(?=punct)|notPunctSpace(~~?)(?=notPunctSpace)", "gu").replace(/notPunctSpace/g, Y).replace(/punctSpace/g, N).replace(/punct/g, I).getRegex();
	var It = d(/\\(punct)/, "gu").replace(/punct/g, I).getRegex();
	var At = d(/(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)|`+|\\(punct)/, "gu").replace(/punct/g, I).getRegex();
	var Et = d(/^<(scheme:[^\s\x00-\x1f<>]*|email)>/).replace("scheme", /[a-zA-Z][a-zA-Z0-9+.-]{1,31}/).replace("email", /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+(@)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?![-_])/).getRegex();
	var zt = d(me).replace("(?:-->|$)", "-->").getRegex();
	var Mt = d("^comment|^</[a-zA-Z][a-zA-Z0-9-]*\\s*>|^<[a-zA-Z][a-zA-Z0-9-]*(?:attribute)*?\\s*/?>|^<\\?[\\s\\S]*?\\?>|^<![a-zA-Z]+\\s[\\s\\S]*?>|^<!\\[CDATA\\[[\\s\\S]*?\\]\\]>").replace("comment", zt).replace("attribute", /\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?/).getRegex();
	var De = /\[(?:\\[\s\S]|[^\[\]\\])*\]/;
	var ie = d(/(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\])|[^\[\]\\`])*?/).replace("brackets", De).getRegex();
	var oe = /\\[^ \t\n\x00-\x1f]|\\(?=[ \t\n])|[^ \t\n\x00-\x1f\\()]/;
	var Bt = d(/\((?:char)*\)/).replace("char", oe).getRegex();
	var Dt = d(/\((?:char|p1)*\)/).replace("char", oe).replace("p1", Bt).getRegex();
	var qt = d(/\((?:char|p2)*\)/).replace("char", oe).replace("p2", Dt).getRegex();
	var Ht = d(/(?!<)(?:char|p3)+/).replace("char", oe).replace("p3", qt).getRegex();
	var vt = d(/^!?\[(label)\]\([ \t\n]*(href)(?:(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)(title))?[ \t\n]*\)/).replace("label", ie).replace("href", d(/<(?:\\.|[^\n<>\\])*>|bareHref|(?=\))/).replace("bareHref", Ht).getRegex()).replace("title", /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\((?:\\[\s\S]|[^)\\])*\)/).getRegex();
	var Zt = d(/^!?\[(label)\]\[(ref)\]/).replace("label", ie).replace("ref", fe).getRegex();
	var jt = d(/^!?\[(ref)\](?:\[\])?/).replace("ref", fe).getRegex();
	var Se = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\]){1,999}/;
	var Ft = d(/(?:[^\[\]\\`]*(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\]))){0,999}?[^\[\]\\`]*?/).replace("brackets", De).getRegex();
	var Gt = d("reflink|nolink(?!\\()", "g").replace("reflink", d(/^!?\[(label)\]\[(ref)\]/).replace("label", Ft).replace("ref", Se).getRegex()).replace("nolink", d(/^!?\[(ref)\](?:\[\])?/).replace("ref", Se).getRegex()).getRegex();
	var _e = /[hH][tT][tT][pP][sS]?|[fF][tT][pP]/;
	var Qt = d(/(?:mailto:email|xmpp:email(?:\/[A-Za-z0-9@.]+)?)/).replace(/email/g, /[A-Za-z0-9._+-]+@[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![\w-])/).getRegex();
	var be = {
		_backpedal: v,
		anyPunctuation: It,
		anyPunctuationOutsideCode: At,
		autolink: Et,
		blockSkip: ft,
		br: Ee,
		code: ct,
		del: v,
		delLDelim: v,
		delRDelim: v,
		emStrongLDelim: mt,
		emStrongRDelimAst: Tt,
		emStrongRDelimUnd: yt,
		escape: ut,
		link: vt,
		nolink: jt,
		punctuation: ht,
		reflink: Zt,
		reflinkSearch: Gt,
		tag: Mt,
		text: pt,
		url: v
	};
	var Wt = {
		...be,
		emStrongLDelim: Rt,
		emStrongRDelimAst: Pt,
		emStrongRDelimUnd: _t,
		link: d(/^!?\[(label)\]\((.*?)\)/).replace("label", ie).getRegex(),
		reflink: d(/^!?\[(label)\]\s*\[([^\]]*)\]/).replace("label", ie).getRegex()
	};
	var he = {
		...be,
		emStrongRDelimAst: Ot,
		emStrongLDelim: xt,
		delLDelim: $t,
		delRDelim: Lt,
		url: d(/^emailProtocol|^((?:protocol):\/\/|www\.)(?:[a-zA-Z0-9\-]+\.?)+[^\s<]*|^email/).replace("emailProtocol", Qt).replace("protocol", _e).replace("email", /[A-Za-z0-9._+-]+(@)[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![\w-])/).getRegex(),
		_backpedal: /(?:[^?!.,:;*_'"~()&]+|\([^)]*\)|&(?![a-zA-Z0-9]+;$)|[?!.,:;*_'"~)]+(?!$))+/,
		del: /^(~~?)(?=[^\s~])((?:\\[\s\S]|[^\\])*?(?:\\[\s\S]|[^\s~\\]))\1(?=[^~]|$)/,
		text: d(/^(?:[A-Za-z0-9.+-]+(?=@)|[^a-zA-Z0-9](?=emailProtocol)|(`+|~+|[^`~])(?:(?=[`~])|(?= {2,}\n)|(?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)|[\s\S]*?(?:(?=[\\<!\[`*~_]|\b_|protocol:\/\/|wwwStart|$)|[^ ](?= {2,}\n)|[^a-zA-Z0-9](?=emailProtocol)|[^a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-](?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@))))/).replace("protocol", _e).replace(/emailProtocol/g, /(?:mailto|xmpp):/).replace("wwwStart", $e ? "(?<![^\\s*_~(])www\\." : "www\\.").getRegex()
	};
	var Ut = {
		...he,
		br: d(Ee).replace("{2,}", "*").getRegex(),
		text: d(he.text).replace("\\b_", "\\b_| {2,}\\n").replace(/\{2,\}/g, "*").getRegex()
	};
	var ee = {
		normal: xe,
		gfm: at,
		pedantic: lt
	};
	var Q = {
		normal: be,
		gfm: he,
		breaks: Ut,
		pedantic: Wt
	};
	var Kt = {
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"\"": "&quot;",
		"'": "&#39;"
	};
	var qe = (l) => Kt[l];
	function y(l, e) {
		if (e) {
			if (T.escapeTest.test(l)) return l.replace(T.escapeReplace, qe);
		} else if (T.escapeTestNoEncode.test(l)) return l.replace(T.escapeReplaceNoEncode, qe);
		return l;
	}
	function ve(l) {
		return T.numericCharacterReference.test(l) ? l.replace(T.numericCharacterReferenceOrAmpersand, (e, t, n) => {
			if (t === void 0 && n === void 0) return "&amp;";
			let r = t === void 0 ? Number.parseInt(n, 16) : Number.parseInt(t, 10);
			return r === 0 || r > 1114111 || r >= 55296 && r <= 57343 ? "�" : r === 38 ? "&amp;" : String.fromCodePoint(r);
		}) : l;
	}
	function Re(l) {
		try {
			l = encodeURI(l).replace(T.percentDecode, "%");
		} catch {
			return null;
		}
		return l;
	}
	function ae(l, e) {
		let n = l.replace(T.findPipe, (s, o, i) => {
			let a = !1, c = o;
			for (; --c >= 0 && i[c] === "\\";) a = !a;
			return a ? "|" : " |";
		}).split(T.splitPipe), r = 0;
		if (n[0].trim() || n.shift(), n.length > 0 && !n.at(-1)?.trim() && n.pop(), e) if (n.length > e) n.splice(e);
		else for (; n.length < e;) n.push("");
		for (; r < n.length; r++) n[r] = n[r].trim().replace(T.slashPipe, "|");
		return n;
	}
	function A(l, e, t) {
		let n = l.length;
		if (n === 0) return "";
		let r = 0;
		for (; r < n;) {
			let s = l.charAt(n - r - 1);
			if (s === e && !t) r++;
			else if (s !== e && t) r++;
			else break;
		}
		return l.slice(0, n - r);
	}
	function Te(l) {
		let e = l.split(`
`), t = e.length - 1;
		for (; t >= 0 && T.blankLine.test(e[t]);) t--;
		return e.length - t <= 2 ? l : e.slice(0, t + 1).join(`
`);
	}
	function U(l) {
		return l.trim().replace(T.multipleSpaceGlobal, " ").toLowerCase().toUpperCase().toLowerCase();
	}
	function Oe(l, e) {
		if (l.indexOf(e[0]) === -1 && l.indexOf(e[1]) === -1) return -1;
		let t = 0;
		for (let n = 0; n < l.length; n++) if (l[n] === "\\") n++;
		else if (l[n] === e[0]) t++;
		else if (l[n] === e[1] && (t--, t < 0)) return n;
		return t > 0 ? -2 : -1;
	}
	var W = new WeakMap();
	function we(l) {
		let e = {
			"*": -1,
			_: -1
		}, t = -1, n = l.length;
		for (let r = 0; r < n; r++) {
			let s = l[r];
			if (s !== "*" && s !== "_" && s !== "~") continue;
			let o = r === 0 ? `
` : l[r - 1], i = r + 1;
			for (; i < n && l[i] === s;) i++;
			o !== " " && o !== "	" && o !== `
` && o !== "\r" && o !== "\f" && (s === "~" ? t = r : e[s] = r), r = i - 1;
		}
		return {
			maskedSrc: l,
			lastPossibleEmStrongCloserIndex: e,
			lastPossibleDelCloserIndex: t
		};
	}
	function Ze(l, e) {
		let t = we(e), n = W.get(l);
		n ? n.push(t) : W.set(l, [t]);
	}
	function je(l) {
		let e = W.get(l);
		e && (e.pop(), e.length === 0 && W.delete(l));
	}
	function le(l, e, t) {
		let n = W.get(l)?.at(-1);
		return n && n.maskedSrc === e ? n.lastPossibleEmStrongCloserIndex[t] : we(e).lastPossibleEmStrongCloserIndex[t];
	}
	function ue(l, e) {
		let t = W.get(l)?.at(-1);
		return t && t.maskedSrc === e ? t.lastPossibleDelCloserIndex : we(e).lastPossibleDelCloserIndex;
	}
	function te(l, e = 0) {
		let t = e, n = "";
		for (let r of l) if (r === "	") {
			let s = 4 - t % 4;
			n += " ".repeat(s), t += s;
		} else n += r, t++;
		return n;
	}
	function Fe(l) {
		let e, t = !1;
		return l.map((n) => {
			if (t) return n;
			let { depth: r, expanded: s, keptIndent: o, content: i } = Xt(n, e?.depth ?? 1 / 0);
			if (e?.depth !== r && (e = void 0), e) {
				let c = T.blockquoteFenceClose.exec(i)?.[1];
				return !c || c[0] !== e.marker[0] || c.length < e.marker.length ? o : (e = void 0, s);
			}
			if (t = T.blockquoteListItemStart.test(i), t) return n;
			let a = T.blockquoteFenceOpen.exec(i)?.[1];
			return a && (e = {
				marker: a,
				depth: r
			}), s;
		}).join(`
`);
	}
	function Xt(l, e) {
		let t = 0, n = 0, r = 0, s = 0, o = "";
		for (; r < e;) {
			let u = t, g = n;
			for (; l[u] === " " || l[u] === "	";) g += He(l[u], g), u++;
			if (l[u] !== ">" || g - s > 3) break;
			o += " ".repeat(g - n) + ">", r++, t = u + 1, n = g + 1, s = l[t] === " " || l[t] === "	" ? n + 1 : n;
		}
		if (r === 0) return {
			depth: r,
			expanded: l,
			keptIndent: l,
			content: l
		};
		let i = "", a = "";
		for (; (l[t] === " " || l[t] === "	") && n < s + 4;) {
			let u = He(l[t], n);
			i += " ".repeat(u), a += n < s && u > 1 ? " ".repeat(u) : l[t], n += u, t++;
		}
		let c = l.slice(t);
		return {
			depth: r,
			expanded: o + i + c,
			keptIndent: o + a + c,
			content: " ".repeat(Math.max(0, n - s)) + c
		};
	}
	function He(l, e) {
		return l === "	" ? 4 - e % 4 : 1;
	}
	function Vt(l, e) {
		let t = "";
		for (let n = 0; n < l.length; n++) {
			if (l[n] === "`") {
				let r = e.inline.code.exec(l.slice(n));
				if (r) {
					t += r[0], n += r[0].length - 1;
					continue;
				}
			}
			if (l[n] === "\\" && (l[n + 1] === "[" || l[n + 1] === "]")) {
				t += l[n + 1], n++;
				continue;
			}
			t += l[n];
		}
		return t;
	}
	function Ge(l, e, t, n, r) {
		let s = e.href, o = e.title || null, i = Vt(l[1], r), a = l[0].charAt(0) === "!", c = n.state.inLink, u = n.state.linkEmitted, g = n.state.inRawBlock;
		n.state.inLink = !0, n.state.linkEmitted = !1;
		let h = n.inlineTokens(i), p = n.state.linkEmitted;
		if (n.state.linkEmitted = u, n.state.inLink = c, !a) {
			if (p) {
				n.state.inRawBlock = g;
				return;
			}
			n.state.linkEmitted = !0;
		}
		return {
			type: a ? "image" : "link",
			raw: t,
			href: s,
			title: o,
			text: i,
			tokens: h
		};
	}
	function Jt(l, e, t) {
		let n = l.match(t.other.indentCodeCompensation);
		if (n === null) return e;
		let r = n[1];
		return e.split(`
`).map((s) => {
			let o = s.match(t.other.beginningSpace);
			if (o === null) return s;
			let [i] = o;
			return s.slice(Math.min(i.length, r.length));
		}).join(`
`);
	}
	function Ne(l, e, t, n) {
		if (!e.includes("<")) return !1;
		for (let r = 0; r < e.length; r++) {
			if (e[r] === "\\") {
				r++;
				continue;
			}
			if (e[r] === "`") {
				let i = n.inline.code.exec(e.slice(r));
				if (i) {
					r += i[0].length - 1;
					continue;
				}
			}
			if (e[r] !== "<") continue;
			let s = l.slice(t + r), o = n.inline.tag.exec(s) || n.inline.autolink.exec(s);
			if (o) {
				if (o[0].length > e.length - r) return !0;
				r += o[0].length - 1;
			}
		}
		return !1;
	}
	var $ = class {
		options;
		rules;
		lexer;
		constructor(e) {
			this.options = e || _;
		}
		space(e) {
			let t = this.rules.block.newline.exec(e);
			if (t && t[0].length > 0) return {
				type: "space",
				raw: t[0]
			};
		}
		code(e) {
			let t = this.rules.block.code.exec(e);
			if (t) {
				let n = this.options.pedantic ? t[0] : Te(t[0]);
				return {
					type: "code",
					raw: n,
					codeBlockStyle: "indented",
					text: n.replace(this.rules.other.codeRemoveIndent, "")
				};
			}
		}
		fences(e) {
			let t = this.rules.block.fences.exec(e);
			if (t) {
				let n = t[0], r = Jt(n, t[3] || "", this.rules);
				return t[3] !== void 0 && (r === "" || r.endsWith(`
`)) && (r += `
`), {
					type: "code",
					raw: n,
					lang: t[2] ? t[2].trim().replace(this.rules.inline.anyPunctuation, "$1") : t[2],
					text: r
				};
			}
		}
		heading(e) {
			let t = this.rules.block.heading.exec(e);
			if (t) {
				let n = t[2].trim();
				if (this.rules.other.endingHash.test(n)) {
					let r = A(n, "#");
					(this.options.pedantic || !r || this.rules.other.endingSpaceTabChar.test(r)) && (n = r.trim());
				}
				return {
					type: "heading",
					raw: A(t[0], `
`),
					depth: t[1].length,
					text: n,
					tokens: this.lexer.inline(n)
				};
			}
		}
		hr(e) {
			let t = this.rules.block.hr.exec(e);
			if (t) return {
				type: "hr",
				raw: A(t[0], `
`)
			};
		}
		blockquote(e) {
			let t = this.rules.block.blockquote.exec(e);
			if (t) {
				let n = A(t[0], `
`).split(`
`), r = "", s = "", o = [];
				for (; n.length > 0;) {
					let i = !1, a = [], c = 0;
					for (; c < n.length; c++) if (this.rules.other.blockquoteStart.test(n[c])) a.push(n[c]), i = !0;
					else if (!i) a.push(n[c]);
					else break;
					n = n.slice(c);
					let u = a.join(`
`), h = (this.lexer.state.top && !this.lexer.state.inBlockquote && u.includes("	") ? Fe(a) : u).replace(this.rules.other.blockquoteMarkerWhitespace, (O, k, m) => m.startsWith(" ") ? k + " " + m.slice(1) : k + te(m, k.length)).replace(this.rules.other.blockquoteSetextReplace, `
    $1`).replace(this.rules.other.blockquoteSetextReplace2, "");
					r = r ? `${r}
${u}` : u, s = s ? `${s}
${h}` : h;
					let p = this.lexer.state.top, x = this.lexer.state.inBlockquote;
					if (this.lexer.state.top = !0, this.lexer.state.inBlockquote = !0, this.lexer.blockTokens(h, o, !0), this.lexer.state.top = p, this.lexer.state.inBlockquote = x, n.length === 0) break;
					let f = o.at(-1);
					if (f?.type === "code" || f?.type === "heading" || f?.type === "hr" || f?.type === "html" || f?.type === "table") break;
					if (f?.type === "blockquote") {
						let O = f, k = n.join(`
`), m = O.raw + `
` + k.replace(this.rules.other.blockquoteSetextReplace2, "");
						this.lexer.state.inBlockquote = !0;
						let S = this.blockquote(m);
						this.lexer.state.inBlockquote = x, o[o.length - 1] = S;
						let R = m.substring(S.raw.length).replace(/^\n/, ""), B = R ? R.split(`
`).length : 0, L = B ? n.slice(0, -B) : n;
						if (L.length > 0 && (r = `${r}
${L.join(`
`)}`), s = s.substring(0, s.length - O.text.length) + S.text, n = n.slice(L.length), n.length > 0 && this.rules.other.blockquoteStart.test(n[0])) continue;
						break;
					} else if (f?.type === "list") {
						let O = f, k = O.raw + `
` + n.join(`
`), m = this.list(k);
						o[o.length - 1] = m;
						let S = m.raw.length > O.raw.length ? k.slice(O.raw.length + 1, m.raw.length).split(`
`).length : 0;
						if (S > 0) {
							let R = n.slice(0, S).join(`
`);
							r = `${r}
${R}`, s = `${s}
${R}`;
						}
						if (n = n.slice(S), n.length > 0 && !this.rules.other.blockquoteStart.test(n[0])) break;
						continue;
					}
				}
				return {
					type: "blockquote",
					raw: r,
					tokens: o,
					text: s
				};
			}
		}
		list(e) {
			let t = this.rules.block.list.exec(e);
			if (t) {
				if (!this.options.pedantic && this.lexer.state.lastToken?.type === "text" && !this.rules.other.listInterruptsParagraph.test(e)) return;
				let n = e, r = () => n.length - e.length, s = t[1].trim(), o = s.length > 1, i = {
					type: "list",
					raw: "",
					ordered: o,
					start: o ? +s.slice(0, -1) : "",
					loose: !1,
					items: []
				};
				s = o ? `\\d{1,9}\\${s.slice(-1)}` : `\\${s}`, this.options.pedantic && (s = o ? s : "[*+-]");
				let a = this.rules.other.listItemRegex(s), c = !1;
				for (; e;) {
					let h = !1, p = "";
					if (!(t = a.exec(e)) || this.rules.block.hr.test(e)) break;
					let x = r();
					e = e.substring(t[0].length);
					let f = t[2].split(`
`, 1)[0], O = t[1].length, k = this.options.pedantic ? te(f, O) : f.replace(this.rules.other.leadingSpaceTab, (L) => te(L, O)), m = e.split(`
`, 1)[0], S = !k.trim(), R = 0;
					if (this.options.pedantic ? (R = 2, p = k.trimStart()) : S ? R = O + 1 : (R = k.search(this.rules.other.nonSpaceChar), R = R > 4 ? 1 : R, p = k.slice(R), R += O), S && this.rules.other.blankLine.test(m) && (e = e.substring(m.length + 1), h = !0), !h) {
						let L = this.rules.other.nextBulletRegex(R), K = this.rules.other.hrRegex(R), re = this.rules.other.fencesBeginRegex(R), q = this.options.pedantic ? this.rules.other.pedanticHeadingBeginRegex(R) : this.rules.other.headingBeginRegex(R), X = this.rules.other.htmlBeginRegex(R), se = this.rules.other.blockquoteBeginRegex(R), ce = !1;
						for (; e;) {
							let Pe = e.split(`
`, 1)[0], j;
							if (m = Pe, this.options.pedantic ? (m = m.replace(this.rules.other.listReplaceNesting, "  "), j = m) : j = m.replace(this.rules.other.leadingSpaceTab, (C) => te(C)), re.test(m) || q.test(m) || X.test(m) || se.test(m) || L.test(m) || K.test(m)) break;
							if (j.search(this.rules.other.nonSpaceChar) >= R || !m.trim()) p += `
` + j.slice(R), ce = !1;
							else {
								if (S) break;
								let C = k;
								if (!this.options.pedantic && !p.includes(`
`) && !k.includes("	")) {
									let F;
									for (; !K.test(C) && (F = this.rules.other.nestedBlockMarker.exec(C));) C = C.slice(F[0].length);
									if (!C.trim()) break;
								}
								if (C.replace(this.rules.other.tabCharGlobal, "    ").search(this.rules.other.nonSpaceChar) >= 4 || re.test(C) || q.test(C) || X.test(C) || K.test(C)) break;
								if (!this.options.pedantic && !ce) {
									let F = k.replace(this.rules.other.nestedContainerMarkers, "");
									if (this.rules.block.fences.test(F) || this.rules.block.heading.test(F) || this.rules.block.hr.test(F)) break;
								}
								let We = !this.options.pedantic && /^ {0,3}(?:=+|-+) *$/.test(m) && this.rules.block.lheading.test(`${k}
${m}`) ? `    ${j.replace(/^ {0,3}/, "")}` : m;
								p += `
` + We, ce = !0;
							}
							S = !m.trim(), e = e.substring(Pe.length + 1), k = j.slice(R);
						}
					}
					let B = n.slice(x, r());
					i.loose || (c ? i.loose = !0 : this.rules.other.doubleBlankLine.test(B) && (c = !0)), i.items.push({
						type: "list_item",
						raw: B,
						task: !!this.options.gfm && this.rules.other.listIsTask.test(p),
						loose: !1,
						text: p,
						tokens: []
					});
				}
				let u = i.items.at(-1);
				if (u) u.raw = u.raw.trimEnd(), u.text = u.text.trimEnd();
				else return;
				i.raw = n.slice(0, r()).trimEnd();
				let g = [];
				for (let h of i.items) if (this.lexer.state.top = !1, g.push(this.lexer.inlineQueue.length), h.tokens = this.lexer.blockTokens(h.text, []), !i.loose) {
					let p = h.tokens.filter((f) => f.type === "space");
					i.loose = p.length > 0 && p.some((f) => this.rules.other.anyLine.test(f.raw));
				}
				for (let h = 0; h < i.items.length; h++) {
					let p = i.items[h], x = p.tokens[0];
					if (p.task && (x?.type === "text" || x?.type === "paragraph")) {
						p.text = p.text.replace(this.rules.other.listReplaceTask, ""), x.raw = x.raw.replace(this.rules.other.listReplaceTask, ""), x.text = x.text.replace(this.rules.other.listReplaceTask, "");
						let f = this.lexer.inlineQueue;
						for (let k = g[h]; k < f.length; k++) if (f[k].tokens === x.tokens) {
							f[k].src = f[k].src.replace(this.rules.other.listReplaceTask, "");
							break;
						}
						let O = this.rules.other.listTaskCheckbox.exec(p.raw);
						if (O) {
							let k = {
								type: "checkbox",
								raw: O[0] + " ",
								checked: O[0] !== "[ ]"
							};
							p.checked = k.checked, i.loose ? p.tokens[0] && ["paragraph", "text"].includes(p.tokens[0].type) && "tokens" in p.tokens[0] && p.tokens[0].tokens ? (p.tokens[0].raw = k.raw + p.tokens[0].raw, p.tokens[0].text = k.raw + p.tokens[0].text, p.tokens[0].tokens.unshift(k)) : p.tokens.unshift({
								type: "paragraph",
								raw: k.raw,
								text: k.raw,
								tokens: [k]
							}) : p.tokens.unshift(k);
						}
					} else p.task && (p.task = !1);
				}
				if (i.loose) for (let h of i.items) {
					h.loose = !0;
					for (let p of h.tokens) p.type === "text" && (p.type = "paragraph");
				}
				return i;
			}
		}
		html(e) {
			let t = this.rules.block.html.exec(e);
			if (t) {
				if (this.lexer.state.lastToken?.type === "paragraph" && !this.rules.other.htmlBeginRegex(4).test(e)) return;
				let n = Te(t[0]);
				return {
					type: "html",
					block: !0,
					raw: n,
					pre: t[1] === "pre" || t[1] === "script" || t[1] === "style",
					text: n
				};
			}
		}
		def(e) {
			let t = this.rules.block.def.exec(e);
			if (t) {
				if (!this.rules.other.startAngleBracket.test(t[2]) && Oe(t[2], "()") !== -1) return;
				let n = U(t[1]), r = t[2] ? t[2].replace(this.rules.other.hrefBrackets, "$1").replace(this.rules.inline.anyPunctuation, "$1") : "", s = t[3] ? t[3].substring(1, t[3].length - 1).replace(this.rules.inline.anyPunctuation, "$1") : t[3];
				return {
					type: "def",
					tag: n,
					raw: A(t[0], `
`),
					href: r,
					title: s
				};
			}
		}
		table(e) {
			let t, n;
			if (this.options.gfm && !this.options.pedantic) {
				let i = this.rules.other.tableHeader.exec(e);
				if (!i || !this.rules.other.tableDelimiter.test(i[2]) || (t = ae(i[1]), n = i[2].replace(this.rules.other.tableAlignChars, "").split("|"), t.length !== n.length)) return;
			}
			let r = this.rules.block.table.exec(e);
			if (!r || !this.rules.other.tableDelimiter.test(r[2])) return;
			t ??= ae(r[1]), n ??= r[2].replace(this.rules.other.tableAlignChars, "").split("|");
			let s = r[3]?.trim() ? r[3].replace(this.rules.other.tableRowBlankLine, "").split(`
`) : [], o = {
				type: "table",
				raw: A(r[0], `
`),
				header: [],
				align: [],
				rows: []
			};
			if (t.length === n.length) {
				for (let i of n) this.rules.other.tableAlignRight.test(i) ? o.align.push("right") : this.rules.other.tableAlignCenter.test(i) ? o.align.push("center") : this.rules.other.tableAlignLeft.test(i) ? o.align.push("left") : o.align.push(null);
				for (let i = 0; i < t.length; i++) o.header.push({
					text: t[i],
					tokens: this.lexer.inline(t[i]),
					header: !0,
					align: o.align[i]
				});
				for (let i of s) o.rows.push(ae(i, o.header.length).map((a, c) => ({
					text: a,
					tokens: this.lexer.inline(a),
					header: !1,
					align: o.align[c]
				})));
				return o;
			}
		}
		lheading(e) {
			let t = this.rules.block.lheading.exec(e);
			if (t) {
				let n = t[1].trim();
				return {
					type: "heading",
					raw: A(t[0], `
`),
					depth: t[2].charAt(0) === "=" ? 1 : 2,
					text: n,
					tokens: this.lexer.inline(n)
				};
			}
		}
		paragraph(e) {
			let t = this.rules.block.paragraph.exec(e);
			if (t) {
				let n = t[1].charAt(t[1].length - 1) === `
` ? t[1].slice(0, -1) : t[1];
				return {
					type: "paragraph",
					raw: t[0],
					text: n,
					tokens: this.lexer.inline(n)
				};
			}
		}
		text(e) {
			let t = this.rules.block.text.exec(e);
			if (t) {
				let n = t[0], r = t[0], s = this.rules.other.textIndentedContinuation.exec(e.slice(n.length));
				return s && (n += s[0], r += s[0].replace(this.rules.other.codeRemoveIndent, "")), {
					type: "text",
					raw: n,
					text: r,
					tokens: this.lexer.inline(r)
				};
			}
		}
		escape(e) {
			if (e.charCodeAt(0) !== 92) return;
			let t = this.rules.inline.escape.exec(e);
			if (t) return {
				type: "escape",
				raw: t[0],
				text: t[1]
			};
		}
		tag(e) {
			if (e.charCodeAt(0) !== 60) return;
			let t = this.rules.inline.tag.exec(e);
			if (t) return !this.lexer.state.inLink && this.rules.other.startATag.test(t[0]) ? this.lexer.state.inLink = !0 : this.lexer.state.inLink && this.rules.other.endATag.test(t[0]) && (this.lexer.state.inLink = !1), !this.lexer.state.inRawBlock && this.rules.other.startPreScriptTag.test(t[0]) ? this.lexer.state.inRawBlock = !0 : this.lexer.state.inRawBlock && this.rules.other.endPreScriptTag.test(t[0]) && (this.lexer.state.inRawBlock = !1), {
				type: "html",
				raw: t[0],
				inLink: this.lexer.state.inLink,
				inRawBlock: this.lexer.state.inRawBlock,
				block: !1,
				text: t[0]
			};
		}
		link(e) {
			if (this.lexer.state.linkParenPossible === !1) return;
			let t = e.charCodeAt(0);
			if (t !== 91 && t !== 33) return;
			let n = this.rules.inline.link.exec(e);
			if (n) {
				let r = n[0].charAt(0) === "!" ? 2 : 1;
				if (!this.options.pedantic && Ne(e, n[1], r, this.rules)) return;
				let s = n[2].trim();
				if (!this.options.pedantic && this.rules.other.startAngleBracket.test(s)) {
					if (!this.rules.other.endAngleBracket.test(s)) return;
					let c = A(s.slice(0, -1), "\\");
					if ((s.length - c.length) % 2 === 0) return;
				} else {
					let c = Oe(n[2], "()");
					if (c === -2) return;
					if (c > -1) {
						let g = (n[0].indexOf("!") === 0 ? 5 : 4) + n[1].length + c;
						n[2] = n[2].substring(0, c), n[0] = n[0].substring(0, g).trim(), n[3] = "";
					}
				}
				let o = A(n[0].slice(0, -1), "\\");
				if ((n[0].length - o.length) % 2 === 0) return;
				let i = n[2], a = "";
				if (this.options.pedantic) {
					let c = this.rules.other.pedanticHrefTitle.exec(i);
					c && (i = c[1], a = c[3]);
				} else a = n[3] ? n[3].slice(1, -1) : "";
				return i = i.trim(), this.rules.other.startAngleBracket.test(i) && (this.options.pedantic && !this.rules.other.endAngleBracket.test(s) ? i = i.slice(1) : i = i.slice(1, -1)), Ge(n, {
					href: i && i.replace(this.rules.inline.anyPunctuation, "$1"),
					title: a && a.replace(this.rules.inline.anyPunctuation, "$1")
				}, n[0], this.lexer, this.rules);
			}
		}
		reflink(e, t) {
			let n = e.charCodeAt(0);
			if (n !== 91 && n !== 33) return;
			let r;
			if ((r = this.rules.inline.reflink.exec(e)) || (r = this.rules.inline.nolink.exec(e))) {
				let s = r[0].charAt(0) === "!" ? 2 : 1;
				if (!this.options.pedantic && Ne(e, r[1], s, this.rules)) return;
				let o = t[U(r[2] || r[1])];
				if (!o) {
					let i = r[0].charAt(0);
					return {
						type: "text",
						raw: i,
						text: i
					};
				}
				return Ge(r, o, r[0], this.lexer, this.rules);
			}
		}
		emStrong(e, t, n = "") {
			let r = this.rules.inline.emStrongLDelim.exec(e);
			if (!r || !r[1] && !r[2] && !r[3] && !r[4]) return;
			let s = r[0][0], o = n === s, i = t.length - e.length, a = i;
			for (; !this.options.pedantic && a > 0 && t[a - 1] === s;) a--;
			let c = [...t.slice(Math.max(0, a - 2), a)].at(-1) ?? "", u = c === "*" || c === "_" || !!this.rules.inline.punctuation.exec(c);
			a < i && (n = c);
			let g = a < i ? u : n === "*" || n === "_" || !!this.rules.inline.punctuation.exec(n);
			if (r[4] && n.match(this.rules.other.unicodeAlphaNumeric)) return;
			let h = r[1] || r[3] || "";
			if (!h || !n || g) {
				let p = [...r[0]].length - 1, x, f, O = p, k = 0, m = i - a + p, S = !this.options.pedantic && !!c.trim() && (!!h || s === "*" && !u);
				if (s !== "*" && s !== "_") return;
				let R = s === "*" ? this.rules.inline.emStrongRDelimAst : this.rules.inline.emStrongRDelimUnd, B = le(this, t, s), L = t.length - e.length + p;
				if (B < L) return;
				t = t.slice(-1 * e.length + p);
				let K = B - L;
				for (R.lastIndex = 0; (r = R.exec(t)) !== null && !(r.index > K);) {
					if (x = r[1] || r[2] || r[3] || r[4] || r[5] || r[6], !x) continue;
					if (f = [...x].length, r[3] || r[4]) {
						O += f;
						continue;
					} else if ((r[5] || r[6] || S) && m % 3 && !((m + f) % 3)) {
						if (o && (r[5] || r[6])) break;
						k += f;
						continue;
					}
					if (O -= f, O > 0) continue;
					f = Math.min(f, f + O + k);
					let re = [...r[0]][0].length, q = e.slice(0, p + r.index + re + f);
					if (Math.min(p, f) % 2) {
						let se = q.slice(1, -1);
						return {
							type: "em",
							raw: q,
							text: se,
							tokens: this.lexer.inlineTokens(se)
						};
					}
					let X = q.slice(2, -2);
					return {
						type: "strong",
						raw: q,
						text: X,
						tokens: this.lexer.inlineTokens(X)
					};
				}
			}
		}
		codespan(e) {
			if (e.charCodeAt(0) !== 96) return;
			let t = this.rules.inline.code.exec(e);
			if (t) {
				let n = t[2].replace(this.rules.other.newLineCharGlobal, " "), r = this.rules.other.nonSpaceChar.test(n), s = this.rules.other.startingSpaceChar.test(n) && this.rules.other.endingSpaceChar.test(n);
				return r && s && (n = n.substring(1, n.length - 1)), {
					type: "codespan",
					raw: t[0],
					text: n
				};
			}
		}
		br(e) {
			let t = e.charCodeAt(0);
			if (t !== 32 && t !== 92 && t !== 10) return;
			let n = this.rules.inline.br.exec(e);
			if (n) return {
				type: "br",
				raw: n[0]
			};
		}
		del(e, t, n = "") {
			if (e.charCodeAt(0) !== 126) return;
			let r = this.rules.inline.delLDelim.exec(e);
			if (!r) return;
			if (!(r[1] || "") || !n || this.rules.inline.punctuation.exec(n)) {
				let o = [...r[0]].length - 1, i, a, c = o, u = this.rules.inline.delRDelim, g = ue(this, t), h = t.length - e.length + o;
				if (g < h) return;
				t = t.slice(-1 * e.length + o);
				let p = g - h;
				for (u.lastIndex = 0; (r = u.exec(t)) !== null && !(r.index > p);) {
					if (i = r[1] || r[2] || r[3] || r[4] || r[5] || r[6], !i || (a = [...i].length, a !== o)) continue;
					if (r[3] || r[4]) {
						c += a;
						continue;
					}
					if (c -= a, c > 0) continue;
					a = Math.min(a, a + c);
					let x = [...r[0]][0].length, f = e.slice(0, o + r.index + x + a), O = f.slice(o, -o);
					return {
						type: "del",
						raw: f,
						text: O,
						tokens: this.lexer.inlineTokens(O)
					};
				}
			}
		}
		autolink(e) {
			if (e.charCodeAt(0) !== 60) return;
			let t = this.rules.inline.autolink.exec(e);
			if (t) {
				let n, r;
				return t[2] === "@" ? (n = t[1], r = "mailto:" + n) : (n = t[1], r = n), {
					type: "link",
					raw: t[0],
					text: n,
					href: r,
					autolink: !0,
					tokens: [{
						type: "text",
						raw: n,
						text: n
					}]
				};
			}
		}
		url(e) {
			let t;
			if (t = this.rules.inline.url.exec(e)) {
				let n, r;
				if (t[2] === "@") n = t[0], r = "mailto:" + n;
				else {
					let s;
					do
						s = t[0], t[0] = this.rules.inline._backpedal.exec(t[0])?.[0] ?? "";
					while (s !== t[0]);
					n = t[0], t[1] === "www." ? r = "http://" + t[0] : r = t[0];
				}
				return {
					type: "link",
					raw: t[0],
					text: n,
					href: r,
					autolink: !0,
					tokens: [{
						type: "text",
						raw: n,
						text: n
					}]
				};
			}
		}
		inlineText(e) {
			let t = this.rules.inline.text.exec(e);
			if (t) {
				let n = this.lexer.state.inRawBlock;
				return {
					type: "text",
					raw: t[0],
					text: n ? t[0] : ve(t[0]),
					escaped: n
				};
			}
		}
	};
	var w = class l {
		tokens;
		options;
		state;
		inlineQueue;
		tokenizer;
		constructor(e) {
			this.tokens = [], this.tokens.links = Object.create(null), this.options = e || _, this.options.tokenizer = this.options.tokenizer || new $(), this.tokenizer = this.options.tokenizer, this.tokenizer.options = this.options, this.tokenizer.lexer = this, this.inlineQueue = [], this.state = {
				inLink: !1,
				inRawBlock: !1,
				linkEmitted: !1,
				linkParenPossible: !0,
				top: !0,
				inBlockquote: !1
			};
			let t = {
				other: T,
				block: ee.normal,
				inline: Q.normal
			};
			this.options.pedantic ? (t.block = ee.pedantic, t.inline = Q.pedantic) : this.options.gfm && (t.block = ee.gfm, this.options.breaks ? t.inline = Q.breaks : t.inline = Q.gfm), this.tokenizer.rules = t;
		}
		static get rules() {
			return {
				block: ee,
				inline: Q
			};
		}
		static lex(e, t) {
			return new l(t).lex(e);
		}
		static lexInline(e, t) {
			return new l(t).inlineTokens(e);
		}
		lex(e) {
			e = e.replace(T.carriageReturn, `
`), this.blockTokens(e, this.tokens);
			for (let t = 0; t < this.inlineQueue.length; t++) {
				let n = this.inlineQueue[t];
				this.state.inRawBlock = !1, this.inlineTokens(n.src, n.tokens);
			}
			return this.inlineQueue = [], this.tokens;
		}
		blockTokens(e, t = [], n = !1) {
			this.tokenizer.lexer = this;
			let r = this.state.lastToken;
			this.options.pedantic && (e = e.replace(T.tabCharGlobal, "    ").replace(T.spaceLine, ""));
			let s = 1 / 0, o, i = this.options.gfm && !this.options.pedantic && this.tokenizer.paragraph === $.prototype.paragraph;
			for (; e;) {
				if (e.length < s) s = e.length;
				else {
					this.infiniteLoopError(e.charCodeAt(0));
					break;
				}
				this.state.lastToken = t.at(-1);
				let a;
				if (this.options.extensions?.block?.some((u) => (a = u.call({ lexer: this }, e, t)) ? (e = e.substring(a.raw.length), t.push(a), !0) : !1)) continue;
				if (a = this.tokenizer.space(e)) {
					e = e.substring(a.raw.length);
					let u = t.at(-1);
					a.raw.length === 1 && u !== void 0 ? u.raw += `
` : t.push(a);
					continue;
				}
				if (a = this.tokenizer.code(e)) {
					e = e.substring(a.raw.length);
					let u = t.at(-1);
					u?.type === "paragraph" || u?.type === "text" ? (u.raw += (u.raw.endsWith(`
`) ? "" : `
`) + a.raw, u.text += `
` + a.text, this.inlineQueue.at(-1).src = u.text) : t.push(a);
					continue;
				}
				if (a = this.tokenizer.fences(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				if (a = this.tokenizer.heading(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				if (a = this.tokenizer.hr(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				if (a = this.tokenizer.blockquote(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				if (a = this.tokenizer.list(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				if (a = this.tokenizer.html(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				if (a = this.tokenizer.def(e)) {
					e = e.substring(a.raw.length);
					let u = t.at(-1);
					u?.type === "paragraph" || u?.type === "text" ? (u.raw += (u.raw.endsWith(`
`) ? "" : `
`) + a.raw, u.text += `
` + a.raw, this.inlineQueue.at(-1).src = u.text) : (this.tokens.links[a.tag] || (this.tokens.links[a.tag] = {
						href: a.href,
						title: a.title
					}), t.push(a));
					continue;
				}
				if (a = this.tokenizer.table(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				if (a = this.tokenizer.lheading(e)) {
					e = e.substring(a.raw.length), t.push(a);
					continue;
				}
				let c = e;
				if (this.options.extensions?.startBlock) {
					let u = 1 / 0, g = e.slice(1), h;
					this.options.extensions.startBlock.forEach((p) => {
						h = p.call({ lexer: this }, g), typeof h == "number" && h >= 0 && (u = Math.min(u, h));
					}), u < 1 / 0 && u >= 0 && (c = e.substring(0, u + 1));
				}
				if (this.state.top && (a = this.tokenizer.paragraph(c))) {
					let u = t.at(-1);
					(n || u === o && i) && u?.type === "paragraph" ? (u.raw += (u.raw.endsWith(`
`) ? "" : `
`) + a.raw, u.text += `
` + a.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = u.text, o = u) : (t.push(a), o = a), n = c.length !== e.length, e = e.substring(a.raw.length);
					continue;
				}
				if (a = this.tokenizer.text(e)) {
					e = e.substring(a.raw.length);
					let u = t.at(-1);
					u?.type === "text" ? (u.raw += (u.raw.endsWith(`
`) ? "" : `
`) + a.raw, u.text += `
` + a.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = u.text) : t.push(a);
					continue;
				}
				if (e) {
					this.infiniteLoopError(e.charCodeAt(0));
					break;
				}
			}
			return this.state.top = !0, this.state.lastToken = r, t;
		}
		inline(e, t = []) {
			return this.inlineQueue.push({
				src: e,
				tokens: t
			}), t;
		}
		linkInText(e) {
			if (!e.includes("[")) return !1;
			let t = this.tokenizer.rules.inline.link;
			for (let n of e.matchAll(this.tokenizer.rules.inline.blockSkip)) if (t.test(n[0]) && e.charAt(n.index - 1) !== "!") return !0;
			for (let n of e.matchAll(this.tokenizer.rules.inline.reflinkSearch)) {
				let r = n[0], s = r.lastIndexOf("[");
				if (!(r.charAt(0) === "!" || !Object.hasOwn(this.tokens.links, U(r.slice(s + 1, -1)))) && !(s > 1 && this.linkInText(r.slice(1, s - 1)))) return !0;
			}
			return !1;
		}
		inlineTokens(e, t = []) {
			this.tokenizer.lexer = this;
			let n = this.state.linkParenPossible;
			this.state.linkParenPossible = e.includes(")");
			try {
				return this.#t(e, t);
			} finally {
				this.state.linkParenPossible = n;
			}
		}
		#t(e, t) {
			let n = e.includes("*") || e.includes("_") || e.includes("~"), r = n || this.options.hooks?.emStrongMask || this.tokenizer.emStrong !== $.prototype.emStrong || this.tokenizer.del !== $.prototype.del ? this.#r(e) : e;
			if (!n) return this.#e(e, r, t);
			Ze(this.tokenizer, r);
			try {
				return this.#e(e, r, t);
			} finally {
				je(this.tokenizer);
			}
		}
		#e(e, t, n) {
			let r = !1, s = "", o = 1 / 0;
			for (; e;) {
				if (e.length < o) o = e.length;
				else {
					this.infiniteLoopError(e.charCodeAt(0));
					break;
				}
				r || (s = ""), r = !1;
				let i;
				if (this.options.extensions?.inline?.some((u) => (i = u.call({ lexer: this }, e, n)) ? (e = e.substring(i.raw.length), n.push(i), !0) : !1)) continue;
				if (i = this.tokenizer.escape(e)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (i = this.tokenizer.tag(e)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (i = this.tokenizer.link(e)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (i = this.tokenizer.reflink(e, this.tokens.links)) {
					e = e.substring(i.raw.length);
					let u = n.at(-1);
					i.type === "text" && u?.type === "text" ? (u.raw += i.raw, u.text += i.text) : n.push(i);
					continue;
				}
				let a = e[0];
				if (a === "*" || a === "_") {
					let u = t.length - e.length;
					if (le(this.tokenizer, t, a) <= u) {
						let h = 1;
						for (; h < e.length && e.charCodeAt(h) === a.charCodeAt(0);) h++;
						let p = e.substring(0, h), x = n.at(-1);
						x?.type === "text" && !x.escaped ? (x.raw += p, x.text += p) : n.push({
							type: "text",
							raw: p,
							text: p,
							escaped: !1
						}), e = e.substring(h), s = a, r = !0;
						continue;
					}
				} else if (a === "~") {
					let u = t.length - e.length;
					if (ue(this.tokenizer, t) <= u) {
						let h = 1;
						for (; h < e.length && e.charCodeAt(h) === 126;) h++;
						let p = e.substring(0, h), x = n.at(-1);
						x?.type === "text" && !x.escaped ? (x.raw += p, x.text += p) : n.push({
							type: "text",
							raw: p,
							text: p,
							escaped: !1
						}), e = e.substring(h), s = a, r = !0;
						continue;
					}
				}
				if (i = this.tokenizer.emStrong(e, t, s)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (i = this.tokenizer.codespan(e)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (i = this.tokenizer.br(e)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (i = this.tokenizer.del(e, t, s)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (i = this.tokenizer.autolink(e)) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				if (!this.state.inLink && (i = this.tokenizer.url(e))) {
					e = e.substring(i.raw.length), n.push(i);
					continue;
				}
				let c = e;
				if (this.options.extensions?.startInline) {
					let u = 1 / 0, g = e.slice(1), h;
					this.options.extensions.startInline.forEach((p) => {
						h = p.call({ lexer: this }, g), typeof h == "number" && h >= 0 && (u = Math.min(u, h));
					}), u < 1 / 0 && u >= 0 && (c = e.substring(0, u + 1));
				}
				if (i = this.tokenizer.inlineText(c)) {
					e = e.substring(i.raw.length), i.raw.slice(-1) !== "_" && (s = i.raw.slice(-1)), r = !0;
					let u = n.at(-1);
					u?.type === "text" ? (u.raw += i.raw, u.text += i.text) : n.push(i);
					continue;
				}
				if (e) {
					this.infiniteLoopError(e.charCodeAt(0));
					break;
				}
			}
			return n;
		}
		#n(e) {
			let { blockSkip: t, tag: n, autolink: r } = this.tokenizer.rules.inline, s = "", o = 0, i;
			for (t.lastIndex = 0; i = t.exec(e);) {
				let a = i.index + (i[2] ? i[2].length : 0), c = i.index + i[0].length;
				if (e.charAt(a) === "<") {
					let u = e.slice(a), g = n.exec(u) || r.exec(u);
					if (!g) {
						t.lastIndex = a + 1;
						continue;
					}
					c = a + g[0].length, t.lastIndex = c;
				}
				s += e.slice(o, a) + "[" + "a".repeat(c - a - 2) + "]", o = c;
			}
			return s + e.slice(o);
		}
		#r(e) {
			let t = e;
			if (this.tokens.links && e.includes("[")) {
				let n = this.tokenizer.rules.inline.reflinkSearch, r = (s) => {
					let o = s.lastIndexOf("[");
					if (!Object.hasOwn(this.tokens.links, U(s.slice(o + 1, -1)))) return s;
					if (o > 1 && s.charAt(0) !== "!") {
						let i = s.slice(1, o - 1);
						if (this.linkInText(i)) return "[" + i.replace(n, r) + "][" + "a".repeat(s.length - o - 2) + "]";
					}
					return "[" + "a".repeat(s.length - 2) + "]";
				};
				t = t.replace(n, r);
			}
			return t = t.replace(this.tokenizer.rules.inline.anyPunctuationOutsideCode, (n, r, s) => s ? "+".repeat(n.length) : r ? r + n.slice(r.length, -r.length).replace(/`/g, "+") + r : n), t = this.#n(t), t = this.options.hooks?.emStrongMask?.call({ lexer: this }, t) ?? t, t;
		}
		infiniteLoopError(e) {
			let t = "Infinite loop on byte: " + e;
			if (this.options.silent) console.error(t);
			else throw new Error(t);
		}
	};
	function Qe(l) {
		return l.map((e) => e.type === "codespan" || e.type === "escape" ? {
			...e,
			text: y(e.text, !0)
		} : "tokens" in e && e.tokens ? {
			...e,
			tokens: Qe(e.tokens)
		} : e);
	}
	var E = class {
		options;
		parser;
		constructor(e) {
			this.options = e || _;
		}
		space(e) {
			return "";
		}
		code({ text: e, lang: t, escaped: n }) {
			let r = (t || "").match(T.notSpaceStart)?.[0], s = e ? e.replace(T.endingNewline, "") + `
` : "";
			return r ? "<pre><code class=\"language-" + y(r) + "\">" + (n ? s : y(s, !0)) + `</code></pre>
` : "<pre><code>" + (n ? s : y(s, !0)) + `</code></pre>
`;
		}
		blockquote({ tokens: e }) {
			return `<blockquote>
${this.parser.parse(e)}</blockquote>
`;
		}
		html({ text: e }) {
			return e;
		}
		def(e) {
			return "";
		}
		heading({ tokens: e, depth: t }) {
			return `<h${t}>${this.parser.parseInline(e)}</h${t}>
`;
		}
		hr(e) {
			return `<hr>
`;
		}
		list(e) {
			let t = e.ordered, n = e.start, r = "";
			for (let i = 0; i < e.items.length; i++) {
				let a = e.items[i];
				r += this.listitem(a);
			}
			let s = t ? "ol" : "ul", o = t && n !== 1 ? " start=\"" + n + "\"" : "";
			return "<" + s + o + `>
` + r + "</" + s + `>
`;
		}
		listitem(e) {
			return `<li>${this.parser.parse(e.tokens)}</li>
`;
		}
		checkbox({ checked: e }) {
			return "<input " + (e ? "checked=\"\" " : "") + "disabled=\"\" type=\"checkbox\"> ";
		}
		paragraph({ tokens: e }) {
			return `<p>${this.parser.parseInline(e)}</p>
`;
		}
		table(e) {
			let t = "", n = "";
			for (let s = 0; s < e.header.length; s++) n += this.tablecell(e.header[s]);
			t += this.tablerow({ text: n });
			let r = "";
			for (let s = 0; s < e.rows.length; s++) {
				let o = e.rows[s];
				n = "";
				for (let i = 0; i < o.length; i++) n += this.tablecell(o[i]);
				r += this.tablerow({ text: n });
			}
			return r && (r = `<tbody>${r}</tbody>`), `<table>
<thead>
` + t + `</thead>
` + r + `</table>
`;
		}
		tablerow({ text: e }) {
			return `<tr>
${e}</tr>
`;
		}
		tablecell(e) {
			let t = this.parser.parseInline(e.tokens), n = e.header ? "th" : "td";
			return (e.align ? `<${n} align="${e.align}">` : `<${n}>`) + t + `</${n}>
`;
		}
		strong({ tokens: e }) {
			return `<strong>${this.parser.parseInline(e)}</strong>`;
		}
		em({ tokens: e }) {
			return `<em>${this.parser.parseInline(e)}</em>`;
		}
		codespan({ text: e }) {
			return `<code>${y(e, !0)}</code>`;
		}
		br(e) {
			return "<br>";
		}
		del({ tokens: e }) {
			return `<del>${this.parser.parseInline(e)}</del>`;
		}
		link({ href: e, title: t, text: n, tokens: r, autolink: s }) {
			let o = s ? y(n, !0) : this.parser.parseInline(r), i = Re(e);
			if (i === null) return o;
			e = y(i, s);
			let a = "<a href=\"" + e + "\"";
			return t && (a += " title=\"" + y(t) + "\""), a += ">" + o + "</a>", a;
		}
		image({ href: e, title: t, text: n, tokens: r }) {
			r && (n = this.parser.parseInline(Qe(r), this.parser.textRenderer));
			let s = Re(e);
			if (s === null) return y(n);
			e = s;
			let o = `<img src="${y(e)}" alt="${y(n)}"`;
			return t && (o += ` title="${y(t)}"`), o += ">", o;
		}
		text(e) {
			return "tokens" in e && e.tokens ? this.parser.parseInline(e.tokens) : "escaped" in e && e.escaped ? e.text : y(e.text);
		}
	};
	var M = class {
		parser;
		strong({ text: e, tokens: t }) {
			return t ? this.parser.parseInline(t, this) : e;
		}
		em({ text: e, tokens: t }) {
			return t ? this.parser.parseInline(t, this) : e;
		}
		codespan({ text: e }) {
			return e;
		}
		del({ text: e, tokens: t }) {
			return t ? this.parser.parseInline(t, this) : e;
		}
		html({ text: e }) {
			return e;
		}
		text({ text: e }) {
			return e;
		}
		link({ text: e, tokens: t }) {
			return t ? this.parser.parseInline(t, this) : e;
		}
		image({ text: e, tokens: t }) {
			return t ? this.parser.parseInline(t, this) : e;
		}
		br() {
			return `
`;
		}
		checkbox({ raw: e }) {
			return e;
		}
	};
	var P = class l {
		options;
		renderer;
		textRenderer;
		constructor(e) {
			this.options = e || _, this.options.renderer = this.options.renderer || new E(), this.renderer = this.options.renderer, this.renderer.options = this.options, this.renderer.parser = this, this.textRenderer = new M(), this.textRenderer.parser = this;
		}
		static parse(e, t) {
			return new l(t).parse(e);
		}
		static parseInline(e, t) {
			return new l(t).parseInline(e);
		}
		parse(e) {
			this.renderer.parser = this;
			let t = "";
			for (let n = 0; n < e.length; n++) {
				let r = e[n], s = this.options.extensions?.renderers;
				if (s && Object.hasOwn(s, r.type) && s[r.type]) {
					let i = r, a = s[i.type].call({ parser: this }, i);
					if (a !== !1 || ![
						"space",
						"hr",
						"heading",
						"code",
						"table",
						"blockquote",
						"list",
						"checkbox",
						"html",
						"def",
						"paragraph",
						"text"
					].includes(i.type)) {
						t += a === !1 ? "" : a ?? "";
						continue;
					}
				}
				let o = r;
				switch (o.type) {
					case "space":
						t += this.renderer.space(o);
						break;
					case "hr":
						t += this.renderer.hr(o);
						break;
					case "heading":
						t += this.renderer.heading(o);
						break;
					case "code":
						t += this.renderer.code(o);
						break;
					case "table":
						t += this.renderer.table(o);
						break;
					case "blockquote":
						t += this.renderer.blockquote(o);
						break;
					case "list":
						t += this.renderer.list(o);
						break;
					case "checkbox":
						t += this.renderer.checkbox(o);
						break;
					case "html":
						t += this.renderer.html(o);
						break;
					case "def":
						t += this.renderer.def(o);
						break;
					case "paragraph":
						t += this.renderer.paragraph(o);
						break;
					case "text":
						t += this.renderer.text(o);
						break;
					default: {
						let i = "Token with \"" + o.type + "\" type was not found.";
						if (this.options.silent) return console.error(i), "";
						throw new Error(i);
					}
				}
			}
			return t;
		}
		parseInline(e, t = this.renderer) {
			this.renderer.parser = this;
			let n = "";
			for (let r = 0; r < e.length; r++) {
				let s = e[r], o = this.options.extensions?.renderers;
				if (o && Object.hasOwn(o, s.type) && o[s.type]) {
					let a = o[s.type].call({ parser: this }, s);
					if (a !== !1 || ![
						"escape",
						"html",
						"link",
						"image",
						"checkbox",
						"strong",
						"em",
						"codespan",
						"br",
						"del",
						"text"
					].includes(s.type)) {
						n += a === !1 ? "" : a ?? "";
						continue;
					}
				}
				let i = s;
				switch (i.type) {
					case "escape":
						n += t.text(i);
						break;
					case "html":
						n += t.html(i);
						break;
					case "link":
						n += t.link(i);
						break;
					case "image":
						n += t.image(i);
						break;
					case "checkbox":
						n += t.checkbox(i);
						break;
					case "strong":
						n += t.strong(i);
						break;
					case "em":
						n += t.em(i);
						break;
					case "codespan":
						n += t.codespan(i);
						break;
					case "br":
						n += t.br(i);
						break;
					case "del":
						n += t.del(i);
						break;
					case "text":
						n += t.text(i);
						break;
					default: {
						let a = "Token with \"" + i.type + "\" type was not found.";
						if (this.options.silent) return console.error(a), "";
						throw new Error(a);
					}
				}
			}
			return n;
		}
	};
	var z = class {
		options;
		block;
		constructor(e) {
			this.options = e || _;
		}
		static passThroughHooks = new Set([
			"preprocess",
			"postprocess",
			"processAllTokens",
			"emStrongMask"
		]);
		static passThroughHooksRespectAsync = new Set([
			"preprocess",
			"postprocess",
			"processAllTokens"
		]);
		preprocess(e) {
			return e;
		}
		postprocess(e) {
			return e;
		}
		processAllTokens(e) {
			return e;
		}
		emStrongMask(e) {
			return e;
		}
		provideLexer(e = this.block) {
			return e ? w.lex : w.lexInline;
		}
		provideParser(e = this.block) {
			return e ? P.parse : P.parseInline;
		}
	};
	function D(l, e) {
		if (Array.isArray(e)) for (let t = 0; t < e.length; t++) l.push(e[t]);
		else l.push(e);
	}
	var ne = class {
		defaults = G();
		options = this.setOptions;
		parse = this.parseMarkdown(!0);
		parseInline = this.parseMarkdown(!1);
		Parser = P;
		Renderer = E;
		TextRenderer = M;
		Lexer = w;
		Tokenizer = $;
		Hooks = z;
		constructor(...e) {
			this.use(...e);
		}
		walkTokens(e, t) {
			let n = [];
			for (let r of e) switch (D(n, t.call(this, r)), r.type) {
				case "table": {
					let s = r;
					for (let o of s.header) D(n, this.walkTokens(o.tokens, t));
					for (let o of s.rows) for (let i of o) D(n, this.walkTokens(i.tokens, t));
					break;
				}
				case "list": {
					let s = r;
					D(n, this.walkTokens(s.items, t));
					break;
				}
				default: {
					let s = r;
					this.defaults.extensions?.childTokens?.[s.type] ? this.defaults.extensions.childTokens[s.type].forEach((o) => {
						if (s[o]) {
							let i = s[o].flat(1 / 0);
							D(n, this.walkTokens(i, t));
						}
					}) : s.tokens && D(n, this.walkTokens(s.tokens, t));
				}
			}
			return n;
		}
		use(...e) {
			let t = this.defaults.extensions || {
				renderers: Object.create(null),
				childTokens: Object.create(null)
			};
			return e.forEach((n) => {
				let r = { ...n };
				if (r.async = this.defaults.async || r.async || !1, n.extensions && (n.extensions.forEach((s) => {
					if (!s.name) throw new Error("extension name required");
					if ("renderer" in s) {
						let o = t.renderers[s.name];
						o ? t.renderers[s.name] = function(...i) {
							let a = s.renderer.apply(this, i);
							return a === !1 && (a = o.apply(this, i)), a;
						} : t.renderers[s.name] = s.renderer;
					}
					if ("tokenizer" in s) {
						if (!s.level || s.level !== "block" && s.level !== "inline") throw new Error("extension level must be 'block' or 'inline'");
						let o = t[s.level];
						o ? o.unshift(s.tokenizer) : t[s.level] = [s.tokenizer], s.start && (s.level === "block" ? t.startBlock ? t.startBlock.push(s.start) : t.startBlock = [s.start] : s.level === "inline" && (t.startInline ? t.startInline.push(s.start) : t.startInline = [s.start]));
					}
					"childTokens" in s && s.childTokens && (t.childTokens[s.name] = s.childTokens);
				}), r.extensions = t), n.renderer) {
					let s = this.defaults.renderer || new E(this.defaults);
					for (let o in n.renderer) {
						if (!(o in s)) throw new Error(`renderer '${o}' does not exist`);
						if (["options", "parser"].includes(o)) continue;
						let i = o, a = n.renderer[i], c = s[i];
						s[i] = (...u) => {
							let g = a.apply(s, u);
							return g === !1 && (g = c.apply(s, u)), g === !1 ? "" : g ?? "";
						};
					}
					r.renderer = s;
				}
				if (n.tokenizer) {
					let s = this.defaults.tokenizer || new $(this.defaults);
					for (let o in n.tokenizer) {
						if (!(o in s)) throw new Error(`tokenizer '${o}' does not exist`);
						if ([
							"options",
							"rules",
							"lexer"
						].includes(o)) continue;
						let i = o, a = n.tokenizer[i], c = s[i];
						s[i] = (...u) => {
							let g = a.apply(s, u);
							return g === !1 && (g = c.apply(s, u)), g;
						};
					}
					r.tokenizer = s;
				}
				if (n.hooks) {
					let s = this.defaults.hooks || new z();
					for (let o in n.hooks) {
						if (!(o in s)) throw new Error(`hook '${o}' does not exist`);
						if (["options", "block"].includes(o)) continue;
						let i = o, a = n.hooks[i], c = s[i];
						z.passThroughHooks.has(o) ? s[i] = (u) => {
							if (s.options.async && z.passThroughHooksRespectAsync.has(o)) return (async () => {
								let h = await a.call(s, u);
								return c.call(s, h);
							})();
							let g = a.call(s, u);
							return c.call(s, g);
						} : s[i] = (...u) => {
							if (s.options.async) return (async () => {
								let h = await a.apply(s, u);
								return h === !1 && (h = await c.apply(s, u)), h;
							})();
							let g = a.apply(s, u);
							return g === !1 && (g = c.apply(s, u)), g;
						};
					}
					r.hooks = s;
				}
				if (n.walkTokens) {
					let s = this.defaults.walkTokens, o = n.walkTokens;
					r.walkTokens = function(i) {
						let a = [];
						return D(a, o.call(this, i)), s && D(a, s.call(this, i)), a;
					};
				}
				this.defaults = {
					...this.defaults,
					...r
				};
			}), this;
		}
		setOptions(e) {
			return this.defaults = {
				...this.defaults,
				...e
			}, this;
		}
		lexer(e, t) {
			return w.lex(e, t ?? this.defaults);
		}
		parser(e, t) {
			return P.parse(e, t ?? this.defaults);
		}
		parseMarkdown(e) {
			return (n, r) => {
				let s = { ...r }, o = {
					...this.defaults,
					...s
				}, i = this.onError(!!o.silent, !!o.async);
				if (this.defaults.async === !0 && s.async === !1) return i(new Error("marked(): The async option was set to true by an extension. Remove async: false from the parse options object to return a Promise."));
				if (typeof n > "u" || n === null) return i(new Error("marked(): input parameter is undefined or null"));
				if (typeof n != "string") return i(new Error("marked(): input parameter is of type " + Object.prototype.toString.call(n) + ", string expected"));
				if (o.hooks && (o.hooks.options = o, o.hooks.block = e), o.async) return (async () => {
					let a = o.hooks ? await o.hooks.preprocess(n) : n, u = await (o.hooks ? await o.hooks.provideLexer(e) : e ? w.lex : w.lexInline)(a, o), g = o.hooks ? await o.hooks.processAllTokens(u) : u;
					o.walkTokens && await Promise.all(this.walkTokens(g, o.walkTokens));
					let p = await (o.hooks ? await o.hooks.provideParser(e) : e ? P.parse : P.parseInline)(g, o);
					return o.hooks ? await o.hooks.postprocess(p) : p;
				})().catch(i);
				try {
					o.hooks && (n = o.hooks.preprocess(n));
					let c = (o.hooks ? o.hooks.provideLexer(e) : e ? w.lex : w.lexInline)(n, o);
					o.hooks && (c = o.hooks.processAllTokens(c)), o.walkTokens && this.walkTokens(c, o.walkTokens);
					let g = (o.hooks ? o.hooks.provideParser(e) : e ? P.parse : P.parseInline)(c, o);
					return o.hooks && (g = o.hooks.postprocess(g)), g;
				} catch (a) {
					return i(a);
				}
			};
		}
		onError(e, t) {
			return (n) => {
				if (n.message += `
Please report this to https://github.com/markedjs/marked.`, e) {
					let r = "<p>An error occurred:</p><pre>" + y(n.message + "", !0) + "</pre>";
					return t ? Promise.resolve(r) : r;
				}
				if (t) return Promise.reject(n);
				throw n;
			};
		}
	};
	var Z = new ne();
	function b(l, e) {
		return Z.parse(l, e);
	}
	b.options = b.setOptions = function(l) {
		return Z.setOptions(l), b.defaults = Z.defaults, pe(b.defaults), b;
	};
	b.getDefaults = G;
	b.defaults = _;
	function Yt(...l) {
		return Z.use(...l), b.defaults = Z.defaults, pe(b.defaults), b;
	}
	b.use = Yt;
	b.walkTokens = function(l, e) {
		return Z.walkTokens(l, e);
	};
	b.parseInline = Z.parseInline;
	b.Parser = P;
	b.parser = P.parse;
	b.Renderer = E;
	b.TextRenderer = M;
	b.Lexer = w;
	b.lexer = w.lex;
	b.Tokenizer = $;
	b.Hooks = z;
	b.parse = b;
	b.options;
	b.setOptions;
	b.walkTokens;
	b.parseInline;
	P.parse;
	w.lex;
	function _OverloadYield(e, d) {
		this.v = e, this.k = d;
	}
	function _arrayLikeToArray(r, a) {
		(null == a || a > r.length) && (a = r.length);
		for (var e = 0, n = Array(a); e < a; e++) n[e] = r[e];
		return n;
	}
	function _arrayWithHoles(r) {
		if (Array.isArray(r)) return r;
	}
	function _iterableToArrayLimit(r, l) {
		var t = null == r ? null : "undefined" != typeof Symbol && r[Symbol.iterator] || r["@@iterator"];
		if (null != t) {
			var e, n, i, u, a = [], f = !0, o = !1;
			try {
				if (i = (t = t.call(r)).next, 0 === l) {
					if (Object(t) !== t) return;
					f = !1;
				} else for (; !(f = (e = i.call(t)).done) && (a.push(e.value), a.length !== l); f = !0);
			} catch (r) {
				o = !0, n = r;
			} finally {
				try {
					if (!f && null != t.return && (u = t.return(), Object(u) !== u)) return;
				} finally {
					if (o) throw n;
				}
			}
			return a;
		}
	}
	function _nonIterableRest() {
		throw new TypeError("Invalid attempt to destructure non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.");
	}
	function _slicedToArray(r, e) {
		return _arrayWithHoles(r) || _iterableToArrayLimit(r, e) || _unsupportedIterableToArray(r, e) || _nonIterableRest();
	}
	function _unsupportedIterableToArray(r, a) {
		if (r) {
			if ("string" == typeof r) return _arrayLikeToArray(r, a);
			var t = {}.toString.call(r).slice(8, -1);
			return "Object" === t && r.constructor && (t = r.constructor.name), "Map" === t || "Set" === t ? Array.from(r) : "Arguments" === t || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(t) ? _arrayLikeToArray(r, a) : void 0;
		}
	}
	function AsyncGenerator(e) {
		var t, n;
		function resume(t, n) {
			try {
				var r = e[t](n), o = r.value, u = o instanceof _OverloadYield;
				Promise.resolve(u ? o.v : o).then(function(n) {
					if (u) {
						var i = "return" === t && o.k ? t : "next";
						if (!o.k || n.done) return resume(i, n);
						n = e[i](n).value;
					}
					settle(!!r.done, n);
				}, function(e) {
					resume("throw", e);
				});
			} catch (e) {
				settle(2, e);
			}
		}
		function settle(e, r) {
			2 === e ? t.reject(r) : t.resolve({
				value: r,
				done: e
			}), (t = t.next) ? resume(t.key, t.arg) : n = null;
		}
		this._invoke = function(e, r) {
			return new Promise(function(o, u) {
				var i = {
					key: e,
					arg: r,
					resolve: o,
					reject: u,
					next: null
				};
				n ? n = n.next = i : (t = n = i, resume(e, r));
			});
		}, "function" != typeof e.return && (this.return = void 0);
	}
	AsyncGenerator.prototype["function" == typeof Symbol && Symbol.asyncIterator || "@@asyncIterator"] = function() {
		return this;
	}, AsyncGenerator.prototype.next = function(e) {
		return this._invoke("next", e);
	}, AsyncGenerator.prototype.throw = function(e) {
		return this._invoke("throw", e);
	}, AsyncGenerator.prototype.return = function(e) {
		return this._invoke("return", e);
	};
	var entries = Object.entries;
	var objectKeys = Object.keys;
	var setPrototypeOf = Object.setPrototypeOf;
	var isFrozen = Object.isFrozen;
	var getPrototypeOf = Object.getPrototypeOf;
	var getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
	var freeze = Object.freeze;
	var seal = Object.seal;
	var create = Object.create;
	var _ref = typeof Reflect !== "undefined" && Reflect;
	var apply = _ref.apply;
	var construct = _ref.construct;
	if (!freeze) freeze = function freeze(x) {
		return x;
	};
	if (!seal) seal = function seal(x) {
		return x;
	};
	if (!apply) apply = function apply(func, thisArg) {
		for (var _len = arguments.length, args = new Array(_len > 2 ? _len - 2 : 0), _key = 2; _key < _len; _key++) args[_key - 2] = arguments[_key];
		return func.apply(thisArg, args);
	};
	if (!construct) construct = function construct(Func) {
		for (var _len2 = arguments.length, args = new Array(_len2 > 1 ? _len2 - 1 : 0), _key2 = 1; _key2 < _len2; _key2++) args[_key2 - 1] = arguments[_key2];
		return new Func(...args);
	};
	var arrayForEach = unapply(Array.prototype.forEach);
	var arrayLastIndexOf = unapply(Array.prototype.lastIndexOf);
	var arrayPop = unapply(Array.prototype.pop);
	var arrayPush = unapply(Array.prototype.push);
	var arraySlice = unapply(Array.prototype.slice);
	var arraySplice = unapply(Array.prototype.splice);
	var arrayIsArray = Array.isArray;
	var setCreate = unconstruct(Set);
	var setAdd = unapply(Set.prototype.add);
	var setHas = unapply(Set.prototype.has);
	var setDelete = unapply(Set.prototype.delete);
	var mapCreate = unconstruct(Map);
	var mapGet = unapply(Map.prototype.get);
	var mapSet = unapply(Map.prototype.set);
	var stringToLowerCase = unapply(String.prototype.toLowerCase);
	var stringToString = unapply(String.prototype.toString);
	var stringMatch = unapply(String.prototype.match);
	var stringReplace = unapply(String.prototype.replace);
	var stringIndexOf = unapply(String.prototype.indexOf);
	var stringTrim = unapply(String.prototype.trim);
	var numberToString = unapply(Number.prototype.toString);
	var booleanToString = unapply(Boolean.prototype.toString);
	var bigintToString = typeof BigInt === "undefined" ? null : unapply(BigInt.prototype.toString);
	var symbolToString = typeof Symbol === "undefined" ? null : unapply(Symbol.prototype.toString);
	var objectHasOwnProperty = unapply(Object.prototype.hasOwnProperty);
	var objectToString = unapply(Object.prototype.toString);
	var regExpTestRaw = RegExp.prototype.test;
	var regExpTest = function regExpTest(regExp, value) {
		if (regExp instanceof RegExp) regExp.lastIndex = 0;
		return apply(regExpTestRaw, regExp, [value]);
	};
	var typeErrorCreate = unconstruct(TypeError);
	function unapply(func) {
		return function(thisArg) {
			for (var _len3 = arguments.length, args = new Array(_len3 > 1 ? _len3 - 1 : 0), _key3 = 1; _key3 < _len3; _key3++) args[_key3 - 1] = arguments[_key3];
			return apply(func, thisArg, args);
		};
	}
	function unconstruct(Func) {
		return function() {
			for (var _len4 = arguments.length, args = new Array(_len4), _key4 = 0; _key4 < _len4; _key4++) args[_key4] = arguments[_key4];
			return construct(Func, args);
		};
	}
	function addToSet(set, array) {
		let transformCaseFunc = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : stringToLowerCase;
		if (setPrototypeOf) setPrototypeOf(set, null);
		if (!arrayIsArray(array)) return set;
		let l = array.length;
		while (l--) {
			let element = array[l];
			if (typeof element === "string") {
				const lcElement = transformCaseFunc(element);
				if (lcElement !== element) {
					if (!isFrozen(array)) array[l] = lcElement;
					element = lcElement;
				}
			}
			set[element] = true;
		}
		return set;
	}
	function cleanArray(array) {
		for (let index = 0; index < array.length; index++) if (!objectHasOwnProperty(array, index)) array[index] = null;
		return array;
	}
	function clone(object) {
		const newObject = create(null);
		for (const _ref2 of entries(object)) {
			var _ref3 = _slicedToArray(_ref2, 2);
			const property = _ref3[0];
			const value = _ref3[1];
			if (objectHasOwnProperty(object, property)) {
				if (arrayIsArray(value)) newObject[property] = cleanArray(value);
				else if (value && typeof value === "object" && value.constructor === Object) newObject[property] = clone(value);
				else newObject[property] = value;
			}
		}
		return newObject;
	}
	function cloneSet(set) {
		const newSet = create(null);
		const keys = objectKeys(set);
		let l = keys.length;
		while (l--) newSet[keys[l]] = set[keys[l]];
		return newSet;
	}
	function stringifyValue(value) {
		switch (typeof value) {
			case "string": return value;
			case "number": return numberToString(value);
			case "boolean": return booleanToString(value);
			case "bigint": return bigintToString ? bigintToString(value) : "0";
			case "symbol": return symbolToString ? symbolToString(value) : "Symbol()";
			case "undefined": return objectToString(value);
			case "function":
			case "object": {
				if (value === null) return objectToString(value);
				const valueAsRecord = value;
				const valueToString = lookupGetter(valueAsRecord, "toString");
				if (typeof valueToString === "function") {
					const stringified = valueToString(valueAsRecord);
					return typeof stringified === "string" ? stringified : objectToString(stringified);
				}
				return objectToString(value);
			}
			default: return objectToString(value);
		}
	}
	function lookupGetter(object, prop) {
		while (object !== null) {
			const desc = getOwnPropertyDescriptor(object, prop);
			if (desc) {
				if (desc.get) return unapply(desc.get);
				if (typeof desc.value === "function") return unapply(desc.value);
			}
			object = getPrototypeOf(object);
		}
		function fallbackValue() {
			return null;
		}
		return fallbackValue;
	}
	function lookupAccessor(object, prop) {
		while (object !== null) {
			const desc = getOwnPropertyDescriptor(object, prop);
			if (desc) return desc.get ? unapply(desc.get) : null;
			object = getPrototypeOf(object);
		}
		return null;
	}
	function isRegex(value) {
		if (!value) return false;
		try {
			regExpTest(value, "");
			return true;
		} catch (_unused) {
			return false;
		}
	}
	var html$1 = freeze([
		"a",
		"abbr",
		"acronym",
		"address",
		"area",
		"article",
		"aside",
		"audio",
		"b",
		"bdi",
		"bdo",
		"big",
		"blink",
		"blockquote",
		"body",
		"br",
		"button",
		"canvas",
		"caption",
		"center",
		"cite",
		"code",
		"col",
		"colgroup",
		"content",
		"data",
		"datalist",
		"dd",
		"decorator",
		"del",
		"details",
		"dfn",
		"dialog",
		"dir",
		"div",
		"dl",
		"dt",
		"element",
		"em",
		"fieldset",
		"figcaption",
		"figure",
		"font",
		"footer",
		"form",
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6",
		"head",
		"header",
		"hgroup",
		"hr",
		"html",
		"i",
		"img",
		"input",
		"ins",
		"kbd",
		"label",
		"legend",
		"li",
		"main",
		"map",
		"mark",
		"marquee",
		"menu",
		"menuitem",
		"meter",
		"nav",
		"nobr",
		"ol",
		"optgroup",
		"option",
		"output",
		"p",
		"picture",
		"pre",
		"progress",
		"q",
		"rp",
		"rt",
		"ruby",
		"s",
		"samp",
		"search",
		"section",
		"select",
		"shadow",
		"slot",
		"small",
		"source",
		"spacer",
		"span",
		"strike",
		"strong",
		"style",
		"sub",
		"summary",
		"sup",
		"table",
		"tbody",
		"td",
		"template",
		"textarea",
		"tfoot",
		"th",
		"thead",
		"time",
		"tr",
		"track",
		"tt",
		"u",
		"ul",
		"var",
		"video",
		"wbr"
	]);
	var svg$1 = freeze([
		"svg",
		"a",
		"altglyph",
		"altglyphdef",
		"altglyphitem",
		"animatecolor",
		"animatemotion",
		"animatetransform",
		"circle",
		"clippath",
		"defs",
		"desc",
		"ellipse",
		"filter",
		"font",
		"g",
		"glyph",
		"glyphref",
		"hkern",
		"image",
		"line",
		"lineargradient",
		"marker",
		"mask",
		"metadata",
		"mpath",
		"path",
		"pattern",
		"polygon",
		"polyline",
		"radialgradient",
		"rect",
		"stop",
		"style",
		"switch",
		"symbol",
		"text",
		"textpath",
		"title",
		"tref",
		"tspan",
		"view",
		"vkern"
	]);
	var svgFilters = freeze([
		"feBlend",
		"feColorMatrix",
		"feComponentTransfer",
		"feComposite",
		"feConvolveMatrix",
		"feDiffuseLighting",
		"feDisplacementMap",
		"feDistantLight",
		"feDropShadow",
		"feFlood",
		"feFuncA",
		"feFuncB",
		"feFuncG",
		"feFuncR",
		"feGaussianBlur",
		"feImage",
		"feMerge",
		"feMergeNode",
		"feMorphology",
		"feOffset",
		"fePointLight",
		"feSpecularLighting",
		"feSpotLight",
		"feTile",
		"feTurbulence"
	]);
	var svgDisallowed = freeze([
		"animate",
		"color-profile",
		"cursor",
		"discard",
		"font-face",
		"font-face-format",
		"font-face-name",
		"font-face-src",
		"font-face-uri",
		"foreignobject",
		"hatch",
		"hatchpath",
		"mesh",
		"meshgradient",
		"meshpatch",
		"meshrow",
		"missing-glyph",
		"script",
		"set",
		"solidcolor",
		"unknown",
		"use"
	]);
	var mathMl$1 = freeze([
		"math",
		"menclose",
		"merror",
		"mfenced",
		"mfrac",
		"mglyph",
		"mi",
		"mlabeledtr",
		"mmultiscripts",
		"mn",
		"mo",
		"mover",
		"mpadded",
		"mphantom",
		"mroot",
		"mrow",
		"ms",
		"mspace",
		"msqrt",
		"mstyle",
		"msub",
		"msup",
		"msubsup",
		"mtable",
		"mtd",
		"mtext",
		"mtr",
		"munder",
		"munderover",
		"mprescripts"
	]);
	var mathMlDisallowed = freeze([
		"maction",
		"maligngroup",
		"malignmark",
		"mlongdiv",
		"mscarries",
		"mscarry",
		"msgroup",
		"mstack",
		"msline",
		"msrow",
		"semantics",
		"annotation",
		"annotation-xml",
		"mprescripts",
		"none"
	]);
	var text = freeze(["#text"]);
	var html = freeze([
		"accept",
		"action",
		"align",
		"alt",
		"autocapitalize",
		"autocomplete",
		"autopictureinpicture",
		"autoplay",
		"background",
		"bgcolor",
		"border",
		"capture",
		"cellpadding",
		"cellspacing",
		"checked",
		"cite",
		"class",
		"clear",
		"color",
		"cols",
		"colspan",
		"command",
		"commandfor",
		"controls",
		"controlslist",
		"coords",
		"crossorigin",
		"datetime",
		"decoding",
		"default",
		"dir",
		"disabled",
		"disablepictureinpicture",
		"disableremoteplayback",
		"download",
		"draggable",
		"enctype",
		"enterkeyhint",
		"exportparts",
		"face",
		"for",
		"headers",
		"height",
		"hidden",
		"high",
		"href",
		"hreflang",
		"id",
		"inert",
		"inputmode",
		"integrity",
		"ismap",
		"kind",
		"label",
		"lang",
		"list",
		"loading",
		"loop",
		"low",
		"max",
		"maxlength",
		"media",
		"method",
		"min",
		"minlength",
		"multiple",
		"muted",
		"name",
		"nonce",
		"noshade",
		"novalidate",
		"nowrap",
		"open",
		"optimum",
		"part",
		"pattern",
		"placeholder",
		"playsinline",
		"popover",
		"popovertarget",
		"popovertargetaction",
		"poster",
		"preload",
		"pubdate",
		"radiogroup",
		"readonly",
		"rel",
		"required",
		"rev",
		"reversed",
		"role",
		"rows",
		"rowspan",
		"spellcheck",
		"scope",
		"selected",
		"shape",
		"size",
		"sizes",
		"slot",
		"span",
		"srclang",
		"start",
		"src",
		"srcset",
		"step",
		"style",
		"summary",
		"tabindex",
		"title",
		"translate",
		"type",
		"usemap",
		"valign",
		"value",
		"width",
		"wrap",
		"xmlns"
	]);
	var svg = freeze([
		"accent-height",
		"accumulate",
		"additive",
		"alignment-baseline",
		"amplitude",
		"ascent",
		"attributename",
		"attributetype",
		"azimuth",
		"basefrequency",
		"baseline-shift",
		"begin",
		"bias",
		"by",
		"class",
		"clip",
		"clippathunits",
		"clip-path",
		"clip-rule",
		"color",
		"color-interpolation",
		"color-interpolation-filters",
		"color-profile",
		"color-rendering",
		"cx",
		"cy",
		"d",
		"dx",
		"dy",
		"diffuseconstant",
		"direction",
		"display",
		"divisor",
		"dominant-baseline",
		"dur",
		"edgemode",
		"elevation",
		"end",
		"exponent",
		"fill",
		"fill-opacity",
		"fill-rule",
		"filter",
		"filterunits",
		"flood-color",
		"flood-opacity",
		"font-family",
		"font-size",
		"font-size-adjust",
		"font-stretch",
		"font-style",
		"font-variant",
		"font-weight",
		"fx",
		"fy",
		"g1",
		"g2",
		"glyph-name",
		"glyphref",
		"gradientunits",
		"gradienttransform",
		"height",
		"href",
		"id",
		"image-rendering",
		"in",
		"in2",
		"intercept",
		"k",
		"k1",
		"k2",
		"k3",
		"k4",
		"kerning",
		"keypoints",
		"keysplines",
		"keytimes",
		"lang",
		"lengthadjust",
		"letter-spacing",
		"kernelmatrix",
		"kernelunitlength",
		"lighting-color",
		"local",
		"marker-end",
		"marker-mid",
		"marker-start",
		"markerheight",
		"markerunits",
		"markerwidth",
		"maskcontentunits",
		"maskunits",
		"max",
		"mask",
		"mask-type",
		"media",
		"method",
		"mode",
		"min",
		"name",
		"numoctaves",
		"offset",
		"operator",
		"opacity",
		"order",
		"orient",
		"orientation",
		"origin",
		"overflow",
		"paint-order",
		"path",
		"pathlength",
		"patterncontentunits",
		"patterntransform",
		"patternunits",
		"pointer-events",
		"points",
		"preservealpha",
		"preserveaspectratio",
		"primitiveunits",
		"r",
		"rx",
		"ry",
		"radius",
		"refx",
		"refy",
		"repeatcount",
		"repeatdur",
		"restart",
		"result",
		"rotate",
		"scale",
		"seed",
		"shape-rendering",
		"slope",
		"specularconstant",
		"specularexponent",
		"spreadmethod",
		"startoffset",
		"stddeviation",
		"stitchtiles",
		"stop-color",
		"stop-opacity",
		"stroke-dasharray",
		"stroke-dashoffset",
		"stroke-linecap",
		"stroke-linejoin",
		"stroke-miterlimit",
		"stroke-opacity",
		"stroke",
		"stroke-width",
		"style",
		"surfacescale",
		"systemlanguage",
		"tabindex",
		"tablevalues",
		"targetx",
		"targety",
		"transform",
		"transform-origin",
		"text-anchor",
		"text-decoration",
		"text-orientation",
		"text-rendering",
		"textlength",
		"type",
		"u1",
		"u2",
		"unicode",
		"values",
		"vector-effect",
		"viewbox",
		"visibility",
		"version",
		"vert-adv-y",
		"vert-origin-x",
		"vert-origin-y",
		"width",
		"word-spacing",
		"wrap",
		"writing-mode",
		"xchannelselector",
		"ychannelselector",
		"x",
		"x1",
		"x2",
		"xmlns",
		"y",
		"y1",
		"y2",
		"z",
		"zoomandpan"
	]);
	var mathMl = freeze([
		"accent",
		"accentunder",
		"align",
		"bevelled",
		"close",
		"columnalign",
		"columnlines",
		"columnspacing",
		"columnspan",
		"denomalign",
		"depth",
		"dir",
		"display",
		"displaystyle",
		"encoding",
		"fence",
		"frame",
		"height",
		"href",
		"id",
		"largeop",
		"length",
		"linethickness",
		"lquote",
		"lspace",
		"mathbackground",
		"mathcolor",
		"mathsize",
		"mathvariant",
		"maxsize",
		"minsize",
		"movablelimits",
		"notation",
		"numalign",
		"open",
		"rowalign",
		"rowlines",
		"rowspacing",
		"rowspan",
		"rspace",
		"rquote",
		"scriptlevel",
		"scriptminsize",
		"scriptsizemultiplier",
		"selection",
		"separator",
		"separators",
		"stretchy",
		"subscriptshift",
		"supscriptshift",
		"symmetric",
		"voffset",
		"width",
		"xmlns"
	]);
	var xml = freeze([
		"xlink:href",
		"xml:id",
		"xlink:title",
		"xml:space",
		"xmlns:xlink"
	]);
	var MUSTACHE_EXPR = seal(/{{[\w\W]*|^[\w\W]*}}/g);
	var ERB_EXPR = seal(/<%[\w\W]*|^[\w\W]*%>/g);
	var TMPLIT_EXPR = seal(/\${[\w\W]*/g);
	var TMPL_MARKER = seal(/{{|}}|\${|<%|%>/);
	var NON_WHITESPACE = seal(/[^\t\n\f\r ]/);
	var NUL = seal(/\u0000/g);
	var DATA_ATTR = seal(/^data-[\-\w.\u00B7-\uFFFF]+$/);
	var ARIA_ATTR = seal(/^aria-[\-\w]+$/);
	var IS_ALLOWED_URI = seal(/^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i);
	var IS_SCRIPT_OR_DATA = seal(/^(?:\w+script|data):/i);
	var ATTR_WHITESPACE = seal(/[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/g);
	var DOCTYPE_NAME = seal(/^html$/i);
	var CUSTOM_ELEMENT = seal(/^[a-z][.\w]*(-[.\w]+)+$/i);
	var ELEMENT_MARKUP_PROBE = seal(/<[/\w!]/g);
	var COMMENT_MARKUP_PROBE = seal(/<[/\w]/g);
	var COMMENT_UNSAFE = seal(/<[/\w]|^-?>|--!?>|<!-$/g);
	var FALLBACK_TAG_CLOSE = seal(/<\/no(script|embed|frames)/i);
	var SELF_CLOSING_TAG = seal(/\/>/i);
	var ATTR_VALUE_BREAKOUT = seal(/((--!?|])>)|<\/(style|script|title|xmp|textarea|noscript|iframe|noembed|noframes)/i);
	var LEADING_WHITESPACE = seal(/^[\r\n\t ]+/);
	var NODE_TYPE = {
		element: 1,
		text: 3,
		processingInstruction: 7,
		comment: 8,
		document: 9,
		documentFragment: 11
	};
	var LITERAL_TEXT_ELEMENTS = freeze(addToSet({}, [
		"style",
		"script",
		"xmp",
		"iframe",
		"noembed",
		"noframes",
		"plaintext",
		"noscript"
	]));
	var ESCAPABLE_TEXT_ELEMENTS = freeze(addToSet({}, ["textarea", "title"]));
	var VOID_ELEMENTS = freeze(addToSet({}, [
		"area",
		"base",
		"basefont",
		"bgsound",
		"br",
		"col",
		"embed",
		"frame",
		"hr",
		"img",
		"input",
		"keygen",
		"link",
		"meta",
		"param",
		"source",
		"track",
		"wbr"
	]));
	var getGlobal = function getGlobal() {
		return typeof window === "undefined" ? null : window;
	};
	var _createTrustedTypesPolicy = function _createTrustedTypesPolicy(trustedTypes, purifyHostElement) {
		if (typeof trustedTypes !== "object" || typeof trustedTypes.createPolicy !== "function") return null;
		let suffix = null;
		const ATTR_NAME = "data-tt-policy-suffix";
		if (purifyHostElement && purifyHostElement.hasAttribute(ATTR_NAME)) suffix = purifyHostElement.getAttribute(ATTR_NAME);
		const policyName = "dompurify" + (suffix ? "#" + suffix : "");
		try {
			return trustedTypes.createPolicy(policyName, {
				createHTML(html) {
					return html;
				},
				createScriptURL(scriptUrl) {
					return scriptUrl;
				}
			});
		} catch (_) {
			console.warn("TrustedTypes policy " + policyName + " could not be created.");
			return null;
		}
	};
	var _createHooksMap = function _createHooksMap() {
		return {
			afterSanitizeAttributes: [],
			afterSanitizeElements: [],
			afterSanitizeShadowDOM: [],
			beforeSanitizeAttributes: [],
			beforeSanitizeElements: [],
			beforeSanitizeShadowDOM: [],
			uponSanitizeAttribute: [],
			uponSanitizeElement: [],
			uponSanitizeShadowNode: []
		};
	};
	var _resolveSetOption = function _resolveSetOption(cfg, key, fallback, options) {
		return objectHasOwnProperty(cfg, key) && arrayIsArray(cfg[key]) ? addToSet(options.base ? cloneSet(options.base) : {}, cfg[key], options.transform) : fallback;
	};
	var _resolveObjectOption = function _resolveObjectOption(cfg, key, fallback) {
		const value = objectHasOwnProperty(cfg, key) ? cfg[key] : void 0;
		return value && typeof value === "object" ? clone(value) : fallback;
	};
	function createDOMPurify() {
		let window = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : getGlobal();
		const DOMPurify = (root) => createDOMPurify(root);
		DOMPurify.version = "3.5.0";
		DOMPurify.removed = [];
		if (!window || !window.document || window.document.nodeType !== NODE_TYPE.document || !window.Element) {
			DOMPurify.isSupported = false;
			return DOMPurify;
		}
		let document = window.document;
		const originalDocument = document;
		const currentScript = originalDocument.currentScript;
		const HTMLTemplateElement = window.HTMLTemplateElement, Node = window.Node, Element = window.Element, NodeFilter = window.NodeFilter, DOMParser = window.DOMParser, trustedTypes = window.trustedTypes;
		const ElementPrototype = Element.prototype;
		const cloneNode = lookupGetter(ElementPrototype, "cloneNode");
		const remove = lookupGetter(ElementPrototype, "remove");
		const removeChild = lookupGetter(ElementPrototype, "removeChild");
		const removeAttributeNode = lookupGetter(ElementPrototype, "removeAttributeNode");
		const getNextSibling = lookupGetter(ElementPrototype, "nextSibling");
		const getChildNodes = lookupGetter(ElementPrototype, "childNodes");
		const getParentNode = lookupGetter(ElementPrototype, "parentNode");
		const getShadowRoot = lookupGetter(ElementPrototype, "shadowRoot");
		const getAttributes = lookupGetter(ElementPrototype, "attributes");
		const getNodeType = Node && Node.prototype ? lookupGetter(Node.prototype, "nodeType") : null;
		const getNodeName = Node && Node.prototype ? lookupGetter(Node.prototype, "nodeName") : null;
		const getOwnerDocument = Node && Node.prototype ? lookupGetter(Node.prototype, "ownerDocument") : null;
		const _readNodeType = function _readNodeType(node) {
			return getNodeType ? getNodeType(node) : node.nodeType;
		};
		const _readNodeName = function _readNodeName(node) {
			return getNodeName ? getNodeName(node) : node.nodeName;
		};
		const getNamespaceURI = lookupAccessor(ElementPrototype, "namespaceURI");
		const _readNamespaceURI = function _readNamespaceURI(element) {
			return getNamespaceURI ? getNamespaceURI(element) : element.namespaceURI;
		};
		const _readAttributes = function _readAttributes(node) {
			return _readNodeType(node) === NODE_TYPE.element ? getAttributes(node) : null;
		};
		if (typeof HTMLTemplateElement === "function") {
			const template = document.createElement("template");
			if (template.content && template.content.ownerDocument) document = template.content.ownerDocument;
		}
		let trustedTypesPolicy;
		let emptyHTML = "";
		let defaultTrustedTypesPolicy;
		let defaultTrustedTypesPolicyResolved = false;
		let IN_TRUSTED_TYPES_POLICY = 0;
		const _assertNotInTrustedTypesPolicy = function _assertNotInTrustedTypesPolicy() {
			if (IN_TRUSTED_TYPES_POLICY > 0) throw typeErrorCreate("A configured TRUSTED_TYPES_POLICY callback (createHTML or createScriptURL) must not call DOMPurify.sanitize, as that causes infinite recursion. Do not pass a policy whose callbacks wrap DOMPurify as TRUSTED_TYPES_POLICY; see the \"DOMPurify and Trusted Types\" section of the README.");
		};
		const _createTrustedHTML = function _createTrustedHTML(html) {
			_assertNotInTrustedTypesPolicy();
			IN_TRUSTED_TYPES_POLICY++;
			try {
				return trustedTypesPolicy.createHTML(html);
			} finally {
				IN_TRUSTED_TYPES_POLICY--;
			}
		};
		const _signOutput = function _signOutput(html) {
			return trustedTypesPolicy && RETURN_TRUSTED_TYPE ? _createTrustedHTML(html) : html;
		};
		const _createTrustedScriptURL = function _createTrustedScriptURL(scriptUrl) {
			_assertNotInTrustedTypesPolicy();
			IN_TRUSTED_TYPES_POLICY++;
			try {
				return trustedTypesPolicy.createScriptURL(scriptUrl);
			} finally {
				IN_TRUSTED_TYPES_POLICY--;
			}
		};
		const _getDefaultTrustedTypesPolicy = function _getDefaultTrustedTypesPolicy() {
			if (!defaultTrustedTypesPolicyResolved) {
				defaultTrustedTypesPolicy = _createTrustedTypesPolicy(trustedTypes, currentScript);
				defaultTrustedTypesPolicyResolved = true;
			}
			return defaultTrustedTypesPolicy;
		};
		const _document = document, implementation = _document.implementation, createNodeIterator = _document.createNodeIterator, createDocumentFragment = _document.createDocumentFragment, getElementsByTagName = _document.getElementsByTagName;
		const importNode = originalDocument.importNode;
		let hooks = _createHooksMap();
		DOMPurify.isSupported = typeof entries === "function" && typeof getParentNode === "function" && implementation && implementation.createHTMLDocument !== void 0;
		const MUSTACHE_EXPR$1 = MUSTACHE_EXPR, ERB_EXPR$1 = ERB_EXPR, TMPLIT_EXPR$1 = TMPLIT_EXPR, DATA_ATTR$1 = DATA_ATTR, ARIA_ATTR$1 = ARIA_ATTR, IS_SCRIPT_OR_DATA$1 = IS_SCRIPT_OR_DATA, ATTR_WHITESPACE$1 = ATTR_WHITESPACE, CUSTOM_ELEMENT$1 = CUSTOM_ELEMENT;
		let IS_ALLOWED_URI$1 = IS_ALLOWED_URI;
		let ALLOWED_TAGS = null;
		const DEFAULT_ALLOWED_TAGS = addToSet({}, [
			...html$1,
			...svg$1,
			...svgFilters,
			...mathMl$1,
			...text
		]);
		let ALLOWED_ATTR = null;
		const DEFAULT_ALLOWED_ATTR = addToSet({}, [
			...html,
			...svg,
			...mathMl,
			...xml
		]);
		let CUSTOM_ELEMENT_HANDLING = null;
		let FORBID_TAGS = null;
		let FORBID_ATTR = null;
		const EXTRA_ELEMENT_HANDLING = Object.seal(create(null, {
			tagCheck: {
				writable: true,
				configurable: false,
				enumerable: true,
				value: null
			},
			attributeCheck: {
				writable: true,
				configurable: false,
				enumerable: true,
				value: null
			}
		}));
		let ALLOW_ARIA_ATTR = true;
		let ALLOW_DATA_ATTR = true;
		let ALLOW_UNKNOWN_PROTOCOLS = false;
		let ALLOW_SELF_CLOSE_IN_ATTR = true;
		let SAFE_FOR_TEMPLATES = false;
		let SAFE_FOR_XML = true;
		let WHOLE_DOCUMENT = false;
		let SET_CONFIG = false;
		let SET_CONFIG_ALLOWED_TAGS = null;
		let SET_CONFIG_ALLOWED_ATTR = null;
		let FORCE_BODY = false;
		let RETURN_DOM = false;
		let RETURN_DOM_FRAGMENT = false;
		let RETURN_TRUSTED_TYPE = false;
		let SANITIZE_DOM = true;
		let SANITIZE_NAMED_PROPS = false;
		const SANITIZE_NAMED_PROPS_PREFIX = "user-content-";
		let KEEP_CONTENT = true;
		let IN_PLACE = false;
		let IN_PLACE_VISITED = null;
		let IN_PLACE_RETURNS = null;
		let USE_PROFILES = false;
		let FORBID_CONTENTS = null;
		const DEFAULT_FORBID_CONTENTS = addToSet({}, [
			"annotation-xml",
			"audio",
			"colgroup",
			"desc",
			"foreignobject",
			"head",
			"iframe",
			"math",
			"mi",
			"mn",
			"mo",
			"ms",
			"mtext",
			"noembed",
			"noframes",
			"noscript",
			"plaintext",
			"script",
			"selectedcontent",
			"style",
			"svg",
			"template",
			"thead",
			"title",
			"video",
			"xmp"
		]);
		let DATA_URI_TAGS = null;
		const DEFAULT_DATA_URI_TAGS = addToSet({}, [
			"audio",
			"video",
			"img",
			"source",
			"image",
			"track"
		]);
		let URI_SAFE_ATTRIBUTES = null;
		const DEFAULT_URI_SAFE_ATTRIBUTES = addToSet({}, [
			"alt",
			"class",
			"for",
			"id",
			"label",
			"name",
			"pattern",
			"placeholder",
			"role",
			"summary",
			"title",
			"value",
			"style",
			"xmlns"
		]);
		const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
		const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
		const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
		let NAMESPACE = HTML_NAMESPACE;
		let IS_EMPTY_INPUT = false;
		let ALLOWED_NAMESPACES = null;
		const DEFAULT_ALLOWED_NAMESPACES = addToSet({}, [
			MATHML_NAMESPACE,
			SVG_NAMESPACE,
			HTML_NAMESPACE
		], stringToString);
		const DEFAULT_MATHML_TEXT_INTEGRATION_POINTS = freeze(addToSet({}, [
			"mi",
			"mo",
			"mn",
			"ms",
			"mtext"
		]));
		let MATHML_TEXT_INTEGRATION_POINTS = null;
		const DEFAULT_HTML_INTEGRATION_POINTS = freeze(addToSet({}, ["annotation-xml"]));
		let HTML_INTEGRATION_POINTS = null;
		const DEFAULT_CUSTOM_ELEMENT_HANDLING = freeze(create(null));
		const COMMON_SVG_AND_HTML_ELEMENTS = addToSet({}, [
			"title",
			"style",
			"font",
			"a",
			"script"
		]);
		let PARSER_MEDIA_TYPE = null;
		const SUPPORTED_PARSER_MEDIA_TYPES = ["application/xhtml+xml", "text/html"];
		const DEFAULT_PARSER_MEDIA_TYPE = "text/html";
		let transformCaseFunc = null;
		let CONFIG = null;
		let ACTIVE_CONFIG = null;
		const formElement = document.createElement("form");
		const isRegexOrFunction = function isRegexOrFunction(testValue) {
			return testValue instanceof RegExp || testValue instanceof Function;
		};
		const _parseConfig = function _parseConfig() {
			let cfg = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : {};
			if (!cfg || typeof cfg !== "object") cfg = {};
			cfg = clone(cfg);
			PARSER_MEDIA_TYPE = SUPPORTED_PARSER_MEDIA_TYPES.indexOf(cfg.PARSER_MEDIA_TYPE) === -1 ? DEFAULT_PARSER_MEDIA_TYPE : cfg.PARSER_MEDIA_TYPE;
			transformCaseFunc = PARSER_MEDIA_TYPE === "application/xhtml+xml" ? stringToString : stringToLowerCase;
			ALLOWED_TAGS = _resolveSetOption(cfg, "ALLOWED_TAGS", DEFAULT_ALLOWED_TAGS, { transform: transformCaseFunc });
			ALLOWED_ATTR = _resolveSetOption(cfg, "ALLOWED_ATTR", DEFAULT_ALLOWED_ATTR, { transform: transformCaseFunc });
			ALLOWED_NAMESPACES = _resolveSetOption(cfg, "ALLOWED_NAMESPACES", DEFAULT_ALLOWED_NAMESPACES, { transform: stringToString });
			URI_SAFE_ATTRIBUTES = _resolveSetOption(cfg, "ADD_URI_SAFE_ATTR", DEFAULT_URI_SAFE_ATTRIBUTES, {
				transform: transformCaseFunc,
				base: DEFAULT_URI_SAFE_ATTRIBUTES
			});
			DATA_URI_TAGS = _resolveSetOption(cfg, "ADD_DATA_URI_TAGS", DEFAULT_DATA_URI_TAGS, {
				transform: transformCaseFunc,
				base: DEFAULT_DATA_URI_TAGS
			});
			FORBID_CONTENTS = _resolveSetOption(cfg, "FORBID_CONTENTS", DEFAULT_FORBID_CONTENTS, { transform: transformCaseFunc });
			FORBID_TAGS = _resolveSetOption(cfg, "FORBID_TAGS", create(null), { transform: transformCaseFunc });
			FORBID_ATTR = _resolveSetOption(cfg, "FORBID_ATTR", create(null), { transform: transformCaseFunc });
			USE_PROFILES = objectHasOwnProperty(cfg, "USE_PROFILES") ? cfg.USE_PROFILES && typeof cfg.USE_PROFILES === "object" ? clone(cfg.USE_PROFILES) : cfg.USE_PROFILES : false;
			ALLOW_ARIA_ATTR = cfg.ALLOW_ARIA_ATTR !== false;
			ALLOW_DATA_ATTR = cfg.ALLOW_DATA_ATTR !== false;
			ALLOW_UNKNOWN_PROTOCOLS = cfg.ALLOW_UNKNOWN_PROTOCOLS || false;
			ALLOW_SELF_CLOSE_IN_ATTR = cfg.ALLOW_SELF_CLOSE_IN_ATTR !== false;
			SAFE_FOR_TEMPLATES = cfg.SAFE_FOR_TEMPLATES || false;
			SAFE_FOR_XML = cfg.SAFE_FOR_XML !== false;
			WHOLE_DOCUMENT = cfg.WHOLE_DOCUMENT || false;
			RETURN_DOM = cfg.RETURN_DOM || false;
			RETURN_DOM_FRAGMENT = cfg.RETURN_DOM_FRAGMENT || false;
			RETURN_TRUSTED_TYPE = cfg.RETURN_TRUSTED_TYPE || false;
			FORCE_BODY = cfg.FORCE_BODY || false;
			SANITIZE_DOM = cfg.SANITIZE_DOM !== false;
			SANITIZE_NAMED_PROPS = cfg.SANITIZE_NAMED_PROPS || false;
			KEEP_CONTENT = cfg.KEEP_CONTENT !== false;
			IN_PLACE = cfg.IN_PLACE || false;
			IS_ALLOWED_URI$1 = isRegex(cfg.ALLOWED_URI_REGEXP) ? cfg.ALLOWED_URI_REGEXP : IS_ALLOWED_URI;
			NAMESPACE = typeof cfg.NAMESPACE === "string" ? cfg.NAMESPACE : HTML_NAMESPACE;
			MATHML_TEXT_INTEGRATION_POINTS = _resolveObjectOption(cfg, "MATHML_TEXT_INTEGRATION_POINTS", DEFAULT_MATHML_TEXT_INTEGRATION_POINTS);
			HTML_INTEGRATION_POINTS = _resolveObjectOption(cfg, "HTML_INTEGRATION_POINTS", DEFAULT_HTML_INTEGRATION_POINTS);
			const customElementHandling = _resolveObjectOption(cfg, "CUSTOM_ELEMENT_HANDLING", DEFAULT_CUSTOM_ELEMENT_HANDLING);
			CUSTOM_ELEMENT_HANDLING = create(null);
			if (objectHasOwnProperty(customElementHandling, "tagNameCheck") && isRegexOrFunction(customElementHandling.tagNameCheck)) CUSTOM_ELEMENT_HANDLING.tagNameCheck = customElementHandling.tagNameCheck;
			if (objectHasOwnProperty(customElementHandling, "attributeNameCheck") && isRegexOrFunction(customElementHandling.attributeNameCheck)) CUSTOM_ELEMENT_HANDLING.attributeNameCheck = customElementHandling.attributeNameCheck;
			if (objectHasOwnProperty(customElementHandling, "allowCustomizedBuiltInElements") && typeof customElementHandling.allowCustomizedBuiltInElements === "boolean") CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements = customElementHandling.allowCustomizedBuiltInElements;
			seal(CUSTOM_ELEMENT_HANDLING);
			if (SAFE_FOR_TEMPLATES) ALLOW_DATA_ATTR = false;
			if (RETURN_DOM_FRAGMENT) RETURN_DOM = true;
			if (USE_PROFILES) {
				if ((objectHasOwnProperty(cfg, "ALLOWED_TAGS") || objectHasOwnProperty(cfg, "ALLOWED_ATTR")) && typeof console !== "undefined" && typeof console.warn === "function") console.warn("DOMPurify: USE_PROFILES overrides ALLOWED_TAGS and ALLOWED_ATTR. Do not use these options together.");
				ALLOWED_TAGS = addToSet({}, text);
				ALLOWED_ATTR = create(null);
				if (USE_PROFILES.html === true) {
					addToSet(ALLOWED_TAGS, html$1);
					addToSet(ALLOWED_ATTR, html);
				}
				if (USE_PROFILES.svg === true) {
					addToSet(ALLOWED_TAGS, svg$1);
					addToSet(ALLOWED_ATTR, svg);
					addToSet(ALLOWED_ATTR, xml);
				}
				if (USE_PROFILES.svgFilters === true) {
					addToSet(ALLOWED_TAGS, svgFilters);
					addToSet(ALLOWED_ATTR, svg);
					addToSet(ALLOWED_ATTR, xml);
				}
				if (USE_PROFILES.mathMl === true) {
					addToSet(ALLOWED_TAGS, mathMl$1);
					addToSet(ALLOWED_ATTR, mathMl);
					addToSet(ALLOWED_ATTR, xml);
				}
			}
			EXTRA_ELEMENT_HANDLING.tagCheck = null;
			EXTRA_ELEMENT_HANDLING.attributeCheck = null;
			if (objectHasOwnProperty(cfg, "ADD_TAGS")) {
				if (typeof cfg.ADD_TAGS === "function") EXTRA_ELEMENT_HANDLING.tagCheck = cfg.ADD_TAGS;
				else if (arrayIsArray(cfg.ADD_TAGS)) {
					if (ALLOWED_TAGS === DEFAULT_ALLOWED_TAGS) ALLOWED_TAGS = cloneSet(ALLOWED_TAGS);
					addToSet(ALLOWED_TAGS, cfg.ADD_TAGS, transformCaseFunc);
				}
			}
			if (objectHasOwnProperty(cfg, "ADD_ATTR")) {
				if (typeof cfg.ADD_ATTR === "function") EXTRA_ELEMENT_HANDLING.attributeCheck = cfg.ADD_ATTR;
				else if (arrayIsArray(cfg.ADD_ATTR)) {
					if (ALLOWED_ATTR === DEFAULT_ALLOWED_ATTR) ALLOWED_ATTR = cloneSet(ALLOWED_ATTR);
					addToSet(ALLOWED_ATTR, cfg.ADD_ATTR, transformCaseFunc);
				}
			}
			if (objectHasOwnProperty(cfg, "ADD_FORBID_CONTENTS") && arrayIsArray(cfg.ADD_FORBID_CONTENTS)) {
				if (FORBID_CONTENTS === DEFAULT_FORBID_CONTENTS) FORBID_CONTENTS = cloneSet(FORBID_CONTENTS);
				addToSet(FORBID_CONTENTS, cfg.ADD_FORBID_CONTENTS, transformCaseFunc);
			}
			if (KEEP_CONTENT) ALLOWED_TAGS["#text"] = true;
			if (WHOLE_DOCUMENT) addToSet(ALLOWED_TAGS, [
				"html",
				"head",
				"body"
			]);
			if (ALLOWED_TAGS.table) {
				ALLOWED_TAGS.tbody = true;
				delete FORBID_TAGS.tbody;
			}
			if (cfg.TRUSTED_TYPES_POLICY) {
				if (typeof cfg.TRUSTED_TYPES_POLICY.createHTML !== "function") throw typeErrorCreate("TRUSTED_TYPES_POLICY configuration option must provide a \"createHTML\" hook.");
				if (typeof cfg.TRUSTED_TYPES_POLICY.createScriptURL !== "function") throw typeErrorCreate("TRUSTED_TYPES_POLICY configuration option must provide a \"createScriptURL\" hook.");
				const previousTrustedTypesPolicy = trustedTypesPolicy;
				trustedTypesPolicy = cfg.TRUSTED_TYPES_POLICY;
				try {
					emptyHTML = _createTrustedHTML("");
				} catch (error) {
					trustedTypesPolicy = previousTrustedTypesPolicy;
					throw error;
				}
			} else if (cfg.TRUSTED_TYPES_POLICY === null) {
				trustedTypesPolicy = void 0;
				emptyHTML = "";
			} else {
				if (trustedTypesPolicy === void 0) trustedTypesPolicy = _getDefaultTrustedTypesPolicy();
				if (trustedTypesPolicy && typeof emptyHTML === "string") emptyHTML = _createTrustedHTML("");
			}
			CONFIG = freeze(cfg);
		};
		const ALL_SVG_TAGS = addToSet({}, [
			...svg$1,
			...svgFilters,
			...svgDisallowed
		]);
		const ALL_MATHML_TAGS = addToSet({}, [...mathMl$1, ...mathMlDisallowed]);
		const _checkSvgNamespace = function _checkSvgNamespace(tagName, parentNamespace, parentTagName) {
			if (parentNamespace === HTML_NAMESPACE) return tagName === "svg";
			if (parentNamespace === MATHML_NAMESPACE) return tagName === "svg" && (parentTagName === "annotation-xml" || MATHML_TEXT_INTEGRATION_POINTS[parentTagName]);
			return Boolean(ALL_SVG_TAGS[tagName]);
		};
		const _checkMathMlNamespace = function _checkMathMlNamespace(tagName, parentNamespace, parentTagName) {
			if (parentNamespace === HTML_NAMESPACE) return tagName === "math";
			if (parentNamespace === SVG_NAMESPACE) return tagName === "math" && HTML_INTEGRATION_POINTS[parentTagName];
			return Boolean(ALL_MATHML_TAGS[tagName]);
		};
		const _checkHtmlNamespace = function _checkHtmlNamespace(tagName, parentNamespace, parentTagName) {
			if (parentNamespace === SVG_NAMESPACE && !HTML_INTEGRATION_POINTS[parentTagName]) return false;
			if (parentNamespace === MATHML_NAMESPACE && !MATHML_TEXT_INTEGRATION_POINTS[parentTagName]) return false;
			return !ALL_MATHML_TAGS[tagName] && (COMMON_SVG_AND_HTML_ELEMENTS[tagName] || !ALL_SVG_TAGS[tagName]);
		};
		const _checkValidNamespace = function _checkValidNamespace(element) {
			const elementNamespace = _readNamespaceURI(element);
			const tagName = stringToLowerCase(_readNodeName(element));
			const parentNode = getParentNode(element);
			let parentNamespace = NAMESPACE;
			let parentTagName = "template";
			if (parentNode && _readNodeType(parentNode) === NODE_TYPE.element) {
				parentNamespace = _readNamespaceURI(parentNode);
				parentTagName = stringToLowerCase(_readNodeName(parentNode));
			}
			if (!ALLOWED_NAMESPACES[elementNamespace]) return false;
			if (elementNamespace === SVG_NAMESPACE) return _checkSvgNamespace(tagName, parentNamespace, parentTagName);
			if (elementNamespace === MATHML_NAMESPACE) return _checkMathMlNamespace(tagName, parentNamespace, parentTagName);
			if (elementNamespace === HTML_NAMESPACE) return _checkHtmlNamespace(tagName, parentNamespace, parentTagName);
			return PARSER_MEDIA_TYPE === "application/xhtml+xml";
		};
		const _forceRemove = function _forceRemove(node) {
			arrayPush(DOMPurify.removed, { element: node });
			_unmarkVisited(node);
			try {
				getParentNode(node).removeChild(node);
			} catch (_) {
				remove(node);
				if (!getParentNode(node)) throw typeErrorCreate("a node selected for removal could not be detached from its tree and cannot be safely returned; refusing to sanitize in place");
			}
		};
		const _stripAttributeNode = function _stripAttributeNode(element, attribute, name) {
			try {
				removeAttributeNode(element, attribute);
			} catch (_) {
				try {
					element.removeAttribute(name);
				} catch (_) {}
			}
		};
		const _neutralizeRoot = function _neutralizeRoot(root) {
			_neutralizeSubtree(root);
			const childNodes = getChildNodes(root);
			if (childNodes) arrayForEach(arraySlice(childNodes), (child) => {
				try {
					removeChild(root, child);
				} catch (_) {}
			});
			if (_readNodeType(root) === NODE_TYPE.element) _stripAttributes(root, false);
		};
		const _removeAttribute = function _removeAttribute(name, element, attr) {
			if (!attr) try {
				attr = element.getAttributeNode(name);
			} catch (_) {
				attr = null;
			}
			arrayPush(DOMPurify.removed, {
				attribute: attr || null,
				from: element
			});
			if (attr) _stripAttributeNode(element, attr, name);
			else try {
				element.removeAttribute(name);
			} catch (_) {}
			if (name === "is") {
				if (RETURN_DOM || RETURN_DOM_FRAGMENT) try {
					_forceRemove(element);
				} catch (_) {}
				else try {
					element.setAttribute(name, "");
				} catch (_) {}
			}
		};
		const _stripAttributes = function _stripAttributes(element, keepAllowed) {
			const attributes = getAttributes(element);
			if (!attributes) return;
			for (let i = attributes.length - 1; i >= 0; --i) {
				const attribute = attributes[i];
				const name = attribute && attribute.name;
				if (typeof name === "string" && !(keepAllowed && ALLOWED_ATTR[transformCaseFunc(name)])) _stripAttributeNode(element, attribute, name);
			}
		};
		const _walkTree = function _walkTree(root, visit) {
			let intoShadow = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : false;
			const stack = [root];
			while (stack.length > 0) {
				const node = stack.pop();
				if (visit(node) === false) continue;
				if (intoShadow && _readNodeType(node) === NODE_TYPE.element) {
					const shadowRoot = getShadowRoot(node);
					if (_isDocumentFragment(shadowRoot)) stack.push(shadowRoot);
				}
				const childNodes = getChildNodes(node);
				if (childNodes) for (let i = childNodes.length - 1; i >= 0; --i) stack.push(childNodes[i]);
			}
		};
		const _neutralizeSubtree = function _neutralizeSubtree(root) {
			_walkTree(root, (node) => {
				if (_readNodeType(node) === NODE_TYPE.element) _stripAttributes(node, true);
			});
		};
		const _collectLiveNodes = function _collectLiveNodes(root) {
			const nodes = [];
			_walkTree(root, (node) => {
				nodes.push(node);
			}, true);
			return nodes;
		};
		const _neutralizeEscapedElements = function _neutralizeEscapedElements(root, before) {
			const reachable = setCreate();
			arrayForEach(_collectLiveNodes(root), (node) => {
				if (_readNodeType(node) === NODE_TYPE.element) setAdd(reachable, node);
			});
			arrayForEach(before, (node) => {
				if (_readNodeType(node) === NODE_TYPE.element && !setHas(reachable, node)) _stripAttributes(node, true);
			});
		};
		const _neutralizeDiscarded = function _neutralizeDiscarded(root, before) {
			let rootRemoved = false;
			arrayForEach(DOMPurify.removed, (entry) => {
				if (entry.element) {
					rootRemoved = rootRemoved || entry.element === root;
					_neutralizeSubtree(entry.element);
				}
			});
			_neutralizeEscapedElements(root, before);
			return rootRemoved;
		};
		const _failClosed = function _failClosed(root, before) {
			_neutralizeRoot(root);
			_neutralizeDiscarded(root, before);
		};
		const MAX_UNVISITED_ROUNDS = 8;
		const _sanitizeUnvisitedNodes = function _sanitizeUnvisitedNodes(root, before) {
			const visited = IN_PLACE_VISITED;
			let original = null;
			const getOriginal = () => {
				if (!original) {
					original = setCreate();
					arrayForEach(before, (beforeNode) => {
						setAdd(original, beforeNode);
					});
				}
				return original;
			};
			for (let round = 0;; round++) {
				const live = _collectLiveNodes(root);
				const containers = [root];
				let pending = false;
				arrayForEach(live, (node) => {
					if (_readNodeType(node) === NODE_TYPE.documentFragment) arrayPush(containers, node);
					else if (!pending && !setHas(visited, node)) pending = setHas(getOriginal(), node);
				});
				if (!pending) return;
				if (round >= MAX_UNVISITED_ROUNDS) throw typeErrorCreate("the tree kept changing during in-place sanitization; refusing to return it");
				arrayForEach(containers, (container, index) => {
					_sanitizeUnvisitedIn(container, index > 0, root, getOriginal());
				});
			}
		};
		const _sanitizeUnvisitedIn = function _sanitizeUnvisitedIn(container, inShadow, root, original) {
			const iterator = _createNodeIterator(container);
			let node;
			while (node = iterator.nextNode()) {
				if (!setHas(original, node) || setHas(IN_PLACE_VISITED, node)) continue;
				if (inShadow) _executeHooks(hooks.uponSanitizeShadowNode, node, null);
				_sanitizeNode(node, root);
			}
		};
		const _markVisited = function _markVisited(node) {
			if (!IN_PLACE_VISITED) return;
			setAdd(IN_PLACE_VISITED, node);
			const returns = mapGet(IN_PLACE_RETURNS, node);
			if (returns === void 0) return;
			if (returns >= MAX_UNVISITED_ROUNDS) throw typeErrorCreate("the tree kept changing during in-place sanitization; refusing to return it");
			mapSet(IN_PLACE_RETURNS, node, returns + 1);
		};
		const _unmarkVisited = function _unmarkVisited(node) {
			if (!IN_PLACE_VISITED) return;
			setDelete(IN_PLACE_VISITED, node);
			if (mapGet(IN_PLACE_RETURNS, node) === void 0) mapSet(IN_PLACE_RETURNS, node, 0);
		};
		const _isPatchLinkageAttribute = function _isPatchLinkageAttribute(lcName, lcTag) {
			if (!SAFE_FOR_XML) return false;
			if (lcName === "patchsrc") return true;
			return lcName === "for" && lcTag !== "label" && lcTag !== "output";
		};
		const _neutralizePatchLinkage = function _neutralizePatchLinkage(root) {
			if (!SAFE_FOR_XML) return;
			_walkTree(root, (node) => {
				const nodeType = _readNodeType(node);
				if (nodeType === NODE_TYPE.processingInstruction || nodeType === NODE_TYPE.comment && regExpTest(COMMENT_MARKUP_PROBE, node.data)) {
					try {
						remove(node);
					} catch (_) {}
					return false;
				}
				if (nodeType === NODE_TYPE.element) {
					const element = node;
					const lcTag = transformCaseFunc(_readNodeName(node));
					try {
						if (element.hasAttribute && element.hasAttribute("patchsrc")) element.removeAttribute("patchsrc");
						if (element.hasAttribute && element.hasAttribute("for") && _isPatchLinkageAttribute("for", lcTag)) element.removeAttribute("for");
					} catch (_) {}
				}
				return true;
			});
		};
		const _initDocument = function _initDocument(dirty) {
			let doc = null;
			let leadingWhitespace = null;
			if (FORCE_BODY) dirty = "<remove></remove>" + dirty;
			else {
				const matches = stringMatch(dirty, LEADING_WHITESPACE);
				leadingWhitespace = matches && matches[0];
			}
			if (PARSER_MEDIA_TYPE === "application/xhtml+xml" && NAMESPACE === HTML_NAMESPACE) dirty = "<html xmlns=\"http://www.w3.org/1999/xhtml\"><head></head><body>" + dirty + "</body></html>";
			const dirtyPayload = trustedTypesPolicy ? _createTrustedHTML(dirty) : dirty;
			if (NAMESPACE === HTML_NAMESPACE) try {
				doc = new DOMParser().parseFromString(dirtyPayload, PARSER_MEDIA_TYPE);
			} catch (_) {}
			if (!doc || !doc.documentElement) {
				doc = implementation.createDocument(NAMESPACE, "template", null);
				try {
					doc.documentElement.innerHTML = IS_EMPTY_INPUT ? emptyHTML : dirtyPayload;
				} catch (_) {}
			}
			const body = doc.body || doc.documentElement;
			if (dirty && leadingWhitespace) body.insertBefore(document.createTextNode(leadingWhitespace), body.childNodes[0] || null);
			if (NAMESPACE === HTML_NAMESPACE) return getElementsByTagName.call(doc, WHOLE_DOCUMENT ? "html" : "body")[0];
			return WHOLE_DOCUMENT ? doc.documentElement : body;
		};
		const _createNodeIterator = function _createNodeIterator(root) {
			let characterDataOnly = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : false;
			const doc = getOwnerDocument ? getOwnerDocument(root) : root.ownerDocument;
			return createNodeIterator.call(doc || root, root, (characterDataOnly ? 0 : NodeFilter.SHOW_ELEMENT) | NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_PROCESSING_INSTRUCTION | NodeFilter.SHOW_CDATA_SECTION, null);
		};
		const _stripTemplateExpressions = function _stripTemplateExpressions(value) {
			value = stringReplace(value, MUSTACHE_EXPR$1, " ");
			value = stringReplace(value, ERB_EXPR$1, " ");
			value = stringReplace(value, TMPLIT_EXPR$1, " ");
			return value;
		};
		const _scrubTemplateExpressions2 = function _scrubTemplateExpressions(node) {
			var _node$querySelectorAl;
			_scrubOwnCharacterData(node);
			const templates = (_node$querySelectorAl = node.querySelectorAll) === null || _node$querySelectorAl === void 0 ? void 0 : _node$querySelectorAl.call(node, "template");
			if (templates) arrayForEach(templates, (tmpl) => {
				if (_isDocumentFragment(tmpl.content)) _scrubTemplateExpressions2(tmpl.content);
			});
		};
		const TABLE_STRUCTURE = "table,tbody,thead,tfoot,tr,colgroup";
		const TABLE_CONTENT = addToSet({}, [
			"caption",
			"colgroup",
			"col",
			"thead",
			"tbody",
			"tfoot",
			"tr",
			"td",
			"th",
			"style",
			"script",
			"template"
		]);
		const _fosterTableContent = function _fosterTableContent(root) {
			var _root$querySelectorAl;
			if (PARSER_MEDIA_TYPE === "application/xhtml+xml") return;
			const structures = (_root$querySelectorAl = root.querySelectorAll) === null || _root$querySelectorAl === void 0 ? void 0 : _root$querySelectorAl.call(root, TABLE_STRUCTURE);
			if (!structures || structures.length === 0) return;
			arrayForEach(structures, (structure) => {
				arrayForEach(arraySlice(getChildNodes(structure)), (child) => {
					const nodeType = _readNodeType(child);
					if (!(nodeType === NODE_TYPE.text ? regExpTest(NON_WHITESPACE, child.data) : nodeType === NODE_TYPE.element && !TABLE_CONTENT[stringToLowerCase(_readNodeName(child))])) return;
					let table = structure;
					while (table && stringToLowerCase(_readNodeName(table)) !== "table") table = table === root ? null : getParentNode(table);
					const tableParent = table && table !== root ? getParentNode(table) : null;
					if (tableParent) try {
						tableParent.insertBefore(child, table);
					} catch (_) {}
				});
			});
		};
		const _scrubOwnCharacterData = function _scrubOwnCharacterData(node) {
			_fosterTableContent(node);
			node.normalize();
			const walker = _createNodeIterator(node, true);
			let previousText = null;
			let currentNode = walker.nextNode();
			while (currentNode) {
				let data = currentNode.data;
				if (regExpTest(NUL, data)) {
					data = stringReplace(data, NUL, "");
					currentNode.data = data;
				}
				if (regExpTest(TMPL_MARKER, data)) {
					data = _stripTemplateExpressions(data);
					currentNode.data = data;
				}
				if (data && _readNodeType(currentNode) === NODE_TYPE.text) {
					if (previousText) {
						const tail = previousText.data;
						if (regExpTest(TMPL_MARKER, tail[tail.length - 1] + data[0])) previousText.data = _stripTemplateExpressions(tail + data[0]);
					}
					previousText = currentNode;
				}
				currentNode = walker.nextNode();
			}
		};
		const _isClobbered = function _isClobbered(element) {
			const realTagName = getNodeName ? getNodeName(element) : null;
			if (typeof realTagName !== "string") return false;
			if (transformCaseFunc(realTagName) !== "form") return false;
			return typeof element.nodeName !== "string" || typeof element.textContent !== "string" || typeof element.removeChild !== "function" || element.attributes !== getAttributes(element) || typeof element.removeAttribute !== "function" || typeof element.removeAttributeNode !== "function" || typeof element.getAttributeNode !== "function" || typeof element.setAttribute !== "function" || typeof element.namespaceURI !== "string" || typeof element.insertBefore !== "function" || typeof element.hasChildNodes !== "function" || element.nodeType !== getNodeType(element) || element.childNodes !== getChildNodes(element);
		};
		const _nodeTypeOf = function _nodeTypeOf(value) {
			if (!getNodeType || typeof value !== "object" || value === null) return null;
			try {
				const nodeType = getNodeType(value);
				return typeof nodeType === "number" ? nodeType : null;
			} catch (_) {
				return null;
			}
		};
		const _isDocumentFragment = function _isDocumentFragment(value) {
			return _nodeTypeOf(value) === NODE_TYPE.documentFragment;
		};
		const _isNode = function _isNode(value) {
			return _nodeTypeOf(value) !== null;
		};
		function _executeHooks(hooks, currentNode, data) {
			if (hooks.length === 0) return;
			arrayForEach(hooks, (hook) => {
				hook.call(DOMPurify, currentNode, data, CONFIG);
			});
		}
		const _isMalformedElement = function _isMalformedElement(currentNode, tagName) {
			const isVoid = Boolean(VOID_ELEMENTS[tagName]);
			const literal = Boolean(LITERAL_TEXT_ELEMENTS[tagName]);
			if (!isVoid && !literal && !ESCAPABLE_TEXT_ELEMENTS[tagName]) return false;
			if (_readNamespaceURI(currentNode) !== HTML_NAMESPACE) return false;
			if (isVoid) return currentNode.hasChildNodes();
			if (_isNode(currentNode.firstElementChild)) return true;
			return literal && typeof currentNode.textContent === "string" && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.textContent);
		};
		const _isUnsafeNode = function _isUnsafeNode(currentNode, tagName, nodeType) {
			if (SAFE_FOR_XML && nodeType === NODE_TYPE.element && currentNode.hasChildNodes() && !_isNode(currentNode.firstElementChild) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.textContent) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.innerHTML)) return true;
			if (SAFE_FOR_XML && nodeType === NODE_TYPE.element && _isMalformedElement(currentNode, tagName)) return true;
			if (nodeType === NODE_TYPE.processingInstruction) return true;
			if (SAFE_FOR_XML && nodeType === NODE_TYPE.comment && regExpTest(COMMENT_UNSAFE, currentNode.data)) return true;
			return false;
		};
		const _matchesNameCheck = function _matchesNameCheck(check, name) {
			if (check instanceof RegExp) return regExpTest(check, name);
			if (check instanceof Function) {
				for (var _len = arguments.length, args = new Array(_len > 2 ? _len - 2 : 0), _key = 2; _key < _len; _key++) args[_key - 2] = arguments[_key];
				return Boolean(check(name, ...args));
			}
			return false;
		};
		const _sanitizeDisallowedNode = function _sanitizeDisallowedNode(currentNode, tagName, root) {
			if (!FORBID_TAGS[tagName] && _isBasicCustomElement(tagName) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, tagName)) return false;
			if (KEEP_CONTENT && !FORBID_CONTENTS[tagName] && !FORBID_CONTENTS[stringToLowerCase(tagName)]) {
				const parentNode = getParentNode(currentNode);
				const childNodes = getChildNodes(currentNode);
				if (childNodes && parentNode) {
					const childCount = childNodes.length;
					for (let i = childCount - 1; i >= 0; --i) {
						const hoisted = currentNode === root ? cloneNode(childNodes[i], true) : childNodes[i];
						parentNode.insertBefore(hoisted, getNextSibling(currentNode));
					}
				}
			}
			_forceRemove(currentNode);
			return true;
		};
		const _forkSharedAllowlist = function _forkSharedAllowlist(hookList, set, defaultSet, setConfigSet) {
			if (hookList.length === 0) return set;
			return set === defaultSet || set === setConfigSet ? cloneSet(set) : set;
		};
		const _handleHookDetachedNode = function _handleHookDetachedNode(currentNode, root) {
			if (currentNode === root || getParentNode(currentNode) !== null) return false;
			if (IN_PLACE) _neutralizeSubtree(currentNode);
			_unmarkVisited(currentNode);
			return true;
		};
		const _sanitizeElements = function _sanitizeElements(currentNode, root) {
			_markVisited(currentNode);
			_executeHooks(hooks.beforeSanitizeElements, currentNode, null);
			if (_handleHookDetachedNode(currentNode, root)) return true;
			if (_isClobbered(currentNode)) {
				_forceRemove(currentNode);
				return true;
			}
			const tagName = transformCaseFunc(_readNodeName(currentNode));
			const nodeType = _readNodeType(currentNode);
			ALLOWED_TAGS = _forkSharedAllowlist(hooks.uponSanitizeElement, ALLOWED_TAGS, DEFAULT_ALLOWED_TAGS, SET_CONFIG_ALLOWED_TAGS);
			_executeHooks(hooks.uponSanitizeElement, currentNode, {
				tagName,
				allowedTags: ALLOWED_TAGS
			});
			if (_handleHookDetachedNode(currentNode, root)) return true;
			if (_isUnsafeNode(currentNode, tagName, nodeType)) {
				_forceRemove(currentNode);
				return true;
			}
			if ((FORBID_TAGS[tagName] || !(EXTRA_ELEMENT_HANDLING.tagCheck instanceof Function && EXTRA_ELEMENT_HANDLING.tagCheck(tagName)) && !ALLOWED_TAGS[tagName]) && _sanitizeDisallowedNode(currentNode, tagName, root)) return true;
			if (nodeType === NODE_TYPE.element && !_checkValidNamespace(currentNode)) {
				_forceRemove(currentNode);
				return true;
			}
			if ((tagName === "noscript" || tagName === "noembed" || tagName === "noframes") && regExpTest(FALLBACK_TAG_CLOSE, currentNode.innerHTML)) {
				_forceRemove(currentNode);
				return true;
			}
			if (SAFE_FOR_TEMPLATES && nodeType === NODE_TYPE.text) {
				const text = currentNode.textContent;
				const content = _stripTemplateExpressions(text);
				if (text !== content) {
					arrayPush(DOMPurify.removed, { element: currentNode.cloneNode() });
					currentNode.textContent = content;
				}
			}
			_executeHooks(hooks.afterSanitizeElements, currentNode, null);
			return _handleHookDetachedNode(currentNode, root);
		};
		const _isValidAttribute = function _isValidAttribute(lcTag, lcName, value) {
			if (FORBID_ATTR[lcName]) return false;
			if (_isPatchLinkageAttribute(lcName, lcTag)) return false;
			if (SANITIZE_DOM && (lcName === "id" || lcName === "name") && (value in document || value in formElement)) return false;
			const nameIsPermitted = ALLOWED_ATTR[lcName] || EXTRA_ELEMENT_HANDLING.attributeCheck instanceof Function && EXTRA_ELEMENT_HANDLING.attributeCheck(lcName, lcTag);
			if (ALLOW_DATA_ATTR && regExpTest(DATA_ATTR$1, lcName)) return true;
			if (ALLOW_ARIA_ATTR && regExpTest(ARIA_ATTR$1, lcName)) return true;
			if (!nameIsPermitted) return _isBasicCustomElement(lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.attributeNameCheck, lcName, lcTag) || lcName === "is" && CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, value);
			if (URI_SAFE_ATTRIBUTES[lcName]) return true;
			const compactValue = stringReplace(value, ATTR_WHITESPACE$1, "");
			if (regExpTest(IS_ALLOWED_URI$1, compactValue)) return true;
			if ((lcName === "src" || lcName === "xlink:href" || lcName === "href") && lcTag !== "script" && stringIndexOf(value, "data:") === 0 && DATA_URI_TAGS[lcTag]) return true;
			if (ALLOW_UNKNOWN_PROTOCOLS && !regExpTest(IS_SCRIPT_OR_DATA$1, compactValue)) return true;
			return !value;
		};
		const RESERVED_CUSTOM_ELEMENT_NAMES = addToSet({}, [
			"annotation-xml",
			"color-profile",
			"font-face",
			"font-face-format",
			"font-face-name",
			"font-face-src",
			"font-face-uri",
			"missing-glyph"
		]);
		const _isBasicCustomElement = function _isBasicCustomElement(tagName) {
			return !RESERVED_CUSTOM_ELEMENT_NAMES[stringToLowerCase(tagName)] && regExpTest(CUSTOM_ELEMENT$1, tagName);
		};
		const _applyTrustedTypesToAttribute = function _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value) {
			if (trustedTypesPolicy && typeof trustedTypes === "object" && typeof trustedTypes.getAttributeType === "function" && !namespaceURI) switch (trustedTypes.getAttributeType(lcTag, lcName)) {
				case "TrustedHTML": return _createTrustedHTML(value);
				case "TrustedScriptURL": return _createTrustedScriptURL(value);
			}
			return value;
		};
		const _setAttributeValue = function _setAttributeValue(currentNode, name, namespaceURI, value) {
			try {
				if (namespaceURI) currentNode.setAttributeNS(namespaceURI, name, value);
				else currentNode.setAttribute(name, value);
				if (_isClobbered(currentNode)) {
					_forceRemove(currentNode);
					return false;
				}
				return true;
			} catch (_) {
				_removeAttribute(name, currentNode);
				return false;
			}
		};
		const _isUnsafeAttributeValue = function _isUnsafeAttributeValue(name, value) {
			if (SAFE_FOR_XML && regExpTest(ATTR_VALUE_BREAKOUT, value)) return true;
			return stringToLowerCase(name) === "attributename" && stringIndexOf(value, "href") !== -1;
		};
		const _sanitizeAttributes = function _sanitizeAttributes(currentNode, root) {
			_executeHooks(hooks.beforeSanitizeAttributes, currentNode, null);
			if (_handleHookDetachedNode(currentNode, root)) return;
			const attributes = _readAttributes(currentNode);
			if (!attributes || _isClobbered(currentNode)) return;
			ALLOWED_ATTR = _forkSharedAllowlist(hooks.uponSanitizeAttribute, ALLOWED_ATTR, DEFAULT_ALLOWED_ATTR, SET_CONFIG_ALLOWED_ATTR);
			const hookEvent = {
				attrName: "",
				attrValue: "",
				keepAttr: true,
				allowedAttributes: ALLOWED_ATTR,
				forceKeepAttr: void 0
			};
			let l = attributes.length;
			const lcTag = transformCaseFunc(_readNodeName(currentNode));
			while (l--) {
				const attr = attributes[l];
				if (!attr) continue;
				const name = attr.name, namespaceURI = attr.namespaceURI, attrValue = attr.value;
				const lcName = transformCaseFunc(name);
				const initValue = attrValue;
				let value = name === "value" ? initValue : stringTrim(initValue);
				let recreatedNamedProp = false;
				hookEvent.attrName = lcName;
				hookEvent.attrValue = value;
				hookEvent.keepAttr = true;
				hookEvent.forceKeepAttr = void 0;
				_executeHooks(hooks.uponSanitizeAttribute, currentNode, hookEvent);
				value = hookEvent.attrValue;
				if (SANITIZE_NAMED_PROPS && (lcName === "id" || lcName === "name") && stringIndexOf(value, SANITIZE_NAMED_PROPS_PREFIX) !== 0) {
					_removeAttribute(name, currentNode, attr);
					value = SANITIZE_NAMED_PROPS_PREFIX + value;
					recreatedNamedProp = true;
				}
				if (_isUnsafeAttributeValue(name, value)) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				if (hookEvent.forceKeepAttr) continue;
				if (!hookEvent.keepAttr) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				if (!ALLOW_SELF_CLOSE_IN_ATTR && regExpTest(SELF_CLOSING_TAG, value)) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				if (SAFE_FOR_TEMPLATES) value = _stripTemplateExpressions(value);
				if (!_isValidAttribute(lcTag, lcName, value)) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				value = _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value);
				if (value !== initValue) {
					if (_setAttributeValue(currentNode, name, namespaceURI, value) && recreatedNamedProp) arrayPop(DOMPurify.removed);
				}
			}
			_executeHooks(hooks.afterSanitizeAttributes, currentNode, null);
			_handleHookDetachedNode(currentNode, root);
		};
		const _sanitizeNode = function _sanitizeNode(node, root) {
			_sanitizeElements(node, root);
			_sanitizeAttributes(node, root);
			if (_isDocumentFragment(node.content)) _sanitizeShadowDOM2(node.content);
		};
		const _sanitizeShadowDOM2 = function _sanitizeShadowDOM(fragment) {
			let shadowNode = null;
			const shadowIterator = _createNodeIterator(fragment);
			_executeHooks(hooks.beforeSanitizeShadowDOM, fragment, null);
			while (shadowNode = shadowIterator.nextNode()) {
				_executeHooks(hooks.uponSanitizeShadowNode, shadowNode, null);
				_sanitizeNode(shadowNode, fragment);
				if (_readNodeType(shadowNode) === NODE_TYPE.element) {
					const innerSr = getShadowRoot(shadowNode);
					if (_isDocumentFragment(innerSr)) {
						_sanitizeAttachedShadowRoots(innerSr);
						_sanitizeShadowDOM2(innerSr);
					}
				}
			}
			if (SAFE_FOR_TEMPLATES) _scrubOwnCharacterData(fragment);
			_executeHooks(hooks.afterSanitizeShadowDOM, fragment, null);
		};
		const _sanitizeAttachedShadowRoots = function _sanitizeAttachedShadowRoots(root) {
			const stack = [{
				node: root,
				shadow: null
			}];
			while (stack.length > 0) {
				const item = stack.pop();
				if (item.shadow) {
					_sanitizeShadowDOM2(item.shadow);
					continue;
				}
				const node = item.node;
				const isElement = _readNodeType(node) === NODE_TYPE.element;
				const childNodes = getChildNodes(node);
				if (childNodes) for (let i = childNodes.length - 1; i >= 0; --i) stack.push({
					node: childNodes[i],
					shadow: null
				});
				if (isElement) {
					const rootName = getNodeName ? getNodeName(node) : null;
					if (typeof rootName === "string" && transformCaseFunc(rootName) === "template") {
						const content = node.content;
						if (_isDocumentFragment(content)) stack.push({
							node: content,
							shadow: null
						});
					}
				}
				if (isElement) {
					const sr = getShadowRoot(node);
					if (_isDocumentFragment(sr)) stack.push({
						node: null,
						shadow: sr
					}, {
						node: sr,
						shadow: null
					});
				}
			}
		};
		const _sanitize = function _sanitize(dirty) {
			let cfg = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : {};
			let body = null;
			let importedNode = null;
			let currentNode = null;
			let returnNode = null;
			IS_EMPTY_INPUT = !dirty;
			if (IS_EMPTY_INPUT) dirty = "<!-->";
			if (typeof dirty !== "string" && !_isNode(dirty)) {
				dirty = stringifyValue(dirty);
				if (typeof dirty !== "string") throw typeErrorCreate("dirty is not a string, aborting");
			}
			if (!DOMPurify.isSupported) return dirty;
			if (SET_CONFIG) {
				ALLOWED_TAGS = SET_CONFIG_ALLOWED_TAGS;
				ALLOWED_ATTR = SET_CONFIG_ALLOWED_ATTR;
			} else _parseConfig(cfg);
			ACTIVE_CONFIG = CONFIG;
			DOMPurify.removed = [];
			const inPlace = IN_PLACE && typeof dirty !== "string" && _isNode(dirty);
			let inPlaceNodes = [];
			const outerVisited = IN_PLACE_VISITED;
			const outerReturns = IN_PLACE_RETURNS;
			if (inPlace) {
				_neutralizePatchLinkage(dirty);
				inPlaceNodes = _collectLiveNodes(dirty);
				const nn = _readNodeName(dirty);
				if (typeof nn === "string") {
					const tagName = transformCaseFunc(nn);
					if (!ALLOWED_TAGS[tagName] || FORBID_TAGS[tagName]) {
						_failClosed(dirty, inPlaceNodes);
						throw typeErrorCreate("root node is forbidden and cannot be sanitized in-place");
					}
				}
				if (_isClobbered(dirty)) {
					_failClosed(dirty, inPlaceNodes);
					throw typeErrorCreate("root node is clobbered and cannot be sanitized in-place");
				}
				IN_PLACE_VISITED = setCreate();
				IN_PLACE_RETURNS = mapCreate();
			} else if (_isNode(dirty)) {
				body = _initDocument("<!---->");
				importedNode = body.ownerDocument.importNode(dirty, true);
				if (importedNode.nodeType === NODE_TYPE.element && importedNode.nodeName === "BODY") body = importedNode;
				else if (importedNode.nodeName === "HTML") body = importedNode;
				else body.appendChild(importedNode);
				_sanitizeAttachedShadowRoots(body);
			} else {
				if (!RETURN_DOM && !SAFE_FOR_TEMPLATES && !WHOLE_DOCUMENT && dirty.indexOf("<") === -1) return _signOutput(dirty);
				body = _initDocument(dirty);
				if (!body) return RETURN_DOM ? null : RETURN_TRUSTED_TYPE ? emptyHTML : "";
			}
			if (body && FORCE_BODY) _forceRemove(body.firstChild);
			const walkRoot = inPlace ? dirty : body;
			try {
				if (inPlace) _sanitizeAttachedShadowRoots(dirty);
				const nodeIterator = _createNodeIterator(walkRoot);
				while (currentNode = nodeIterator.nextNode()) _sanitizeNode(currentNode, walkRoot);
				if (inPlace) _sanitizeUnvisitedNodes(dirty, inPlaceNodes);
			} catch (error) {
				if (inPlace) _failClosed(dirty, inPlaceNodes);
				throw error;
			} finally {
				IN_PLACE_VISITED = outerVisited;
				IN_PLACE_RETURNS = outerReturns;
			}
			if (inPlace) {
				if (_neutralizeDiscarded(dirty, inPlaceNodes)) throw typeErrorCreate("a node selected for removal could not be safely returned; refusing to sanitize in place");
				if (SAFE_FOR_TEMPLATES) _scrubTemplateExpressions2(dirty);
				return dirty;
			}
			if (RETURN_DOM) {
				if (SAFE_FOR_TEMPLATES) _scrubTemplateExpressions2(body);
				if (RETURN_DOM_FRAGMENT) {
					returnNode = createDocumentFragment.call(body.ownerDocument);
					while (body.firstChild) returnNode.appendChild(body.firstChild);
				} else returnNode = body;
				if (ALLOWED_ATTR.shadowroot || ALLOWED_ATTR.shadowrootmode) returnNode = importNode.call(originalDocument, returnNode, true);
				return returnNode;
			}
			if (SAFE_FOR_TEMPLATES) _scrubOwnCharacterData(body);
			let serializedHTML = WHOLE_DOCUMENT ? body.outerHTML : body.innerHTML;
			if (WHOLE_DOCUMENT && ALLOWED_TAGS["!doctype"] && body.ownerDocument && body.ownerDocument.doctype && body.ownerDocument.doctype.name && regExpTest(DOCTYPE_NAME, body.ownerDocument.doctype.name)) serializedHTML = "<!DOCTYPE " + body.ownerDocument.doctype.name + ">\n" + serializedHTML;
			return _signOutput(serializedHTML);
		};
		DOMPurify.sanitize = function(dirty) {
			let cfg = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : {};
			const outerConfig = ACTIVE_CONFIG;
			const outerTags = ALLOWED_TAGS;
			const outerAttr = ALLOWED_ATTR;
			const outerRemoved = DOMPurify.removed;
			ACTIVE_CONFIG = null;
			try {
				return _sanitize(dirty, cfg);
			} finally {
				ACTIVE_CONFIG = outerConfig;
				if (outerConfig) {
					if (!SET_CONFIG) _parseConfig(outerConfig);
					ALLOWED_TAGS = outerTags;
					ALLOWED_ATTR = outerAttr;
					DOMPurify.removed = outerRemoved;
				}
			}
		};
		DOMPurify.setConfig = function() {
			let cfg = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : {};
			_parseConfig(cfg);
			SET_CONFIG = true;
			SET_CONFIG_ALLOWED_TAGS = ALLOWED_TAGS;
			SET_CONFIG_ALLOWED_ATTR = ALLOWED_ATTR;
		};
		DOMPurify.clearConfig = function() {
			CONFIG = null;
			SET_CONFIG = false;
			SET_CONFIG_ALLOWED_TAGS = null;
			SET_CONFIG_ALLOWED_ATTR = null;
			trustedTypesPolicy = defaultTrustedTypesPolicy;
			emptyHTML = "";
		};
		DOMPurify.isValidAttribute = function(tag, attr, value) {
			if (!CONFIG) _parseConfig({});
			const lcTag = transformCaseFunc(tag);
			const lcName = transformCaseFunc(attr);
			if (typeof value === "string" && (_isUnsafeAttributeValue(attr, value) || !ALLOW_SELF_CLOSE_IN_ATTR && regExpTest(SELF_CLOSING_TAG, value))) return false;
			return _isValidAttribute(lcTag, lcName, value);
		};
		DOMPurify.addHook = function(entryPoint, hookFunction) {
			if (typeof hookFunction !== "function") return;
			if (!objectHasOwnProperty(hooks, entryPoint)) return;
			arrayPush(hooks[entryPoint], hookFunction);
		};
		DOMPurify.removeHook = function(entryPoint, hookFunction) {
			if (!objectHasOwnProperty(hooks, entryPoint)) return;
			if (hookFunction !== void 0) {
				const index = arrayLastIndexOf(hooks[entryPoint], hookFunction);
				return index === -1 ? void 0 : arraySplice(hooks[entryPoint], index, 1)[0];
			}
			return arrayPop(hooks[entryPoint]);
		};
		DOMPurify.removeHooks = function(entryPoint) {
			if (!objectHasOwnProperty(hooks, entryPoint)) return;
			hooks[entryPoint] = [];
		};
		DOMPurify.removeAllHooks = function() {
			hooks = _createHooksMap();
		};
		return DOMPurify;
	}
	var purify_default = createDOMPurify();
	var HEADING_ID_PREFIX = "user-content-";
	var REMOTE_IMG_ATTR = "data-tgpv-src";
	function slugify(text) {
		return text.toLowerCase().trim().replace(/<[^>]*>/g, "").replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s+/g, "-");
	}
	var LANG_ALIASES = {
		sh: "bash",
		shell: "bash",
		zsh: "bash",
		console: "bash",
		js: "javascript",
		ts: "typescript",
		py: "python",
		rb: "ruby",
		yml: "yaml",
		html: "xml",
		vue: "xml",
		svg: "xml",
		"c++": "cpp",
		"c#": "csharp",
		cs: "csharp",
		kt: "kotlin",
		rs: "rust",
		md: "markdown",
		patch: "diff",
		golang: "go",
		jsonc: "json",
		objc: "objectivec",
		ps: "powershell",
		ps1: "powershell",
		dockerfile: "dockerfile",
		toml: "ini"
	};
	function normalizeLang(lang) {
		if (!lang) return void 0;
		const l = lang.trim().split(/\s+/)[0].toLowerCase();
		return LANG_ALIASES[l] ?? l;
	}
	function createMarked() {
		const slugCounts = new Map();
		const marked = new ne({
			gfm: true,
			breaks: false
		});
		marked.use({
			hooks: { preprocess(src) {
				slugCounts.clear();
				return src;
			} },
			renderer: {
				code({ text, lang }) {
					const language = normalizeLang(lang);
					const body = text.length > 204800 ? escapeHtml(text) : highlightCode(text, language, { auto: !language });
					return `<div class="code-block">${lang ? `<span class="code-lang">${escapeHtml(lang.split(/\s+/)[0])}</span>` : ""}<pre><code class="hljs${hasLanguage(language) ? ` language-${escapeHtml(language)}` : ""}">${body}</code></pre></div>\n`;
				},
				heading({ tokens, depth }) {
					const inner = this.parser.parseInline(tokens);
					let slug = slugify(inner) || "section";
					const n = slugCounts.get(slug) ?? 0;
					slugCounts.set(slug, n + 1);
					if (n > 0) slug = `${slug}-${n}`;
					return `<h${depth} id="${escapeHtml(HEADING_ID_PREFIX + slug)}"><a class="anchor" href="#${escapeHtml(slug)}" aria-hidden="true">#</a>${inner}</h${depth}>\n`;
				}
			}
		});
		return marked;
	}
	var PURIFY_CONFIG = {
		USE_PROFILES: { html: true },
		FORBID_TAGS: [
			"style",
			"form",
			"iframe",
			"frame",
			"frameset",
			"object",
			"embed",
			"base",
			"link",
			"meta",
			"script",
			"noscript",
			"template",
			"button",
			"select",
			"textarea",
			"audio",
			"video",
			"source",
			"track",
			"dialog"
		],
		FORBID_ATTR: [
			"style",
			"srcset",
			"action",
			"formaction",
			"background",
			"ping",
			"autofocus"
		],
		ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#|data:image\/(?:png|gif|jpe?g|webp|bmp);base64,|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
		ADD_ATTR: ["target"],
		ALLOW_DATA_ATTR: false,
		SANITIZE_NAMED_PROPS: true
	};
	function installHooks(purify) {
		purify.addHook("uponSanitizeElement", (node, data) => {
			if (data.tagName === "svg" || data.tagName === "math") node.parentNode?.removeChild(node);
		});
		purify.addHook("afterSanitizeAttributes", (node) => {
			const el = node;
			const tag = el.tagName?.toLowerCase();
			if (tag === "a") {
				const href = el.getAttribute("href") ?? "";
				if (href.startsWith("#")) el.removeAttribute("target");
				else if (href) {
					el.setAttribute("target", "_blank");
					el.setAttribute("rel", "noopener noreferrer nofollow");
				}
			} else if (tag === "img") {
				const src = (el.getAttribute("src") ?? "").trim();
				el.setAttribute("loading", "lazy");
				el.setAttribute("referrerpolicy", "no-referrer");
				if (/^https?:\/\//i.test(src)) {
					el.setAttribute(REMOTE_IMG_ATTR, src);
					el.removeAttribute("src");
					el.classList.add("img-pending");
				} else if (/^data:image\//i.test(src)) {} else {
					if (src) el.setAttribute("data-tgpv-unresolved", src);
					el.removeAttribute("src");
					el.classList.add("img-unresolved");
				}
			} else if (tag === "input") {
				if ((el.getAttribute("type") ?? "").toLowerCase() !== "checkbox") el.parentNode?.removeChild(el);
				else el.setAttribute("disabled", "");
			}
			if (el.hasAttribute?.("target") && tag !== "a") el.removeAttribute("target");
		});
	}
	var cached;
	function getEngine(win) {
		if (!cached || cached.win !== win) {
			const purify = purify_default(win);
			installHooks(purify);
			cached = {
				marked: createMarked(),
				purify,
				win
			};
		}
		return cached;
	}
	function renderMarkdownFragment(text, win = window) {
		const { marked, purify } = getEngine(win);
		const raw = marked.parse(text, { async: false });
		return purify.sanitize(raw, {
			...PURIFY_CONFIG,
			RETURN_DOM_FRAGMENT: true
		});
	}
	var IMG_CONCURRENCY = 4;
	function renderMarkdownView(container, text, opts) {
		const wrap = document.createElement("div");
		wrap.className = "md-wrap";
		const article = document.createElement("article");
		article.className = "markdown-body";
		article.append(renderMarkdownFragment(text));
		wrap.append(article);
		container.append(wrap);
		let disposed = false;
		const blobUrls = [];
		opts.onCleanup(() => {
			disposed = true;
			io.disconnect();
			for (const u of blobUrls) URL.revokeObjectURL(u);
		});
		for (const block of Array.from(article.querySelectorAll(".code-block"))) {
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "copy-code";
			btn.title = "复制代码";
			btn.innerHTML = ICONS.copy;
			btn.addEventListener("click", async () => {
				const code = block.querySelector("code")?.textContent ?? "";
				try {
					await opts.copy(code);
					btn.innerHTML = ICONS.check;
					setTimeout(() => btn.innerHTML = ICONS.copy, 1200);
				} catch {
					opts.toast("复制失败");
				}
			});
			block.append(btn);
		}
		article.addEventListener("click", (e) => {
			const a = e.target.closest?.("a");
			if (!a) return;
			const href = a.getAttribute("href") ?? "";
			if (!href.startsWith("#")) return;
			e.preventDefault();
			const raw = decodeURIComponent(href.slice(1));
			const target = article.querySelector(`[id="${CSS.escape("user-content-" + raw)}"]`) ?? article.querySelector(`[id="${CSS.escape(raw)}"]`) ?? article.querySelector(`[name="${CSS.escape("user-content-" + raw)}"]`);
			if (target) {
				target.scrollIntoView({
					block: "start",
					behavior: "smooth"
				});
				target.classList.remove("flash");
				target.offsetWidth;
				target.classList.add("flash");
			}
		});
		const failBox = (img, url, reason) => {
			const box = document.createElement("span");
			box.className = "img-fail";
			box.innerHTML = ICONS.image;
			const label = document.createElement("span");
			const alt = img.getAttribute("alt");
			label.textContent = `${alt ? alt + " · " : ""}${reason}`;
			label.title = url;
			box.append(label);
			if (/^https?:/i.test(url)) {
				const a = document.createElement("a");
				a.href = url;
				a.target = "_blank";
				a.rel = "noopener noreferrer nofollow";
				a.textContent = "打开原图";
				box.append(a);
			}
			img.replaceWith(box);
		};
		for (const img of Array.from(article.querySelectorAll("img.img-unresolved"))) {
			const src = img.getAttribute("data-tgpv-unresolved") ?? "";
			failBox(img, src, src ? `相对路径图片无法显示：${src}` : "图片地址为空");
		}
		const queue = [];
		let active = 0;
		const pump = () => {
			while (!disposed && active < IMG_CONCURRENCY && queue.length) {
				const img = queue.shift();
				const url = img.getAttribute(REMOTE_IMG_ATTR);
				active++;
				opts.loadImage(url).then((blob) => {
					if (disposed) return;
					if (blob.type && !blob.type.startsWith("image/") && blob.type !== "application/octet-stream") throw new Error(`不是图片 (${blob.type})`);
					const u = URL.createObjectURL(blob);
					blobUrls.push(u);
					img.onload = () => img.classList.remove("img-pending");
					img.onerror = () => failBox(img, url, "图片无法解码");
					img.src = u;
				}).catch((err) => {
					if (!disposed) failBox(img, url, `图片加载失败（${err.message || "未知错误"}）`);
				}).finally(() => {
					active--;
					pump();
				});
			}
		};
		const io = new IntersectionObserver((entries) => {
			for (const en of entries) {
				if (!en.isIntersecting) continue;
				io.unobserve(en.target);
				queue.push(en.target);
			}
			pump();
		}, {
			root: opts.scroller,
			rootMargin: "800px 0px"
		});
		for (const img of Array.from(article.querySelectorAll(`img[${REMOTE_IMG_ATTR}]`))) io.observe(img);
		return article;
	}
	var MARKDOWN_RENDER_LIMIT = 3145728;
	var KIND_LABEL = {
		markdown: "Markdown",
		diff: "Diff",
		code: "代码",
		text: "纯文本",
		binary: "二进制"
	};
	async function copyText(text) {
		try {
			await navigator.clipboard.writeText(text);
			return;
		} catch {
			const ta = document.createElement("textarea");
			ta.value = text;
			ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
			document.body.append(ta);
			ta.select();
			const ok = document.execCommand("copy");
			ta.remove();
			if (!ok) throw new Error("copy failed");
		}
	}
	var nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
	async function openPreview(req, env) {
		const { overlay } = env;
		const ac = new AbortController();
		const info = classifyByName(req.fileName, req.extHint);
		overlay.open(req.fileName, info.ext, () => ac.abort());
		if (info.kind === "binary") {
			overlay.setMeta([req.sizeText, "二进制文件"].filter(Boolean).join(" · "));
			overlay.showMessage({
				title: "此类文件不支持预览",
				hint: `.${info.ext} 是二进制格式，无法以文本方式显示。请使用 Telegram 自带的下载或查看功能。`
			});
			return;
		}
		const update = overlay.showLoading("正在获取文件…", req.sizeText ? `文件大小 ${req.sizeText}` : "");
		let blob;
		try {
			blob = await req.getBlob(update, ac.signal);
		} catch (err) {
			if (ac.signal.aborted) return;
			showFetchError(req, env, err);
			return;
		}
		if (ac.signal.aborted) return;
		await showBlob(req.fileName, req.extHint, blob, env, ac.signal);
	}
	function showFetchError(req, env, err) {
		env.overlay.showMessage({
			title: "无法自动获取文件内容",
			hint: `${err.message || "未知错误"}。你可以先用 Telegram 下载该文件，再选择或拖入本地文件进行预览。`,
			actions: [{
				label: "重试",
				primary: true,
				onClick: () => void openPreview(req, env)
			}],
			onLocalFile: (f) => void showBlob(f.name || req.fileName, req.extHint, f, env, new AbortController().signal)
		});
	}
	async function showBlob(fileName, extHint, blob, env, signal) {
		const { overlay } = env;
		if (!overlay.opened) overlay.open(fileName, classifyByName(fileName, extHint).ext);
		overlay.showLoading("正在解析…", formatBytes(blob.size));
		await nextFrame();
		const bytes = new Uint8Array(await blob.arrayBuffer());
		if (signal.aborted) return;
		const decoded = decodeBytes(bytes);
		const download = {
			type: "btn",
			icon: "download",
			title: "保存原文件",
			onClick: () => env.saveBlob(blob, fileName)
		};
		if (!decoded.ok) {
			overlay.setMeta(`${formatBytes(blob.size)} · 二进制内容`);
			overlay.setTools([download]);
			overlay.showMessage({
				title: "文件内容是二进制数据，不支持预览",
				hint: "检测到不可打印字符（例如 NUL 字节），这通常意味着它不是文本文件。",
				actions: [{
					label: "仍然以文本查看",
					onClick: () => renderText(new TextDecoder("utf-8").decode(bytes), {
						kind: "text",
						ext: "",
						tentative: false
					}, "utf-8 (lossy)")
				}]
			});
			return;
		}
		const info = refineByContent(classifyByName(fileName, extHint), decoded.text);
		overlay.showLoading("正在渲染…", `${formatBytes(blob.size)} · ${countLines(decoded.text)} 行`);
		await nextFrame();
		if (signal.aborted) return;
		renderText(decoded.text, info, decoded.encoding);
		function renderText(text, info, encoding) {
			overlay.resetContent();
			const lines = countLines(text);
			const meta = [
				formatBytes(blob.size),
				`${lines.toLocaleString()} 行`,
				encoding.toUpperCase(),
				info.language && info.kind === "code" ? info.language : KIND_LABEL[info.kind]
			];
			overlay.setMeta(meta.filter(Boolean).join(" · "));
			const copy = {
				type: "btn",
				icon: "copy",
				title: "复制全文",
				onClick: () => copyText(text).then(() => overlay.toast("已复制"), () => overlay.toast("复制失败"))
			};
			const scroller = overlay.body;
			const onCleanup = (fn) => overlay.onCleanup(fn);
			if (info.kind === "diff") {
				const parsed = parseDiff(text);
				if (!parsed.files.length) {
					renderText(text, {
						...info,
						kind: "text"
					}, encoding);
					return;
				}
				let mode = env.getPref("diffMode", "split");
				let wrap = env.getPref("diffWrap", true);
				let view = "diff";
				let handle;
				const draw = () => {
					overlay.resetContent();
					if (view === "diff") handle = renderDiffView(scroller, parsed, {
						mode,
						wrap,
						scroller,
						onCleanup
					});
					else {
						handle = void 0;
						renderCodeView(scroller, text, {
							language: "diff",
							wrap,
							scroller,
							onCleanup
						});
					}
				};
				const tools = () => [
					{
						type: "seg",
						title: "视图",
						value: view,
						options: [{
							id: "diff",
							label: "差异"
						}, {
							id: "source",
							label: "源文件"
						}],
						onChange: (v) => {
							view = v;
							draw();
							overlay.setTools(tools());
						}
					},
					...view === "diff" ? [{
						type: "seg",
						title: "布局",
						value: mode,
						options: [{
							id: "split",
							label: "左右对照"
						}, {
							id: "unified",
							label: "统一"
						}],
						onChange: (v) => {
							mode = v;
							env.setPref("diffMode", mode);
							handle?.setMode(mode);
						}
					}] : [],
					{
						type: "btn",
						icon: "wrap",
						title: "自动换行",
						pressed: wrap,
						onClick: (b) => {
							wrap = !wrap;
							env.setPref("diffWrap", wrap);
							b.setAttribute("aria-pressed", String(wrap));
							if (handle) handle.setWrap(wrap);
							else draw();
						}
					},
					copy,
					download
				];
				overlay.setTools(tools());
				draw();
				overlay.setFooter(`${parsed.files.length} 个文件 · +${parsed.additions} −${parsed.deletions}${parsed.commits.length ? ` · ${parsed.commits.length} 个提交` : ""}`);
				return;
			}
			if (info.kind === "markdown") {
				let view = text.length > MARKDOWN_RENDER_LIMIT ? "source" : "render";
				let wrap = env.getPref("codeWrap", true);
				const draw = () => {
					overlay.resetContent();
					if (view === "render") renderMarkdownView(scroller, text, {
						scroller,
						root: overlay.root,
						onCleanup,
						loadImage: env.loadImage,
						copy: copyText,
						toast: (m) => overlay.toast(m)
					});
					else {
						if (text.length > MARKDOWN_RENDER_LIMIT) {
							const n = document.createElement("div");
							n.className = "notice";
							n.textContent = `文件较大（${formatBytes(text.length)}），已先显示源码。`;
							scroller.append(n);
						}
						renderCodeView(scroller, text, {
							language: "markdown",
							wrap,
							scroller,
							onCleanup
						});
					}
				};
				const tools = () => [
					{
						type: "seg",
						title: "视图",
						value: view,
						options: [{
							id: "render",
							label: "渲染"
						}, {
							id: "source",
							label: "源码"
						}],
						onChange: (v) => {
							view = v;
							overlay.setTools(tools());
							draw();
						}
					},
					...view === "source" ? [{
						type: "btn",
						icon: "wrap",
						title: "自动换行",
						pressed: wrap,
						onClick: (b) => {
							wrap = !wrap;
							env.setPref("codeWrap", wrap);
							b.setAttribute("aria-pressed", String(wrap));
							draw();
						}
					}] : [],
					copy,
					download
				];
				overlay.setTools(tools());
				draw();
				return;
			}
			let wrap = env.getPref("codeWrap", true);
			const h = renderCodeView(scroller, text, {
				language: info.kind === "code" ? info.language : void 0,
				wrap,
				scroller,
				onCleanup
			});
			const tools = [];
			if (h.canWrap) tools.push({
				type: "btn",
				icon: "wrap",
				title: "自动换行",
				pressed: wrap,
				onClick: (b) => {
					wrap = !wrap;
					env.setPref("codeWrap", wrap);
					b.setAttribute("aria-pressed", String(wrap));
					h.setWrap(wrap);
				}
			});
			else overlay.setFooter("文件行数较多，已启用虚拟滚动（不自动换行）");
			tools.push(copy, download);
			overlay.setTools(tools);
		}
	}
	var SELECTORS = {
		fileRoot: [
			".File",
			"[class~=\"File\"]",
			".document-wrapper .File"
		],
		clickTarget: [
			".file-icon-container",
			".file-icon",
			".file-preview",
			".action-icon"
		],
		fileTitle: [
			".file-title",
			".file-info .title",
			"[dir=\"auto\"][title]"
		],
		fileExt: [".file-ext", ".file-icon span"],
		fileSubtitle: [".file-subtitle", ".file-info .subtitle"],
		buttonMount: [
			".file-subtitle",
			".file-info",
			":scope"
		],
		fileProgress: [
			".file-progress",
			".ProgressSpinner",
			".file-icon-container .progress"
		],
		message: [
			".Message[data-message-id]",
			".message-list-item",
			"[data-message-id]",
			"[id^=\"message-\"]"
		],
		themeDarkClass: ["theme-dark", "dark"],
		themeLightClass: ["theme-light"]
	};
	function pick(root, list) {
		for (const sel of list) {
			if (sel === ":scope") return root;
			try {
				const el = root.querySelector(sel);
				if (el) return el;
			} catch {}
		}
		return null;
	}
	function pickAll(root, list) {
		for (const sel of list) try {
			const found = root.querySelectorAll(sel);
			if (found.length) return Array.from(found);
		} catch {}
		return [];
	}
	function closest(el, list) {
		for (const sel of list) try {
			const c = el.closest(sel);
			if (c) return c;
		} catch {}
		return null;
	}
	function matchesAny(el, list) {
		return list.some((sel) => {
			try {
				return el.matches(sel);
			} catch {
				return false;
			}
		});
	}
	var BTN_CLASS = "tgpv-btn";
	var MARK = "data-tgpv";
	function textOf(el) {
		return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
	}
	function readFileName(fileEl) {
		const t = pick(fileEl, SELECTORS.fileTitle);
		return (t?.getAttribute("title") || textOf(t) || "").trim();
	}
	function readSize(fileEl) {
		const sub = pick(fileEl, SELECTORS.fileSubtitle);
		if (!sub) return void 0;
		const clone = sub.cloneNode(true);
		clone.querySelectorAll(`.${BTN_CLASS}`).forEach((b) => b.remove());
		return textOf(clone).split("•")[0].trim() || void 0;
	}
	function messageIdOf(fileEl) {
		const msg = closest(fileEl, SELECTORS.message);
		if (!msg) return void 0;
		const h = msg;
		return h.dataset.messageId || h.id?.replace(/^message-?/, "") || void 0;
	}
	function chatKey() {
		return location.hash.replace(/^#/, "") || "chat";
	}
	function relocate(ctx) {
		if (ctx.el.isConnected) return ctx.el;
		if (ctx.messageId) {
			const msgs = pickAll(document, SELECTORS.message.map((s) => s));
			for (const m of msgs) {
				const h = m;
				if ((h.dataset.messageId || h.id?.replace(/^message-?/, "")) !== ctx.messageId) continue;
				for (const f of pickAll(m, SELECTORS.fileRoot)) if (readFileName(f) === ctx.fileName) {
					ctx.el = f;
					return f;
				}
			}
		}
		for (const f of pickAll(document, SELECTORS.fileRoot)) if (readFileName(f) === ctx.fileName) {
			ctx.el = f;
			return f;
		}
		return ctx.el;
	}
	function buildContext(fileEl) {
		const fileName = readFileName(fileEl);
		if (!fileName) return void 0;
		const extHint = textOf(pick(fileEl, SELECTORS.fileExt)) || void 0;
		const sizeText = readSize(fileEl);
		const messageId = messageIdOf(fileEl);
		const ref = {
			el: fileEl,
			messageId,
			fileName
		};
		return {
			el: fileEl,
			fileName,
			extHint,
			sizeText,
			messageId,
			key: `${chatKey()}:${messageId ?? "?"}:${fileName}:${sizeText ?? ""}`,
			handle: {
				start: () => {
					const target = pick(relocate(ref), SELECTORS.clickTarget);
					if (!target) throw new Error("找不到 Telegram 的下载按钮（选择器 clickTarget 未命中）");
					target.click();
				},
				isDownloading: () => !!pick(relocate(ref), SELECTORS.fileProgress),
				progressText: () => readSize(relocate(ref)) ?? ""
			}
		};
	}
	var PAGE_CSS = `
.${BTN_CLASS} {
  display: inline-flex; align-items: center; gap: 3px;
  margin-inline-start: 8px; padding: 0 7px; height: 18px;
  border: 0; border-radius: 9px; cursor: pointer;
  background: var(--color-primary-opacity, rgba(51,144,236,.12));
  color: var(--color-primary, #3390ec);
  font: 500 11.5px/18px inherit; font-family: inherit; vertical-align: 1px;
  white-space: nowrap; user-select: none; transition: filter .15s, background .15s;
}
.${BTN_CLASS}:hover { background: var(--color-primary-opacity-hover, rgba(51,144,236,.25)); }
.${BTN_CLASS}:focus-visible { outline: 2px solid var(--color-primary, #3390ec); outline-offset: 1px; }
.${BTN_CLASS} svg { width: 12px; height: 12px; }
.message-content.own .${BTN_CLASS}, .own .${BTN_CLASS} {
  background: var(--color-accent-own-opacity, rgba(79,174,78,.14)); color: var(--color-accent-own, #4fae4e);
}
`;
	var EYE = "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>";
	var STOP_EVENTS = [
		"pointerdown",
		"pointerup",
		"mousedown",
		"mouseup",
		"touchstart",
		"touchend",
		"dblclick"
	];
	function makeButton(onActivate) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = BTN_CLASS;
		b.title = "用 TG Web Preview 预览";
		b.innerHTML = `${EYE}<span>预览</span>`;
		for (const t of STOP_EVENTS) b.addEventListener(t, (e) => e.stopPropagation());
		b.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			onActivate(b);
		});
		b.addEventListener("contextmenu", (e) => e.stopPropagation());
		return b;
	}
	function mountButton(fileEl, onPreview) {
		if (fileEl.querySelector(`.tgpv-btn`)) return;
		const mount = pick(fileEl, SELECTORS.buttonMount);
		if (!mount) return;
		if (!readFileName(fileEl)) return;
		const btn = makeButton(() => {
			const ctx = buildContext(fileEl);
			if (ctx) onPreview(ctx);
		});
		mount.append(btn);
		fileEl.setAttribute(MARK, "1");
	}
	function startObserver(onPreview) {
		const queue = new Set();
		let scheduled = false;
		const flush = () => {
			scheduled = false;
			const roots = Array.from(queue);
			queue.clear();
			for (const r of roots) {
				if (!r.isConnected) continue;
				if (matchesAny(r, SELECTORS.fileRoot)) mountButton(r, onPreview);
				for (const f of pickAll(r, SELECTORS.fileRoot)) mountButton(f, onPreview);
			}
		};
		const schedule = () => {
			if (scheduled) return;
			scheduled = true;
			const ric = window.requestIdleCallback;
			if (ric) ric(flush, { timeout: 300 });
			else setTimeout(flush, 100);
		};
		const mo = new MutationObserver((records) => {
			for (const r of records) {
				for (const n of Array.from(r.addedNodes)) if (n.nodeType === 1) queue.add(n);
				if (r.type === "childList" && r.target.nodeType === 1 && r.removedNodes.length) {
					const f = closest(r.target, SELECTORS.fileRoot);
					if (f) queue.add(f);
				}
			}
			if (queue.size) schedule();
		});
		mo.observe(document.body, {
			childList: true,
			subtree: true
		});
		queue.add(document.body);
		schedule();
		return () => mo.disconnect();
	}
	function runDiagnostics() {
		const files = pickAll(document, SELECTORS.fileRoot);
		const perSelector = {};
		for (const [k, list] of Object.entries(SELECTORS)) {
			if (k.startsWith("theme")) continue;
			for (const sel of list) {
				if (sel === ":scope") continue;
				try {
					perSelector[`${k}: ${sel}`] = document.querySelectorAll(sel).length;
				} catch {
					perSelector[`${k}: ${sel}`] = -1;
				}
			}
		}
		const rows = files.slice(0, 30).map((f) => {
			const ctx = buildContext(f);
			return {
				name: ctx?.fileName,
				ext: ctx?.extHint,
				size: ctx?.sizeText,
				messageId: ctx?.messageId ?? "(未找到)",
				clickTarget: !!pick(f, SELECTORS.clickTarget),
				button: !!f.querySelector(`.${BTN_CLASS}`)
			};
		});
		return {
			files: files.length,
			rows,
			perSelector,
			htmlClass: document.documentElement.className
		};
	}
	var styles_default = ":host{all:initial;--tp-bg:#fff;--tp-bg-subtle:#f6f8fa;--tp-bg-muted:#eff2f5;--tp-border:#d1d9e0;--tp-border-muted:#e4e8ec;--tp-text:#1f2328;--tp-text-muted:#59636e;--tp-accent:#3390ec;--tp-accent-soft:#3390ec1f;--tp-shadow:0 12px 48px #0f172a2e, 0 2px 8px #0f172a14;--tp-mask:#0f172a52;--tp-add-bg:#e6ffec;--tp-add-num:#d1f8d9;--tp-add-word:#abf2bc;--tp-add-fg:#1a7f37;--tp-del-bg:#ffebe9;--tp-del-num:#ffcecb;--tp-del-word:#ff818266;--tp-del-fg:#d1242f;--tp-hunk-bg:#ddf4ff;--tp-hunk-fg:#59636e;--tp-empty-bg:#f6f8fa;--tp-mono:ui-monospace, SFMono-Regular, \"SF Mono\", Menlo, Consolas, \"Liberation Mono\", monospace;--tp-sans:-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", \"Hiragino Sans GB\", \"Microsoft YaHei\", \"Noto Sans CJK SC\", Roboto, Helvetica, Arial, sans-serif;--tp-code-size:12.5px;--tp-row-h:20px;z-index:2147483000;pointer-events:none;font-family:var(--tp-sans);color:var(--tp-text);--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light;display:block;position:fixed;inset:0}:host([data-theme=dark]){--tp-bg:#1e1f22;--tp-bg-subtle:#26282c;--tp-bg-muted:#2d3035;--tp-border:#3a3d43;--tp-border-muted:#31343a;--tp-text:#e6e8eb;--tp-text-muted:#9aa1ab;--tp-accent:#8774e1;--tp-accent-soft:#8774e12e;--tp-shadow:0 12px 48px #0000008c, 0 2px 8px #00000059;--tp-mask:#00000080;--tp-add-bg:#2ea04326;--tp-add-num:#3fb9504d;--tp-add-word:#2ea04373;--tp-add-fg:#3fb950;--tp-del-bg:#f851491f;--tp-del-num:#f851494d;--tp-del-word:#f8514973;--tp-del-fg:#f85149;--tp-hunk-bg:#388bfd1f;--tp-hunk-fg:#9aa1ab;--tp-empty-bg:#6e768114;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}*,:before,:after{box-sizing:border-box}button{font:inherit;color:inherit}[hidden]{display:none!important}.mask{background:var(--tp-mask);opacity:0;pointer-events:auto;transition:opacity .2s;position:absolute;inset:0}.drawer{background:var(--tp-bg);width:min(1240px,82vw);box-shadow:var(--tp-shadow);pointer-events:auto;outline:none;flex-direction:column;font-size:14px;line-height:1.5;transition:transform .24s cubic-bezier(.2,.8,.2,1),width .2s;display:flex;position:absolute;top:0;bottom:0;right:0;transform:translate(100%)}:host(.open) .mask{opacity:1}:host(.open) .drawer{transform:none}.drawer.full{width:100vw}@media (width<=768px){.drawer{width:100vw}}@media (prefers-reduced-motion:reduce){.mask,.drawer{transition:none}}.head{border-bottom:1px solid var(--tp-border);background:var(--tp-bg);flex:none;align-items:center;gap:12px;padding:10px 12px 10px 16px;display:flex}.ficon{background:var(--tp-accent-soft);width:36px;height:36px;color:var(--tp-accent);font:700 10px/1 var(--tp-sans);letter-spacing:.02em;text-transform:uppercase;border-radius:8px;flex:none;place-items:center;display:grid;overflow:hidden}.ftitle{flex:1;min-width:0}.fname{white-space:nowrap;text-overflow:ellipsis;font-size:15px;font-weight:600;overflow:hidden}.fmeta{color:var(--tp-text-muted);white-space:nowrap;text-overflow:ellipsis;font-size:12px;overflow:hidden}.tools{flex:none;align-items:center;gap:4px;display:flex}.seg{background:var(--tp-bg-muted);border-radius:8px;margin-right:6px;padding:2px;display:inline-flex}.seg button{color:var(--tp-text-muted);cursor:pointer;background:0 0;border:0;border-radius:6px;padding:4px 10px;font-size:12.5px}.seg button[aria-pressed=true]{background:var(--tp-bg);color:var(--tp-text);font-weight:600;box-shadow:0 1px 2px #0000001f}.ibtn{width:32px;height:32px;color:var(--tp-text-muted);cursor:pointer;background:0 0;border:0;border-radius:8px;place-items:center;display:grid}.ibtn:hover,.seg button:hover{color:var(--tp-text)}.ibtn:hover{background:var(--tp-bg-muted)}.ibtn[aria-pressed=true]{color:var(--tp-accent);background:var(--tp-accent-soft)}.ibtn svg{width:18px;height:18px}.ibtn:focus-visible,.seg button:focus-visible,.btn:focus-visible{outline:2px solid var(--tp-accent);outline-offset:1px}.body{overscroll-behavior:contain;background:var(--tp-bg);flex:1;min-height:0;position:relative;overflow:auto}.body.no-scroll{overflow:hidden}.foot{color:var(--tp-text-muted);border-top:1px solid var(--tp-border-muted);white-space:nowrap;text-overflow:ellipsis;flex:none;padding:4px 16px;font-size:11.5px;overflow:hidden}.toast{background:var(--tp-text);color:var(--tp-bg);opacity:0;pointer-events:none;border-radius:999px;padding:6px 14px;font-size:12.5px;transition:opacity .15s,transform .15s;position:absolute;bottom:40px;left:50%;transform:translate(-50%)translateY(8px)}.toast.show{opacity:1;transform:translate(-50%)}.state{text-align:center;min-height:100%;color:var(--tp-text-muted);flex-direction:column;justify-content:center;align-items:center;gap:12px;padding:48px 24px;display:flex}.state .big{color:var(--tp-text);font-size:15px;font-weight:600}.state .hint{max-width:520px;font-size:13px}.spinner{border:3px solid var(--tp-accent-soft);border-top-color:var(--tp-accent);border-radius:50%;width:28px;height:28px;animation:.8s linear infinite spin}@keyframes spin{to{transform:rotate(360deg)}}.bar{background:var(--tp-bg-muted);border-radius:2px;width:min(320px,70%);height:4px;overflow:hidden}.bar>i{background:var(--tp-accent);width:0;height:100%;transition:width .2s;display:block}.btn{border:1px solid var(--tp-border);background:var(--tp-bg-subtle);cursor:pointer;border-radius:8px;padding:6px 14px;font-size:13px}.btn:hover{border-color:var(--tp-accent);color:var(--tp-accent)}.btn.primary{background:var(--tp-accent);border-color:var(--tp-accent);color:#fff}.btn.primary:hover{filter:brightness(1.08);color:#fff}.drop{border:1.5px dashed var(--tp-border);border-radius:12px;margin-top:8px;padding:18px 24px;font-size:13px}.drop.over{border-color:var(--tp-accent);background:var(--tp-accent-soft)}.notice{background:var(--tp-bg-subtle);border:1px solid var(--tp-border-muted);color:var(--tp-text-muted);border-radius:8px;align-items:center;gap:10px;margin:12px 16px 0;padding:8px 12px;font-size:12.5px;display:flex}.notice .btn{padding:3px 10px;font-size:12px}.code{font:var(--tp-code-size) / var(--tp-row-h) var(--tp-mono);tab-size:4;width:max-content;min-width:100%;padding:8px 0 24px}.code.wrap{width:100%}.cl{min-height:var(--tp-row-h);display:flex}.cl:hover{background:var(--tp-bg-subtle)}.ln{width:var(--ln-w,56px);text-align:right;color:var(--tp-text-muted);opacity:.7;-webkit-user-select:none;user-select:none;background:var(--tp-bg);flex:none;padding:0 12px 0 8px;position:sticky;left:0}.cl:hover .ln{background:var(--tp-bg-subtle)}.lc{white-space:pre;flex:1;padding:0 16px 0 8px}.code.wrap .lc{white-space:pre-wrap;overflow-wrap:anywhere}.vlist{position:relative}.vlist .code{padding:0;position:absolute;top:0;left:0}.md-wrap{padding:28px 40px 64px}@media (width<=768px){.md-wrap{padding:20px 18px 48px}}.markdown-body{word-wrap:break-word;max-width:880px;color:var(--tp-text);margin:0 auto;font-size:15px;line-height:1.72}.markdown-body>:first-child{margin-top:0!important}.markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body h4,.markdown-body h5,.markdown-body h6{margin:1.6em 0 .7em;font-weight:650;line-height:1.3;position:relative}.markdown-body h1{border-bottom:1px solid var(--tp-border-muted);padding-bottom:.3em;font-size:1.9em}.markdown-body h2{border-bottom:1px solid var(--tp-border-muted);padding-bottom:.3em;font-size:1.45em}.markdown-body h3{font-size:1.22em}.markdown-body h4{font-size:1.05em}.markdown-body h5,.markdown-body h6{color:var(--tp-text-muted);font-size:.95em}.markdown-body .anchor{color:var(--tp-text-muted);opacity:0;padding-right:.3em;font-weight:400;text-decoration:none;position:absolute;left:-1.1em}.markdown-body h1:hover .anchor,.markdown-body h2:hover .anchor,.markdown-body h3:hover .anchor,.markdown-body h4:hover .anchor,.markdown-body h5:hover .anchor,.markdown-body h6:hover .anchor{opacity:1}.markdown-body p,.markdown-body ul,.markdown-body ol,.markdown-body blockquote,.markdown-body table,.markdown-body .code-block,.markdown-body details,.markdown-body dl{margin:0 0 1em}.markdown-body a{color:var(--tp-accent);text-decoration:none}.markdown-body a:hover{text-decoration:underline}.markdown-body ul,.markdown-body ol{padding-left:2em}.markdown-body li+li{margin-top:.25em}.markdown-body li>ul,.markdown-body li>ol{margin:.25em 0 0}.markdown-body li:has(>input[type=checkbox]){margin-left:-1.4em;list-style:none}.markdown-body input[type=checkbox]{vertical-align:middle;accent-color:var(--tp-accent);margin:0 .45em .2em 0}.markdown-body blockquote{color:var(--tp-text-muted);border-left:.25em solid var(--tp-border);padding:.2em 1em}.markdown-body blockquote>:last-child{margin-bottom:0}.markdown-body hr{background:var(--tp-border-muted);border:0;height:2px;margin:1.8em 0}.markdown-body code,.markdown-body kbd,.markdown-body samp,.markdown-body tt{font-family:var(--tp-mono);font-size:.86em}.markdown-body :not(pre)>code{background:var(--tp-bg-muted);border-radius:6px;padding:.15em .4em}.markdown-body kbd{border:1px solid var(--tp-border);background:var(--tp-bg-subtle);border-bottom-width:2px;border-radius:6px;padding:.1em .45em;line-height:1.3;display:inline-block}.markdown-body .code-block{position:relative}.markdown-body pre{background:var(--tp-bg-subtle);border:1px solid var(--tp-border-muted);border-radius:10px;margin:0;padding:14px 16px;font-size:13px;line-height:1.55;overflow:auto}.markdown-body pre code{font-size:inherit;white-space:pre;background:0 0;padding:0}.markdown-body .code-lang{font:11px/20px var(--tp-sans);color:var(--tp-text-muted);text-transform:lowercase;pointer-events:none;position:absolute;top:6px;right:44px}.markdown-body .copy-code{border:1px solid var(--tp-border-muted);background:var(--tp-bg);width:28px;height:28px;color:var(--tp-text-muted);cursor:pointer;opacity:0;border-radius:6px;place-items:center;transition:opacity .15s;display:grid;position:absolute;top:4px;right:4px}.markdown-body .code-block:hover .copy-code,.markdown-body .copy-code:focus-visible{opacity:1}.markdown-body .copy-code svg{width:14px;height:14px}.markdown-body table{border-collapse:collapse;width:max-content;max-width:100%;font-size:.94em;display:block;overflow:auto}.markdown-body th,.markdown-body td{border:1px solid var(--tp-border);padding:6px 13px}.markdown-body th{background:var(--tp-bg-subtle);font-weight:600}.markdown-body tr:nth-child(2n) td{background:var(--tp-bg-subtle)}.markdown-body img{vertical-align:middle;border-radius:4px;max-width:100%;height:auto}.markdown-body img.img-pending{background:linear-gradient(90deg, var(--tp-bg-subtle), var(--tp-bg-muted), var(--tp-bg-subtle)) 0 0 / 200% 100%;min-width:120px;min-height:60px;animation:1.2s linear infinite shimmer;display:inline-block}@keyframes shimmer{to{background-position:-200% 0}}.markdown-body .img-fail{border:1px dashed var(--tp-border);max-width:100%;color:var(--tp-text-muted);vertical-align:middle;border-radius:8px;align-items:center;gap:6px;padding:6px 10px;font-size:12.5px;line-height:1.4;display:inline-flex}.markdown-body .img-fail svg{flex:none;width:16px;height:16px}.markdown-body .img-fail span{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.markdown-body .img-fail a{flex:none}.markdown-body details{border:1px solid var(--tp-border-muted);border-radius:8px;padding:.4em .9em}.markdown-body summary{cursor:pointer;font-weight:600}.markdown-body mark{color:inherit;background:#fff3a3;border-radius:2px}:host([data-theme=dark]) .markdown-body mark{background:#d2992266}.markdown-body .flash{animation:1.2s flash}@keyframes flash{0%,40%{background:var(--tp-accent-soft)}to{background:0 0}}.diff{padding:14px 16px 48px;font-size:13px}.dsum{color:var(--tp-text-muted);flex-wrap:wrap;align-items:center;gap:8px 14px;margin-bottom:12px;font-size:13px;display:flex}.dsum b{color:var(--tp-text);font-weight:600}.dsum .sp{flex:1}.dsum .btn{padding:3px 10px;font-size:12px}.n-add{color:var(--tp-add-fg);font-weight:600}.n-del{color:var(--tp-del-fg);font-weight:600}.commit{border:1px solid var(--tp-border);background:var(--tp-bg-subtle);border-radius:10px;margin-bottom:12px;padding:12px 14px}.commit .subj{color:var(--tp-text);font-size:14.5px;font-weight:600}.commit .who{color:var(--tp-text-muted);margin-top:2px;font-size:12px}.commit .who code{font-family:var(--tp-mono)}.commit pre{font:12.5px/1.55 var(--tp-mono);white-space:pre-wrap;color:var(--tp-text);margin:8px 0 0}.flist{border:1px solid var(--tp-border);border-radius:10px;max-height:240px;margin:0 0 14px;padding:4px 0;list-style:none;overflow:auto}.flist li{cursor:pointer;align-items:center;gap:8px;padding:3px 12px;font-size:12.5px;display:flex}.flist li:hover{background:var(--tp-bg-subtle)}.flist .p{min-width:0;font-family:var(--tp-mono);text-overflow:ellipsis;white-space:nowrap;text-align:left;direction:rtl;flex:1;overflow:hidden}.flist .st{font-family:var(--tp-mono);flex:none;font-size:11.5px}.dfile{border:1px solid var(--tp-border);background:var(--tp-bg);border-radius:10px;margin-bottom:16px}.dhead{z-index:3;background:var(--tp-bg-subtle);border-bottom:1px solid var(--tp-border);border-radius:10px 10px 0 0;align-items:center;gap:8px;min-height:42px;padding:6px 10px 6px 6px;display:flex;position:sticky;top:0}.dfile.collapsed .dhead{border-bottom:0;border-radius:10px}.dhead .tog{width:28px;height:28px}.dhead .tog svg{transition:transform .15s}.dfile.collapsed .dhead .tog svg{transform:rotate(-90deg)}.dpath{min-width:0;font:600 12.5px/1.4 var(--tp-mono);text-overflow:ellipsis;white-space:nowrap;flex:1;overflow:hidden}.badge{font:600 11px/18px var(--tp-sans);border:1px solid var(--tp-border);color:var(--tp-text-muted);background:var(--tp-bg);border-radius:999px;flex:none;padding:1px 7px}.badge.added{color:var(--tp-add-fg);border-color:currentColor}.badge.deleted{color:var(--tp-del-fg);border-color:currentColor}.badge.renamed,.badge.copied{color:var(--tp-accent);border-color:currentColor}.dstat{font:12px var(--tp-mono);flex:none;align-items:center;gap:6px;display:flex}.blocks{gap:1px;display:inline-flex}.blocks i{background:var(--tp-border);border-radius:1px;width:8px;height:8px}.blocks i.a{background:var(--tp-add-fg)}.blocks i.d{background:var(--tp-del-fg)}.dbody{border-radius:0 0 10px 10px;overflow-x:auto}.dfile.collapsed .dbody{display:none}.dmsg{text-align:center;color:var(--tp-text-muted);padding:18px;font-size:13px}.dmsg .btn{margin-left:8px;padding:3px 10px;font-size:12px}table.dt{border-collapse:collapse;table-layout:fixed;width:100%;font:var(--tp-code-size) / var(--tp-row-h) var(--tp-mono);tab-size:4}.dt col.n{width:var(--num-w,52px)}.dt col.m{width:22px}.dt td{vertical-align:top;padding:0}.dt td.n{text-align:right;color:var(--tp-text-muted);-webkit-user-select:none;user-select:none;opacity:.85;padding:0 10px 0 6px}.dt td.m{text-align:center;-webkit-user-select:none;user-select:none;color:var(--tp-text-muted)}.dt td.c{white-space:pre;padding:0 12px 0 2px;overflow:hidden}.diff.wrap .dt td.c{white-space:pre-wrap;overflow-wrap:anywhere}.diff:not(.wrap) .dt.unified{table-layout:auto;width:max-content;min-width:100%}.diff:not(.wrap) .dt.unified td.n{width:var(--num-w,52px);min-width:var(--num-w,52px)}.diff:not(.wrap) .dt.unified td.m{width:22px;min-width:22px}.diff:not(.wrap) .dt.split td.c{scrollbar-width:thin;overflow-x:auto}.dt.split td.c.l{border-right:1px solid var(--tp-border-muted)}.dt tr.add td{background:var(--tp-add-bg)}.dt tr.add td.n,.dt td.add.n{background:var(--tp-add-num)}.dt tr.del td{background:var(--tp-del-bg)}.dt tr.del td.n,.dt td.del.n{background:var(--tp-del-num)}.dt td.add{background:var(--tp-add-bg)}.dt td.del{background:var(--tp-del-bg)}.dt td.empty{background:var(--tp-empty-bg)}.dt tr.add td.m{color:var(--tp-add-fg)}.dt tr.del td.m{color:var(--tp-del-fg)}.dt td.add.m{color:var(--tp-add-fg)}.dt td.del.m{color:var(--tp-del-fg)}.dt .wa{background:var(--tp-add-word);border-radius:2px}.dt .wd{background:var(--tp-del-word);border-radius:2px}.dt .nonl{color:var(--tp-del-fg);opacity:.8;margin-left:4px;font-size:.9em}.dt tr.hunk td{background:var(--tp-hunk-bg);color:var(--tp-hunk-fg);cursor:pointer;-webkit-user-select:none;user-select:none}.dt tr.hunk td.c{white-space:nowrap;text-overflow:ellipsis;padding:2px 12px;overflow:hidden}.dt tr.hunk td.n{text-align:center;opacity:1}.dt tr.hunk:hover td{filter:brightness(.97)}:host([data-theme=dark]) .dt tr.hunk:hover td{filter:brightness(1.2)}.dt tr.hunk svg{vertical-align:-2px;width:14px;height:14px;transition:transform .15s}.dt tbody.folded tr.hunk svg{transform:rotate(-90deg)}.dt tbody.folded tr:not(.hunk){display:none}.dt .hc{opacity:.75;margin-left:4px}.dt tr.more td{text-align:center;background:var(--tp-bg-subtle);padding:8px}.dt tr:not(.hunk):not(.more):hover td.c{filter:brightness(.985)}.hljs-doctag,.hljs-keyword,.hljs-meta .hljs-keyword,.hljs-template-tag,.hljs-template-variable,.hljs-type,.hljs-variable.language_{color:#cf222e}.hljs-title,.hljs-title.class_,.hljs-title.class_.inherited__,.hljs-title.function_{color:#8250df}.hljs-attr,.hljs-attribute,.hljs-literal,.hljs-meta,.hljs-number,.hljs-operator,.hljs-variable,.hljs-selector-attr,.hljs-selector-class,.hljs-selector-id{color:#0550ae}.hljs-regexp,.hljs-string,.hljs-meta .hljs-string{color:#0a3069}.hljs-built_in,.hljs-symbol{color:#953800}.hljs-comment,.hljs-code,.hljs-formula{color:#6e7781}.hljs-name,.hljs-quote,.hljs-selector-tag,.hljs-selector-pseudo{color:#116329}.hljs-subst{color:inherit}.hljs-section{color:#0550ae;font-weight:600}.hljs-bullet{color:#953800}.hljs-emphasis{font-style:italic}.hljs-strong{font-weight:600}.hljs-addition{color:#116329;background-color:#dafbe1}.hljs-deletion{color:#82071e;background-color:#ffebe9}:host([data-theme=dark]) .hljs-doctag,:host([data-theme=dark]) .hljs-keyword,:host([data-theme=dark]) .hljs-meta .hljs-keyword,:host([data-theme=dark]) .hljs-template-tag,:host([data-theme=dark]) .hljs-template-variable,:host([data-theme=dark]) .hljs-type,:host([data-theme=dark]) .hljs-variable.language_{color:#ff7b72}:host([data-theme=dark]) .hljs-title,:host([data-theme=dark]) .hljs-title.class_,:host([data-theme=dark]) .hljs-title.class_.inherited__,:host([data-theme=dark]) .hljs-title.function_{color:#d2a8ff}:host([data-theme=dark]) .hljs-attr,:host([data-theme=dark]) .hljs-attribute,:host([data-theme=dark]) .hljs-literal,:host([data-theme=dark]) .hljs-meta,:host([data-theme=dark]) .hljs-number,:host([data-theme=dark]) .hljs-operator,:host([data-theme=dark]) .hljs-variable,:host([data-theme=dark]) .hljs-selector-attr,:host([data-theme=dark]) .hljs-selector-class,:host([data-theme=dark]) .hljs-selector-id{color:#79c0ff}:host([data-theme=dark]) .hljs-regexp,:host([data-theme=dark]) .hljs-string,:host([data-theme=dark]) .hljs-meta .hljs-string{color:#a5d6ff}:host([data-theme=dark]) .hljs-built_in,:host([data-theme=dark]) .hljs-symbol{color:#ffa657}:host([data-theme=dark]) .hljs-comment,:host([data-theme=dark]) .hljs-code,:host([data-theme=dark]) .hljs-formula{color:#8b949e}:host([data-theme=dark]) .hljs-name,:host([data-theme=dark]) .hljs-quote,:host([data-theme=dark]) .hljs-selector-tag,:host([data-theme=dark]) .hljs-selector-pseudo{color:#7ee787}:host([data-theme=dark]) .hljs-section{color:#1f6feb}:host([data-theme=dark]) .hljs-bullet{color:#f2cc60}:host([data-theme=dark]) .hljs-addition{color:#aff5b4;background-color:#033a16}:host([data-theme=dark]) .hljs-deletion{color:#ffdcd7;background-color:#67060c}";
	function luminance(color) {
		const m = color.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
		if (!m) return void 0;
		if (m[4] !== void 0 && Number(m[4]) === 0) return void 0;
		const [r, g, b] = [
			m[1],
			m[2],
			m[3]
		].map((v) => Number(v) / 255);
		return .2126 * r + .7152 * g + .0722 * b;
	}
	function detectTheme(doc = document) {
		const html = doc.documentElement;
		if (SELECTORS.themeDarkClass.some((c) => html.classList.contains(c))) return "dark";
		if (SELECTORS.themeLightClass.some((c) => html.classList.contains(c))) return "light";
		for (const el of [doc.body, html]) {
			if (!el) continue;
			const l = luminance(getComputedStyle(el).backgroundColor);
			if (l !== void 0) return l < .5 ? "dark" : "light";
		}
		return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
	}
	function readAccent(doc = document) {
		return getComputedStyle(doc.documentElement).getPropertyValue("--color-primary").trim() || void 0;
	}
	function watchTheme(cb) {
		let last = detectTheme();
		const check = () => {
			const t = detectTheme();
			if (t !== last) {
				last = t;
				cb(t);
			}
		};
		const mo = new MutationObserver(check);
		mo.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["class", "style"]
		});
		const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
		mq?.addEventListener?.("change", check);
		return () => {
			mo.disconnect();
			mq?.removeEventListener?.("change", check);
		};
	}
	var DEBUG = (() => {
		try {
			return localStorage.getItem("tgpv-debug") === "1";
		} catch {
			return false;
		}
	})();
	function h(tag, cls, html) {
		const el = document.createElement(tag);
		if (cls) el.className = cls;
		if (html !== void 0) el.innerHTML = html;
		return el;
	}
	var Overlay = class {
		host;
		root;
		body;
		drawer;
		iconEl;
		nameEl;
		metaEl;
		toolsEl;
		footEl;
		toastEl;
		fullBtn;
		cleanups = [];
		onCloseCb;
		lastFocus = null;
		isOpen = false;
		stopTheme;
		toastTimer;
		constructor() {
			this.host = document.createElement("tgpv-preview");
			this.host.setAttribute("aria-hidden", "true");
			this.host.style.display = "none";
			this.root = this.host.attachShadow({ mode: DEBUG ? "open" : "closed" });
			const style = document.createElement("style");
			style.textContent = styles_default;
			this.root.append(style);
			const mask = h("div", "mask");
			mask.addEventListener("click", () => this.close());
			this.drawer = h("div", "drawer");
			this.drawer.setAttribute("role", "dialog");
			this.drawer.setAttribute("aria-modal", "true");
			this.drawer.tabIndex = -1;
			const head = h("div", "head");
			this.iconEl = h("div", "ficon");
			const title = h("div", "ftitle");
			this.nameEl = h("div", "fname");
			this.metaEl = h("div", "fmeta");
			title.append(this.nameEl, this.metaEl);
			this.toolsEl = h("div", "tools");
			const fixed = h("div", "tools");
			this.fullBtn = this.iconButton("expand", "全屏 (F)", () => this.toggleFull());
			const closeBtn = this.iconButton("close", "关闭 (Esc)", () => this.close());
			fixed.append(this.fullBtn, closeBtn);
			head.append(this.iconEl, title, this.toolsEl, fixed);
			this.body = h("div", "body");
			this.footEl = h("div", "foot");
			this.footEl.hidden = true;
			this.toastEl = h("div", "toast");
			this.drawer.append(head, this.body, this.footEl, this.toastEl);
			this.root.append(mask, this.drawer);
			for (const type of [
				"keydown",
				"keyup",
				"keypress"
			]) this.host.addEventListener(type, (e) => e.stopPropagation());
			this.drawer.addEventListener("keydown", (e) => this.onKey(e));
		}
		onWindowKey = (e) => {
			if (!this.isOpen || e.key !== "Escape") return;
			e.preventDefault();
			e.stopImmediatePropagation();
			this.close();
		};
		onKey(e) {
			const t = e.composedPath()[0];
			if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
			if (e.key === "f" && !e.metaKey && !e.ctrlKey && !e.altKey) this.toggleFull();
			else if (e.key === "Tab") {
				const focusables = Array.from(this.drawer.querySelectorAll("button, a[href], input, [tabindex=\"0\"]")).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
				if (!focusables.length) return;
				const first = focusables[0];
				const last = focusables[focusables.length - 1];
				const active = this.root.activeElement;
				if (e.shiftKey && (active === first || active === this.drawer)) {
					e.preventDefault();
					last.focus();
				} else if (!e.shiftKey && active === last) {
					e.preventDefault();
					first.focus();
				}
			}
		}
		iconButton(icon, title, onClick, pressed) {
			const b = h("button", "ibtn", ICONS[icon]);
			b.type = "button";
			b.title = title;
			b.setAttribute("aria-label", title);
			if (pressed !== void 0) b.setAttribute("aria-pressed", String(pressed));
			b.addEventListener("click", () => onClick(b));
			return b;
		}
		applyTheme(t) {
			this.host.setAttribute("data-theme", t);
			const accent = readAccent();
			if (accent) this.host.style.setProperty("--tp-accent", accent);
			else this.host.style.removeProperty("--tp-accent");
		}
		get opened() {
			return this.isOpen;
		}
		open(fileName, ext, onClose) {
			if (this.isOpen) this.resetContent();
			this.onCloseCb?.();
			this.onCloseCb = onClose;
			if (!this.host.isConnected) document.body.append(this.host);
			this.applyTheme(detectTheme());
			this.stopTheme?.();
			this.stopTheme = watchTheme((t) => this.applyTheme(t));
			this.nameEl.textContent = fileName;
			this.nameEl.title = fileName;
			this.iconEl.textContent = (ext || "file").slice(0, 4);
			this.metaEl.textContent = "";
			this.setTools([]);
			this.setFooter("");
			if (!this.isOpen) this.lastFocus = document.activeElement;
			this.isOpen = true;
			this.host.style.display = "";
			this.host.removeAttribute("aria-hidden");
			window.addEventListener("keydown", this.onWindowKey, true);
			requestAnimationFrame(() => {
				this.host.classList.add("open");
				this.drawer.focus({ preventScroll: true });
			});
		}
		close() {
			if (!this.isOpen) return;
			this.isOpen = false;
			window.removeEventListener("keydown", this.onWindowKey, true);
			this.stopTheme?.();
			this.stopTheme = void 0;
			this.host.classList.remove("open");
			const cb = this.onCloseCb;
			this.onCloseCb = void 0;
			cb?.();
			const done = () => {
				if (this.isOpen) return;
				this.resetContent();
				this.host.style.display = "none";
				this.host.setAttribute("aria-hidden", "true");
				this.drawer.classList.remove("full");
			};
			if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) done();
			else setTimeout(done, 260);
			if (this.lastFocus instanceof HTMLElement && this.lastFocus.isConnected) this.lastFocus.focus({ preventScroll: true });
		}
		toggleFull() {
			const full = this.drawer.classList.toggle("full");
			this.fullBtn.innerHTML = full ? ICONS.shrink : ICONS.expand;
			this.fullBtn.title = full ? "退出全屏 (F)" : "全屏 (F)";
		}
		onCleanup(fn) {
			this.cleanups.push(fn);
		}
		resetContent() {
			const fns = this.cleanups.splice(0);
			for (const fn of fns) try {
				fn();
			} catch (e) {
				console.warn("[tgpv] cleanup failed", e);
			}
			this.body.replaceChildren();
			this.body.classList.remove("no-scroll");
			this.body.scrollTop = 0;
		}
		setMeta(text) {
			this.metaEl.textContent = text;
			this.metaEl.title = text;
		}
		setFooter(text) {
			this.footEl.textContent = text;
			this.footEl.hidden = !text;
		}
		setTools(tools) {
			this.toolsEl.replaceChildren();
			for (const t of tools) if (t.type === "seg") {
				const seg = h("div", "seg");
				seg.setAttribute("role", "group");
				if (t.title) seg.title = t.title;
				for (const o of t.options) {
					const b = h("button");
					b.type = "button";
					b.textContent = o.label;
					b.setAttribute("aria-pressed", String(o.id === t.value));
					b.addEventListener("click", () => {
						for (const x of Array.from(seg.children)) x.setAttribute("aria-pressed", String(x === b));
						t.onChange(o.id);
					});
					seg.append(b);
				}
				this.toolsEl.append(seg);
			} else this.toolsEl.append(this.iconButton(t.icon, t.title, t.onClick, t.pressed));
		}
		toast(msg) {
			this.toastEl.textContent = msg;
			this.toastEl.classList.add("show");
			clearTimeout(this.toastTimer);
			this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove("show"), 1600);
		}
		showLoading(title, detail = "") {
			this.resetContent();
			const box = h("div", "state");
			const spin = h("div", "spinner");
			const big = h("div", "big");
			big.textContent = title;
			const hint = h("div", "hint");
			hint.textContent = detail;
			const bar = h("div", "bar");
			const fill = h("i");
			bar.append(fill);
			bar.hidden = true;
			box.append(spin, big, bar, hint);
			this.body.append(box);
			return (d, ratio) => {
				hint.textContent = d;
				if (ratio !== void 0 && Number.isFinite(ratio)) {
					bar.hidden = false;
					fill.style.width = `${Math.max(2, Math.min(100, ratio * 100))}%`;
				}
			};
		}
		showMessage(opts) {
			this.resetContent();
			const box = h("div", "state");
			box.innerHTML = ICONS.file.replace("<svg", "<svg width=\"40\" height=\"40\" style=\"opacity:.5\"");
			const big = h("div", "big");
			big.textContent = opts.title;
			box.append(big);
			if (opts.hint) {
				const hint = h("div", "hint");
				hint.textContent = opts.hint;
				box.append(hint);
			}
			if (opts.actions?.length) {
				const row = h("div");
				row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;justify-content:center";
				for (const a of opts.actions) {
					const b = h("button", a.primary ? "btn primary" : "btn");
					b.type = "button";
					b.textContent = a.label;
					b.addEventListener("click", a.onClick);
					row.append(b);
				}
				box.append(row);
			}
			if (opts.onLocalFile) box.append(this.dropZone(opts.onLocalFile));
			this.body.append(box);
		}
		dropZone(onFile) {
			const zone = h("div", "drop");
			const input = h("input");
			input.type = "file";
			input.hidden = true;
			const pickBtn = h("button", "btn");
			pickBtn.type = "button";
			pickBtn.textContent = "选择本地文件";
			pickBtn.addEventListener("click", () => input.click());
			input.addEventListener("change", () => {
				const f = input.files?.[0];
				if (f) onFile(f);
			});
			const txt = h("span");
			txt.textContent = " 或把文件拖到这里";
			zone.append(pickBtn, txt, input);
			zone.addEventListener("dragover", (e) => {
				e.preventDefault();
				zone.classList.add("over");
			});
			zone.addEventListener("dragleave", () => zone.classList.remove("over"));
			zone.addEventListener("drop", (e) => {
				e.preventDefault();
				zone.classList.remove("over");
				const f = e.dataTransfer?.files?.[0];
				if (f) onFile(f);
			});
			return zone;
		}
	};
	var instance;
	function getOverlay() {
		instance ??= new Overlay();
		return instance;
	}
	var VERSION = "0.1.0";
	var cache = new Map();
	var CACHE_MAX_ITEMS = 12;
	var CACHE_MAX_BYTES = 268435456;
	function cachePut(key, blob) {
		cache.delete(key);
		cache.set(key, blob);
		let total = 0;
		for (const b of cache.values()) total += b.size;
		for (const [k, b] of cache) {
			if (cache.size <= CACHE_MAX_ITEMS && total <= CACHE_MAX_BYTES) break;
			if (k === key) continue;
			cache.delete(k);
			total -= b.size;
		}
	}
	function injectPageStyle() {
		if (document.getElementById("tgpv-page-style")) return;
		const style = document.createElement("style");
		style.id = "tgpv-page-style";
		style.textContent = PAGE_CSS;
		(document.head || document.documentElement).append(style);
	}
	function boot() {
		const hooksOk = installCaptureHooks(pageWindow);
		injectPageStyle();
		const overlay = getOverlay();
		const env = {
			overlay,
			loadImage: (url) => fetchRemoteBlob(url),
			getPref,
			setPref,
			saveBlob: saveBlobNative
		};
		const onPreview = (ctx) => {
			openPreview({
				fileName: ctx.fileName,
				extHint: ctx.extHint,
				sizeText: ctx.sizeText,
				getBlob: async (onProgress, signal) => {
					const hit = cache.get(ctx.key);
					if (hit) return hit;
					if (!hooksOk) throw new Error("无法接入 Telegram 的下载流程（页面钩子安装失败）");
					const blob = await captureTelegramFile({
						fileName: ctx.fileName,
						onProgress,
						signal
					}, ctx.handle);
					cachePut(ctx.key, blob);
					return blob;
				}
			}, env);
		};
		startObserver(onPreview);
		registerMenu("预览本地文件…", () => {
			const input = document.createElement("input");
			input.type = "file";
			input.addEventListener("change", () => {
				const f = input.files?.[0];
				if (!f) return;
				overlay.open(f.name, "", void 0);
				showBlob(f.name, void 0, f, env, new AbortController().signal);
			});
			input.click();
		});
		registerMenu("运行选择器诊断（输出到控制台）", () => {
			const d = runDiagnostics();
			console.group(`[TG Web Preview ${VERSION}] 诊断`);
			console.log("文件节点数量:", d.files, "| html class:", d.htmlClass, "| 页面钩子:", hooksOk);
			console.table(d.rows);
			console.table(d.perSelector);
			console.log("最近日志:\n" + debugLog.join("\n"));
			console.groupEnd();
			alert(`TG Web Preview 诊断：找到 ${d.files} 个文件节点，页面钩子${hooksOk ? "已安装" : "未安装"}。详情见控制台。`);
		});
		console.info(`[TG Web Preview] v${VERSION} loaded (page hooks: ${hooksOk ? "ok" : "unavailable"})`);
	}
	if (document.body) boot();
	else document.addEventListener("DOMContentLoaded", boot, { once: true });
})();
