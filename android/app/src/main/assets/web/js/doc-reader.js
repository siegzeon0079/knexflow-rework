/**
 * Offline Documentation Reader Modal for K'NEX Flow Web Studio.
 *
 * Provides an embedded, distraction-free markdown reader within the Studio
 * so users can browse REVERSE_ENGINEERING_GUIDE.md and OS_USB_PERMISSIONS.md
 * offline without navigating away or relying on external internet connectivity.
 */

(function (global) {
  'use strict';

  /**
   * Minimal, robust, zero-dependency Markdown-to-HTML parser.
   * Handles headings, code blocks, inline code, bold, italics, tables, and lists.
   */
  function renderMarkdownToHtml(md) {
    if (!md) return '';

    // Normalize newlines
    let text = md.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Extract fenced code blocks first to protect them from inline markdown rules
    const codeBlocks = [];
    text = text.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (match, lang, code) => {
      const idx = codeBlocks.length;
      const escapedCode = code
        .trimEnd()
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      codeBlocks.push(
        `<pre class="bg-slate-950 p-4 rounded-xl border border-slate-800 text-xs font-mono text-emerald-400 overflow-x-auto my-3"><code class="language-${lang}">${escapedCode}</code></pre>`
      );
      return `@@CODEBLOCK_${idx}@@`;
    });

    const lines = text.split('\n');
    const out = [];
    let inList = false;
    let inTable = false;

    function closeList() {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
    }

    function closeTable() {
      if (inTable) {
        out.push('</tbody></table></div>');
        inTable = false;
      }
    }

    function formatInline(str) {
      return str
        .replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-xs border border-slate-700/60">$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong class="text-white font-bold">$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em class="text-slate-300 italic">$1</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" class="text-orange-400 hover:text-orange-300 underline underline-offset-2">$1</a>');
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Placeholder for codeblock
      if (trimmed.startsWith('@@CODEBLOCK_') && trimmed.endsWith('@@')) {
        closeList();
        closeTable();
        const blockIdx = parseInt(trimmed.replace('@@CODEBLOCK_', '').replace('@@', ''), 10);
        out.push(codeBlocks[blockIdx] || '');
        continue;
      }

      // Empty line
      if (!trimmed) {
        closeList();
        closeTable();
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        closeList();
        closeTable();
        out.push('<hr class="border-slate-800 my-6">');
        continue;
      }

      // Headings
      if (trimmed.startsWith('# ')) {
        closeList();
        closeTable();
        out.push(`<h1 class="text-xl md:text-2xl font-bold text-white tracking-wide border-b border-slate-800 pb-2 mt-6 mb-4 flex items-center gap-2"><span class="text-orange-400">#</span> ${formatInline(trimmed.slice(2))}</h1>`);
        continue;
      }
      if (trimmed.startsWith('## ')) {
        closeList();
        closeTable();
        out.push(`<h2 class="text-lg md:text-xl font-semibold text-slate-100 border-b border-slate-800/80 pb-1.5 mt-5 mb-3 flex items-center gap-2"><span class="text-orange-400">##</span> ${formatInline(trimmed.slice(3))}</h2>`);
        continue;
      }
      if (trimmed.startsWith('### ')) {
        closeList();
        closeTable();
        out.push(`<h3 class="text-base font-semibold text-orange-300 mt-4 mb-2 flex items-center gap-1.5"><span class="text-orange-400/80">###</span> ${formatInline(trimmed.slice(4))}</h3>`);
        continue;
      }
      if (trimmed.startsWith('#### ')) {
        closeList();
        closeTable();
        out.push(`<h4 class="text-sm font-semibold text-slate-200 mt-3 mb-1.5">${formatInline(trimmed.slice(5))}</h4>`);
        continue;
      }

      // Tables (Markdown pipes)
      if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
        closeList();
        const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
        // Ignore separator rows (e.g. |:---|:---|)
        if (cells.every((c) => /^:?-+:?$/.test(c))) {
          continue;
        }
        if (!inTable) {
          inTable = true;
          out.push('<div class="overflow-x-auto my-4"><table class="w-full text-xs text-left border-collapse border border-slate-800 rounded-lg"><thead><tr class="bg-slate-950/80 text-slate-300 font-semibold border-b border-slate-800">');
          for (const cell of cells) {
            out.push(`<th class="p-2.5 border-r border-slate-800/80 last:border-r-0">${formatInline(cell)}</th>`);
          }
          out.push('</tr></thead><tbody class="divide-y divide-slate-800/60 bg-slate-900/50">');
        } else {
          out.push('<tr class="hover:bg-slate-800/30 transition">');
          for (const cell of cells) {
            out.push(`<td class="p-2.5 border-r border-slate-800/80 last:border-r-0 text-slate-300 font-mono">${formatInline(cell)}</td>`);
          }
          out.push('</tr>');
        }
        continue;
      } else {
        closeTable();
      }

      // Unordered lists
      if (/^[-*]\s+/.test(trimmed)) {
        closeTable();
        if (!inList) {
          inList = true;
          out.push('<ul class="list-disc list-inside space-y-1 text-slate-300 text-xs my-2">');
        }
        const itemContent = trimmed.replace(/^[-*]\s+/, '');
        out.push(`<li class="pl-1">${formatInline(itemContent)}</li>`);
        continue;
      } else {
        closeList();
      }

      // Regular paragraph
      out.push(`<p class="text-xs text-slate-300 leading-relaxed my-2">${formatInline(trimmed)}</p>`);
    }

    closeList();
    closeTable();
    return out.join('\n');
  }

  class KnexDocReader {
    constructor() {
      this.modal = null;
      this.contentElem = null;
      this.titleElem = null;
      this.tabGuide = null;
      this.tabUsb = null;
      this.activeTab = 'guide';
      this.cache = {};
    }

    init() {
      this.modal = document.getElementById('docReaderModal');
      this.contentElem = document.getElementById('docReaderContent');
      this.titleElem = document.getElementById('docReaderTitle');
      this.tabGuide = document.getElementById('docTabGuide');
      this.tabUsb = document.getElementById('docTabUsb');

      const closeBtn = document.getElementById('docReaderCloseBtn');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => this.close());
      }

      if (this.modal) {
        this.modal.addEventListener('click', (e) => {
          if (e.target === this.modal) this.close();
        });
      }

      if (this.tabGuide) {
        this.tabGuide.addEventListener('click', () => {
          this.open('docs/REVERSE_ENGINEERING_GUIDE.md', 'Hardware Architecture & Reverse Engineering Guide', 'guide');
        });
      }

      if (this.tabUsb) {
        this.tabUsb.addEventListener('click', () => {
          this.open('docs/OS_USB_PERMISSIONS.md', 'Operating System USB Permissions & Setup', 'usb');
        });
      }

      // Intercept footer doc links / buttons
      const footerGuideBtn = document.getElementById('footerGuideBtn');
      if (footerGuideBtn) {
        footerGuideBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.open('docs/REVERSE_ENGINEERING_GUIDE.md', 'Hardware Architecture & Reverse Engineering Guide', 'guide');
        });
      }

      const footerUsbPermsBtn = document.getElementById('footerUsbPermsBtn');
      if (footerUsbPermsBtn) {
        footerUsbPermsBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.open('docs/OS_USB_PERMISSIONS.md', 'Operating System USB Permissions & Setup', 'usb');
        });
      }

      // Legacy link fallback if still an <a> tag
      const guideLink = document.querySelector('footer a[href*="REVERSE_ENGINEERING_GUIDE.md"]');
      if (guideLink) {
        guideLink.addEventListener('click', (e) => {
          e.preventDefault();
          this.open('docs/REVERSE_ENGINEERING_GUIDE.md', 'Hardware Architecture & Reverse Engineering Guide', 'guide');
        });
      }

      // Listen for Escape key
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.isOpen()) {
          this.close();
        }
      });
    }

    isOpen() {
      return this.modal && !this.modal.classList.contains('hidden');
    }

    close() {
      if (this.modal) {
        this.modal.classList.add('hidden');
      }
    }

    _updateTabStyles(tabId) {
      this.activeTab = tabId;
      const activeClass = 'bg-orange-500/20 text-orange-300 border-orange-500/40';
      const inactiveClass = 'bg-slate-800 text-slate-400 hover:text-white border-slate-700';

      if (this.tabGuide) {
        if (tabId === 'guide') {
          this.tabGuide.className = `text-xs px-2.5 py-0.5 rounded-full font-mono transition border ${activeClass}`;
        } else {
          this.tabGuide.className = `text-xs px-2.5 py-0.5 rounded-full font-mono transition border ${inactiveClass}`;
        }
      }

      if (this.tabUsb) {
        if (tabId === 'usb') {
          this.tabUsb.className = `text-xs px-2.5 py-0.5 rounded-full font-mono transition border ${activeClass}`;
        } else {
          this.tabUsb.className = `text-xs px-2.5 py-0.5 rounded-full font-mono transition border ${inactiveClass}`;
        }
      }
    }

    async open(docPath, title = 'Offline Documentation', tabId = 'guide') {
      if (!this.modal || !this.contentElem) return;

      this._updateTabStyles(tabId);

      if (this.titleElem) {
        this.titleElem.textContent = title;
      }
      this.contentElem.innerHTML = `
        <div class="flex items-center justify-center p-12 text-slate-400 gap-3">
          <div class="w-5 h-5 border-2 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
          <span class="text-xs font-mono">Loading documentation...</span>
        </div>`;
      this.modal.classList.remove('hidden');

      try {
        let text = this.cache[docPath];
        if (!text) {
          const resp = await fetch(docPath);
          if (!resp.ok) {
            // Fallback: try root or docs/ path
            const altPath = docPath.startsWith('docs/') ? docPath.replace('docs/', '') : `docs/${docPath}`;
            const altResp = await fetch(altPath);
            if (!altResp.ok) {
              throw new Error(`Failed to load document (${resp.status} ${resp.statusText})`);
            }
            text = await altResp.text();
            this.cache[docPath] = text;
          } else {
            text = await resp.text();
            this.cache[docPath] = text;
          }
        }

        const html = renderMarkdownToHtml(text);
        this.contentElem.innerHTML = html;
        if (global.lucide && typeof global.lucide.createIcons === 'function') {
          global.lucide.createIcons();
        }
      } catch (err) {
        this.contentElem.innerHTML = `
          <div class="p-6 text-center text-rose-400 bg-rose-950/30 border border-rose-800 rounded-xl my-4">
            <p class="font-bold text-sm mb-1">Documentation Unavailable</p>
            <p class="text-xs text-rose-300 font-mono">${err.message}</p>
          </div>`;
      }
    }
  }

  global.KnexDocReader = KnexDocReader;
  global.renderMarkdownToHtml = renderMarkdownToHtml;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { KnexDocReader, renderMarkdownToHtml };
  }
})(typeof window !== 'undefined' ? window : global);
