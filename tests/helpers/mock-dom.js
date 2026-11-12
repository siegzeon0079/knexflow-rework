function createMockElement(tagName = 'div', ownerDocument = null) {
  const children = [];
  const attributes = {};
  const classSet = new Set();
  const listeners = {};

  const el = {
    tagName: tagName.toUpperCase(),
    ownerDocument,
    children,
    style: {},
    get className() {
      return Array.from(classSet).join(' ');
    },
    set className(val) {
      classSet.clear();
      if (val) {
        val.trim().split(/\s+/).forEach(c => classSet.add(c));
      }
    },
    textContent: '',
    innerHTML: '',
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    setRangeText: function (replacement, start, end, mode) {
      const val = this.value || '';
      const s = start !== undefined ? start : (this.selectionStart || 0);
      const e = end !== undefined ? end : (this.selectionEnd || 0);
      this.value = val.slice(0, s) + replacement + val.slice(e);
      if (mode === 'end') {
        this.selectionStart = s + replacement.length;
        this.selectionEnd = s + replacement.length;
      }
    },
    classList: {
      add: (...classes) => classes.forEach(c => classSet.add(c)),
      remove: (...classes) => classes.forEach(c => classSet.delete(c)),
      contains: (c) => classSet.has(c),
      toggle: (c, force) => {
        const has = classSet.has(c);
        const shouldHave = force !== undefined ? Boolean(force) : !has;
        if (shouldHave) classSet.add(c);
        else classSet.delete(c);
        return shouldHave;
      }
    },
    setAttribute: (name, val) => { attributes[name] = String(val); },
    getAttribute: (name) => attributes[name] || null,
    removeAttribute: (name) => { delete attributes[name]; },
    addEventListener: (evt, handler) => {
      if (!listeners[evt]) listeners[evt] = [];
      listeners[evt].push(handler);
    },
    removeEventListener: (evt, handler) => {
      if (listeners[evt]) {
        listeners[evt] = listeners[evt].filter(h => h !== handler);
      }
    },
    dispatchEvent: (evt) => {
      const type = typeof evt === 'string' ? evt : evt.type;
      if (listeners[type]) {
        listeners[type].forEach(h => h(evt));
      }
    },
    click: function () {
      this.dispatchEvent({ type: 'click' });
    },
    focus: () => {},
    blur: () => {},
    append: (...items) => {
      items.forEach(item => children.push(item));
    },
    replaceChildren: (...items) => {
      children.length = 0;
      items.forEach(item => children.push(item));
    },
    querySelector: function (selector) {
      return querySelectorAll(this, selector)[0] || null;
    },
    querySelectorAll: function (selector) {
      return querySelectorAll(this, selector);
    }
  };
  return el;
}

function querySelectorAll(root, selector) {
  const matches = [];
  function matchNode(node) {
    if (!node || typeof node !== 'object') return false;
    if (selector.startsWith('.')) {
      return node.classList && node.classList.contains(selector.slice(1));
    }
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      return node.id === id || (node.getAttribute && node.getAttribute('id') === id);
    }
    if (selector.startsWith('[') && selector.endsWith(']')) {
      const inner = selector.slice(1, -1);
      if (inner.includes('=')) {
        const [attr, rawVal] = inner.split('=');
        const val = rawVal.replace(/^["']|["']$/g, '');
        return node.getAttribute && node.getAttribute(attr.trim()) === val;
      }
      return node.getAttribute && node.getAttribute(inner.trim()) !== null;
    }
    return node.tagName === selector.toUpperCase();
  }

  function walk(node) {
    if (!node || !node.children) return;
    for (const child of node.children) {
      if (matchNode(child)) {
        matches.push(child);
      }
      walk(child);
    }
  }

  walk(root);
  return matches;
}

function createMockDocument(elementRegistry = {}) {
  const doc = {
    elements: elementRegistry,
    getElementById: id => getEl(id),
    createElement: tag => createMockElement(tag, doc),
    addEventListener: (evt, handler) => {
      if (!listeners[evt]) listeners[evt] = [];
      listeners[evt].push(handler);
    },
    removeEventListener: (evt, handler) => {
      if (listeners[evt]) {
        listeners[evt] = listeners[evt].filter(h => h !== handler);
      }
    },
    dispatchEvent: (evt) => {
      const type = typeof evt === 'string' ? evt : evt.type;
      if (listeners[type]) {
        listeners[type].forEach(h => h(evt));
      }
    }
  };

  const getEl = id => {
    if (!elementRegistry[id]) elementRegistry[id] = createMockElement('div', doc);
    return elementRegistry[id];
  };

  const listeners = {};

  return doc;
}

function createMockWindow(mockDoc) {
  const storage = {};
  const mockStorage = {
    getItem: key => (key in storage ? storage[key] : null),
    setItem: (key, val) => { storage[key] = String(val); },
    removeItem: key => { delete storage[key]; },
    clear: () => { Object.keys(storage).forEach(k => delete storage[k]); }
  };

  const listeners = {};

  return {
    document: mockDoc,
    localStorage: mockStorage,
    addEventListener: (evt, handler) => {
      if (!listeners[evt]) listeners[evt] = [];
      listeners[evt].push(handler);
    },
    removeEventListener: (evt, handler) => {
      if (listeners[evt]) {
        listeners[evt] = listeners[evt].filter(h => h !== handler);
      }
    },
    dispatchEvent: (evt) => {
      const type = typeof evt === 'string' ? evt : evt.type;
      if (listeners[type]) {
        listeners[type].forEach(h => h(evt));
      }
    },
    click: function () {
      this.dispatchEvent({ type: 'click' });
    },
    requestAnimationFrame: fn => fn(),
    setTimeout: (fn, ms) => { if (typeof fn === 'function') fn(); return 1; },
    clearTimeout: () => {},
    confirm: () => true,
    alert: () => {}
  };
}

function flattenText(element) {
  if (!element) return '';
  let text = element.textContent || '';
  if (element.children) {
    for (const child of element.children) {
      text += ' ' + flattenText(child);
    }
  }
  return text.trim();
}

function findElementsByClass(root, className) {
  const results = [];
  if (root.classList && root.classList.contains(className)) {
    results.push(root);
  }
  if (root.children) {
    for (const child of root.children) {
      results.push(...findElementsByClass(child, className));
    }
  }
  return results;
}

function findElementsByTag(root, tagName) {
  const results = [];
  if (root.tagName === tagName.toUpperCase()) {
    results.push(root);
  }
  if (root.children) {
    for (const child of root.children) {
      results.push(...findElementsByTag(child, tagName));
    }
  }
  return results;
}

module.exports = {
  createMockElement,
  createMockDocument,
  createMockWindow,
  flattenText,
  findElementsByClass,
  findElementsByTag
};

