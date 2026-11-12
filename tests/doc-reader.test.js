'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { KnexDocReader, renderMarkdownToHtml } = require('../js/doc-reader.js');
const { createMockElement } = require('./helpers/mock-dom.js');

test('renderMarkdownToHtml parses headers, inline code, bold, links, lists, tables and codeblocks', () => {
  assert.equal(renderMarkdownToHtml(''), '');
  assert.equal(renderMarkdownToHtml(null), '');

  const md = [
    '# Main Title',
    '## Subtitle',
    '### Section',
    'Here is **bold** text and *italic* text and `inline code`.',
    'A link: [Docs](https://example.com/docs).',
    '---',
    '```bash',
    'echo "hello world" <test>',
    '```',
    '- Item 1',
    '- Item 2',
    '',
    '| Key | Value |',
    '|:---|:---|',
    '| Baud | 9600 |',
  ].join('\n');

  const html = renderMarkdownToHtml(md);

  // Headers
  assert.ok(html.includes('<h1'));
  assert.ok(html.includes('Main Title'));
  assert.ok(html.includes('<h2'));
  assert.ok(html.includes('Subtitle'));
  assert.ok(html.includes('<h3'));
  assert.ok(html.includes('Section'));

  // Inline formats
  assert.ok(html.includes('<strong class="text-white font-bold">bold</strong>'));
  assert.ok(html.includes('<em class="text-slate-300 italic">italic</em>'));
  assert.ok(html.includes('inline code</code>'));
  assert.ok(html.includes('<a href="https://example.com/docs"'));

  // Horizontal rule
  assert.ok(html.includes('<hr class="border-slate-800 my-6">'));

  // Code block with escaping
  assert.ok(html.includes('<pre class="bg-slate-950'));
  assert.ok(html.includes('<code class="language-bash">echo "hello world" &lt;test&gt;</code>'));

  // Lists
  assert.ok(html.includes('<ul class="list-disc'));
  assert.ok(html.includes('<li class="pl-1">Item 1</li>'));
  assert.ok(html.includes('<li class="pl-1">Item 2</li>'));

  // Tables
  assert.ok(html.includes('<table class="w-full text-xs text-left'));
  assert.ok(html.includes('<th class="p-2.5'));
  assert.ok(html.includes('Key'));
  assert.ok(html.includes('<td class="p-2.5'));
  assert.ok(html.includes('Baud'));
  assert.ok(html.includes('9600'));
});

test('KnexDocReader modal lifecycle and tab switching', async () => {
  const modal = createMockElement('aside');
  modal.id = 'docReaderModal';
  modal.classList.add('hidden');

  const contentElem = createMockElement('div');
  contentElem.id = 'docReaderContent';

  const titleElem = createMockElement('h2');
  titleElem.id = 'docReaderTitle';

  const closeBtn = createMockElement('button');
  closeBtn.id = 'docReaderCloseBtn';

  const tabGuide = createMockElement('button');
  tabGuide.id = 'docTabGuide';

  const tabUsb = createMockElement('button');
  tabUsb.id = 'docTabUsb';

  const footerGuideBtn = createMockElement('button');
  footerGuideBtn.id = 'footerGuideBtn';

  const footerUsbPermsBtn = createMockElement('button');
  footerUsbPermsBtn.id = 'footerUsbPermsBtn';

  const elements = {
    docReaderModal: modal,
    docReaderContent: contentElem,
    docReaderTitle: titleElem,
    docReaderCloseBtn: closeBtn,
    docTabGuide: tabGuide,
    docTabUsb: tabUsb,
    footerGuideBtn: footerGuideBtn,
    footerUsbPermsBtn: footerUsbPermsBtn,
  };

  const oldDocument = global.document;
  const oldWindow = global.window;
  const oldFetch = global.fetch;

  const keydownListeners = [];

  global.document = {
    getElementById: (id) => elements[id] || null,
    querySelector: () => null,
  };

  global.window = {
    addEventListener: (event, handler) => {
      if (event === 'keydown') keydownListeners.push(handler);
    },
  };

  // Mock fetch
  global.fetch = async (url) => {
    if (url.includes('REVERSE_ENGINEERING_GUIDE.md')) {
      return {
        ok: true,
        text: async () => '# K\'NEX Hardware Guide\n\nFull protocol specification.',
      };
    }
    if (url.includes('OS_USB_PERMISSIONS.md')) {
      return {
        ok: true,
        text: async () => '# OS USB Permissions\n\nLinux udev rules and macOS.',
      };
    }
    return {
      ok: false,
      status: 404,
      statusText: 'Not Found',
    };
  };

  try {
    const reader = new KnexDocReader();
    reader.init();

    assert.equal(reader.isOpen(), false);

    // Open guide
    await reader.open('docs/REVERSE_ENGINEERING_GUIDE.md', 'Hardware Guide', 'guide');
    assert.equal(reader.isOpen(), true);
    assert.equal(titleElem.textContent, 'Hardware Guide');
    assert.ok(contentElem.innerHTML.includes("K'NEX Hardware Guide"));
    assert.ok(tabGuide.className.includes('bg-orange-500/20'));

    // Switch tab to USB permissions
    await reader.open('docs/OS_USB_PERMISSIONS.md', 'USB Permissions', 'usb');
    assert.equal(titleElem.textContent, 'USB Permissions');
    assert.ok(contentElem.innerHTML.includes('OS USB Permissions'));
    assert.ok(tabUsb.className.includes('bg-orange-500/20'));

    // Close via close button listener
    closeBtn.click();
    assert.equal(reader.isOpen(), false);

    // Open again and close with Escape key
    await reader.open('docs/REVERSE_ENGINEERING_GUIDE.md', 'Hardware Guide', 'guide');
    assert.equal(reader.isOpen(), true);
    for (const handler of keydownListeners) {
      handler({ key: 'Escape' });
    }
    assert.equal(reader.isOpen(), false);

    // Test error handling on missing document
    await reader.open('docs/NON_EXISTENT.md', 'Missing Doc', 'guide');
    assert.ok(contentElem.innerHTML.includes('Documentation Unavailable'));
  } finally {
    global.document = oldDocument;
    global.window = oldWindow;
    global.fetch = oldFetch;
  }
});
