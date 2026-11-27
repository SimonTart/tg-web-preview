/**
 * Centralised DOM selectors for Telegram Web A (https://web.telegram.org/a/).
 *
 * Every entry is a list of candidates tried in order, so a single class rename
 * in Telegram does not break the script. Most entries come from reading the
 * open-source telegram-tt code (src/components/common/File.tsx,
 * src/components/middle/message/Message.tsx); verify them with the read-only
 * console snippet in README.md and adjust here if needed.
 */
export const SELECTORS = {
  /** root element of a file attachment (message bubble, shared media, search results) */
  fileRoot: ['.File', '[class~="File"]', '.document-wrapper .File'],
  /** element that holds Telegram's own click handler that starts the download */
  clickTarget: ['.file-icon-container', '.file-icon', '.file-preview', '.action-icon'],
  /** full file name: prefer the title attribute (never ellipsised) */
  fileTitle: ['.file-title', '.file-info .title', '[dir="auto"][title]'],
  /** short extension label inside the icon, e.g. "md" */
  fileExt: ['.file-ext', '.file-icon span'],
  /** "12.3 KB • Alice" line; during download Telegram shows "1.2 MB / 5 MB" here */
  fileSubtitle: ['.file-subtitle', '.file-info .subtitle'],
  /** where the preview button is mounted, first match wins */
  buttonMount: ['.file-subtitle', '.file-info', ':scope'],
  /** present while Telegram is downloading/uploading the file */
  fileProgress: ['.file-progress', '.ProgressSpinner', '.file-icon-container .progress'],
  /** message container, used to build a stable cache key */
  message: ['.Message[data-message-id]', '.message-list-item', '[data-message-id]', '[id^="message-"]'],
  /** html classes set by Telegram's theme switcher */
  themeDarkClass: ['theme-dark', 'dark'],
  themeLightClass: ['theme-light'],
} as const;

export type SelectorKey = keyof typeof SELECTORS;

/** querySelector over a list of candidates; ':scope' returns the root itself */
export function pick(root: Element, list: readonly string[]): Element | null {
  for (const sel of list) {
    if (sel === ':scope') return root;
    try {
      const el = root.querySelector(sel);
      if (el) return el;
    } catch {
      /* invalid selector in this browser */
    }
  }
  return null;
}

export function pickAll(root: ParentNode, list: readonly string[]): Element[] {
  for (const sel of list) {
    try {
      const found = root.querySelectorAll(sel);
      if (found.length) return Array.from(found);
    } catch {
      /* ignore */
    }
  }
  return [];
}

export function closest(el: Element, list: readonly string[]): Element | null {
  for (const sel of list) {
    try {
      const c = el.closest(sel);
      if (c) return c;
    } catch {
      /* ignore */
    }
  }
  return null;
}

export function matchesAny(el: Element, list: readonly string[]): boolean {
  return list.some((sel) => {
    try {
      return el.matches(sel);
    } catch {
      return false;
    }
  });
}
