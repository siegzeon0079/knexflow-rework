(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexTextEditorUi = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function escapeAttr(text) {
    return String(text || '').replace(/"/g, '&quot;');
  }

  function create(options) {
    const opts = options || {};
    const elements = opts.elements || {};
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const win = opts.window || (typeof window !== 'undefined' ? window : null);

    const byId = (id) => (doc && typeof doc.getElementById === 'function' ? doc.getElementById(id) : null);
    const textEditor = elements.textEditor || byId('textCodeEditor');
    const textCodeGutter = elements.textCodeGutter || byId('textCodeGutter');
    const textCodeHighlight = elements.textCodeHighlight || byId('textCodeHighlight');
    const textCodeHighlightInner = elements.textCodeHighlightInner || byId('textCodeHighlightInner');
    const formatCodeBtn = elements.formatCodeBtn || byId('formatCodeBtn');
    const auditionLineBtn = elements.auditionLineBtn || byId('auditionLineBtn');

    const getEditorMode = opts.getEditorMode || function () { return 'text'; };
    const getWorkspace = opts.getWorkspace || function () { return null; };
    const setProgramStatus = opts.setProgramStatus || function () {};
    const getSoundAudition = opts.getSoundAudition || function () {
      return typeof KnexSoundAudition !== 'undefined' && typeof KnexSoundAudition.getDefault === 'function'
        ? KnexSoundAudition.getDefault()
        : null;
    };
    const getFormatter = opts.getFormatter || function () {
      return typeof KnexTextFormatter !== 'undefined' ? KnexTextFormatter : null;
    };
    const getTextProgramming = opts.getTextProgramming || function () {
      return typeof KnexTextProgramming !== 'undefined' ? KnexTextProgramming : null;
    };
    const scheduleRaf = opts.requestAnimationFrame || (
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : function (cb) { return setTimeout(cb, 16); }
    );

    const currentGutterDiagnostics = new Map();
    let gutterTooltipEl = null;
    let gutterSyncScheduled = false;

    function syncEditorScroll() {
      if (!textEditor) return;
      const top = textEditor.scrollTop;
      const left = textEditor.scrollLeft;
      if (textCodeGutter) {
        textCodeGutter.scrollTop = top;
      }
      if (textCodeHighlight) {
        textCodeHighlight.scrollTop = top;
        textCodeHighlight.scrollLeft = left;
      }
    }

    function scheduleEditorScrollSync() {
      if (gutterSyncScheduled) return;
      gutterSyncScheduled = true;
      scheduleRaf(() => {
        gutterSyncScheduled = false;
        syncEditorScroll();
      });
    }

    function updateCodeHighlighting() {
      if (!textCodeHighlightInner || !textEditor) return;
      const errorLines = new Set();
      for (const [lineNo, diags] of currentGutterDiagnostics.entries()) {
        if (diags.some(d => d.severity === 'error')) {
          errorLines.add(lineNo);
        }
      }
      const formatter = getFormatter();
      const textProg = getTextProgramming();
      if (formatter && typeof formatter.highlightKinexBasic === 'function') {
        textCodeHighlightInner.innerHTML = formatter.highlightKinexBasic(textEditor.value || '', errorLines);
      } else if (textProg && typeof textProg.highlightCode === 'function') {
        textCodeHighlightInner.innerHTML = textProg.highlightCode(textEditor.value || '', errorLines);
      } else {
        textCodeHighlightInner.textContent = textEditor.value || '';
      }
      syncEditorScroll();
    }

    function updateCodeGutter() {
      if (!textCodeGutter || !textEditor) return;
      const source = textEditor.value || '';
      const lines = source.split('\n');
      const count = Math.max(1, lines.length);

      currentGutterDiagnostics.clear();
      const formatter = getFormatter();
      if (formatter && typeof formatter.lintKinexBasic === 'function') {
        const diags = formatter.lintKinexBasic(source);
        for (const d of diags) {
          if (!currentGutterDiagnostics.has(d.line)) {
            currentGutterDiagnostics.set(d.line, []);
          }
          currentGutterDiagnostics.get(d.line).push(d);
        }
      }

      const auditionApi = typeof KnexSoundAudition !== 'undefined' ? KnexSoundAudition : null;
      const textProg = getTextProgramming();
      let html = '';
      for (let i = 1; i <= count; i++) {
        const lineDiags = currentGutterDiagnostics.get(i);
        let diagClass = '';
        let diagTitle = '';
        if (lineDiags && lineDiags.length > 0) {
          const hasError = lineDiags.some(d => d.severity === 'error');
          diagClass = hasError ? ' gutter-error' : ' gutter-warning';
          diagTitle = lineDiags.map(d => `[${d.severity.toUpperCase()}] ${d.message}`).join('\n');
        }
        const rawLine = lines[i - 1] !== undefined ? lines[i - 1] : '';
        const soundDesc = auditionApi && typeof auditionApi.describeKinexBasicLine === 'function'
          ? auditionApi.describeKinexBasicLine(rawLine, textProg)
          : null;
        const previewBtn = soundDesc
          ? `<button type="button" class="gutter-audition-btn" data-audition-line="${i}" title="Preview ${escapeAttr(soundDesc.label)} (Web Audio)" aria-label="Preview line ${i}">▶</button>`
          : '';
        html += `<div class="gutter-line${diagClass}" data-line="${i}" title="${escapeAttr(diagTitle)}">${previewBtn}${i}</div>`;
      }
      textCodeGutter.innerHTML = html;
      updateCodeHighlighting();
    }

    function auditionCurrentLine(lineNumber = null) {
      if (!textEditor) return false;
      const source = textEditor.value || '';
      const lines = source.split('\n');
      let targetLine = Number.isInteger(lineNumber) ? lineNumber : null;
      if (!targetLine || targetLine < 1 || targetLine > lines.length) {
        const selStart = Number.isInteger(textEditor.selectionStart) ? textEditor.selectionStart : 0;
        targetLine = source.slice(0, selStart).split('\n').length;
      }
      const lineText = lines[targetLine - 1] || '';
      const audition = getSoundAudition();
      const textProg = getTextProgramming();
      const auditionApi = typeof KnexSoundAudition !== 'undefined' ? KnexSoundAudition : null;
      const descriptor = auditionApi && typeof auditionApi.describeKinexBasicLine === 'function'
        ? auditionApi.describeKinexBasicLine(lineText, textProg)
        : null;
      if (!descriptor) {
        setProgramStatus('Place cursor on a sound line (play note, tone, melody, synth, cue, or say) to preview.', 'warning');
        return false;
      }
      if (audition && typeof audition.auditionTextLine === 'function') {
        audition.auditionTextLine(lineText, { lineNumber: targetLine, textProgramming: textProg });
        return true;
      }
      return false;
    }

    function formatEditorCode() {
      if (!textEditor) return false;
      const original = textEditor.value;
      let formatted = original;
      const formatter = getFormatter();
      const textProg = getTextProgramming();
      if (formatter && typeof formatter.formatKinexBasic === 'function') {
        formatted = formatter.formatKinexBasic(original);
      } else if (textProg && typeof textProg.formatCode === 'function') {
        formatted = textProg.formatCode(original);
      }

      if (formatted !== original) {
        const selStart = textEditor.selectionStart;
        const selEnd = textEditor.selectionEnd;
        const scrollPos = textEditor.scrollTop;

        textEditor.value = formatted;
        textEditor.selectionStart = Math.min(selStart, formatted.length);
        textEditor.selectionEnd = Math.min(selEnd, formatted.length);
        textEditor.scrollTop = scrollPos;

        if (typeof Event === 'function' && typeof textEditor.dispatchEvent === 'function') {
          textEditor.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return true;
      }
      return false;
    }

    function handleCompilerError(diagnostic) {
      const workspace = getWorkspace();
      if (!diagnostic) {
        if (workspace && typeof workspace.highlightBlock === 'function') {
          try { workspace.highlightBlock(null); } catch (_) {}
        }
        return;
      }

      const prefix = Number.isInteger(diagnostic.line) ? `Line ${diagnostic.line}: ` : '';
      setProgramStatus(`Compile error — ${prefix}${diagnostic.message}`, 'error');

      if (diagnostic.blockId && workspace && typeof workspace.highlightBlock === 'function') {
        try {
          workspace.highlightBlock(diagnostic.blockId);
          if (typeof workspace.centerOnBlock === 'function') {
            workspace.centerOnBlock(diagnostic.blockId);
          }
        } catch (_) {}
      }

      if (Number.isInteger(diagnostic.line) && diagnostic.line > 0 && textEditor) {
        const lines = String(textEditor.value || '').split('\n');
        if (diagnostic.line <= lines.length) {
          let start = 0;
          for (let i = 0; i < diagnostic.line - 1; i += 1) {
            start += lines[i].length + 1;
          }
          const end = start + lines[diagnostic.line - 1].length;
          try {
            if (typeof textEditor.focus === 'function') textEditor.focus();
            if (typeof textEditor.setSelectionRange === 'function') {
              textEditor.setSelectionRange(start, end);
            }
          } catch (_) {}
        }
      }
    }

    function bind() {
      if (textCodeGutter && doc) {
        textCodeGutter.addEventListener('mouseover', (e) => {
          const lineEl = e.target && typeof e.target.closest === 'function'
            ? e.target.closest('.gutter-line')
            : null;
          if (!lineEl) return;
          const lineNo = parseInt(lineEl.getAttribute('data-line'), 10);
          const lineDiags = currentGutterDiagnostics.get(lineNo);
          if (!lineDiags || lineDiags.length === 0) return;

          if (!gutterTooltipEl) {
            gutterTooltipEl = doc.createElement('div');
            gutterTooltipEl.className = 'gutter-tooltip';
            if (textCodeGutter.parentElement) {
              textCodeGutter.parentElement.appendChild(gutterTooltipEl);
            }
          }
          const hasError = lineDiags.some(d => d.severity === 'error');
          gutterTooltipEl.className = `gutter-tooltip ${hasError ? 'gutter-tooltip-error' : 'gutter-tooltip-warning'}`;
          gutterTooltipEl.innerHTML = lineDiags.map(d => `<div><strong>${d.severity.toUpperCase()}:</strong> ${d.message}</div>`).join('');
          gutterTooltipEl.style.top = `${lineEl.offsetTop}px`;
          gutterTooltipEl.style.display = 'block';
        });

        textCodeGutter.addEventListener('mouseout', () => {
          if (gutterTooltipEl) {
            gutterTooltipEl.style.display = 'none';
          }
        });

        textCodeGutter.addEventListener('click', (e) => {
          const btn = e.target && typeof e.target.closest === 'function'
            ? e.target.closest('.gutter-audition-btn')
            : null;
          if (!btn) return;
          const lineNo = parseInt(btn.getAttribute('data-audition-line'), 10);
          if (Number.isInteger(lineNo) && lineNo > 0) {
            auditionCurrentLine(lineNo);
          }
        });
      }

      if (formatCodeBtn) {
        formatCodeBtn.addEventListener('click', formatEditorCode);
      }
      if (auditionLineBtn) {
        auditionLineBtn.addEventListener('click', () => auditionCurrentLine());
      }

      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('keydown', (e) => {
          if (e.shiftKey && e.altKey && (e.key === 'F' || e.key === 'f')) {
            if (getEditorMode() === 'text' || (textEditor && doc.activeElement === textEditor)) {
              e.preventDefault();
              formatEditorCode();
            }
          } else if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === 'P' || e.key === 'p')) {
            if (getEditorMode() === 'text' || (textEditor && doc.activeElement === textEditor)) {
              e.preventDefault();
              auditionCurrentLine();
            }
          }
        });
      }

      if (textEditor && typeof textEditor.addEventListener === 'function') {
        textEditor.addEventListener('scroll', scheduleEditorScrollSync, { passive: true });
      }
      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('resize', scheduleEditorScrollSync, { passive: true });
        win.addEventListener('knex:compiler-error', (ev) => {
          handleCompilerError(ev ? ev.detail : null);
        });
      }
    }

    return {
      bind: bind,
      syncEditorScroll: syncEditorScroll,
      scheduleEditorScrollSync: scheduleEditorScrollSync,
      updateCodeHighlighting: updateCodeHighlighting,
      updateCodeGutter: updateCodeGutter,
      formatEditorCode: formatEditorCode,
      auditionCurrentLine: auditionCurrentLine,
      handleCompilerError: handleCompilerError,
      getDiagnostics: () => currentGutterDiagnostics
    };
  }

  return {
    create: create
  };
});
