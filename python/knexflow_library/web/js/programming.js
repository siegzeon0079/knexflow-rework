document.addEventListener('DOMContentLoaded', () => {
  const directTab = document.getElementById('directTab');
  const programmingTab = document.getElementById('programmingTab');
  const directPanel = document.getElementById('directControlPanel');
  const programmingPanel = document.getElementById('programmingPanel');
  const workspaceElement = document.getElementById('programWorkspace');
  const textEditorPanel = document.getElementById('textEditorPanel');
  const textEditor = document.getElementById('textProgramEditor');
  const textDraftRecoveryPanel = document.getElementById('textDraftRecoveryPanel');
  const textDraftRecoverySummary = document.getElementById('textDraftRecoverySummary');
  const restoreTextDraftButton = document.getElementById('restoreTextDraftBtn');
  const discardTextDraftButton = document.getElementById('discardTextDraftBtn');
  const textDiagnostics = document.getElementById('textProgramDiagnostics');
  const completionList = document.getElementById('textProgramCompletions');
  const completionActivateButton = document.getElementById('textCompletionActivate');
  const blocksModeButton = document.getElementById('blocksModeBtn');
  const textModeButton = document.getElementById('textModeBtn');
  const sfcModeButton = document.getElementById('sfcModeBtn');
  const sfcPinButton = document.getElementById('sfcPinBtn');
  const sfcPreviewPanel = document.getElementById('sfcPreviewPanel');
  const sfcPreviewStatus = document.getElementById('sfcPreviewStatus');
  const sfcPreviewFlow = document.getElementById('sfcPreviewFlow');
  const lcdModeButton = document.getElementById('lcdModeBtn');
  const lcdStudioPanel = document.getElementById('lcdStudioPanel');
  const runButton = document.getElementById('runProgramBtn');
  const stopButton = document.getElementById('editorStopProgramBtn') || document.getElementById('stopProgramBtn');
  const clearButton = document.getElementById('clearProgramBtn');
  const status = document.getElementById('programStatus');
  const programNameInput = document.getElementById('programNameInput');
  const savedProgramSelect = document.getElementById('savedProgramSelect');
  const saveProgramButton = document.getElementById('saveProgramBtn');
  const loadProgramButton = document.getElementById('loadProgramBtn');
  const duplicateProgramButton = document.getElementById('duplicateProgramBtn');
  const deleteProgramButton = document.getElementById('deleteProgramBtn');
  const exportProjectButton = document.getElementById('exportProjectBtn');
  const importProjectButton = document.getElementById('importProjectBtn');
  const importProjectFile = document.getElementById('importProjectFile');
  const exportProgramButton = document.getElementById('exportProgramBtn');
  const importProgramButton = document.getElementById('importProgramBtn');
  const importProgramFile = document.getElementById('importProgramFile');
  const backupProgramLibraryButton = document.getElementById('backupProgramLibraryBtn');
  const restoreProgramLibraryButton = document.getElementById('restoreProgramLibraryBtn');
  const restoreProgramLibraryFile = document.getElementById('restoreProgramLibraryFile');
  const compileUploadProgramButton = document.getElementById('compileUploadProgramBtn');
  const runDevelopmentProgramButton = document.getElementById('runDevelopmentProgramBtn');
  const uploadProgramButton = document.getElementById('uploadProgramBtn');
  const stageDevelopmentProgramButton = document.getElementById('stageDevelopmentProgramBtn');
  const startStagedDevelopmentProgramButton = document.getElementById('startStagedDevelopmentProgramBtn');
  const compiledProgramFile = document.getElementById('compiledProgramFile');
  const developmentProgramFile = document.getElementById('developmentProgramFile');
  const programUploadSlot = document.getElementById('programUploadSlot');
  const programUploadStatus = document.getElementById('programUploadStatus');
  const PROGRAM_STORAGE_KEY = (typeof KnexProgramRepository !== 'undefined' && KnexProgramRepository.STORAGE_KEY)
    ? KnexProgramRepository.STORAGE_KEY
    : 'knexflow.savedPrograms.v1';
  const TEXT_DRAFT_RECOVERY_KEY = 'knexflow.textDraftRecovery.v1';
  let textDraftRecoveryTimer = null;
  let stagedDevelopmentStartProfile = null;
  let workspace = null;
  let resizeFrame = null;
  let editorMode = 'text';
  let selectedCompletion = -1;
  let completionActive = false;
  let textSourceSnapshot = null;
  let textWorkspaceSnapshot = null;
  let lcdStudioEditor = null;
  let lcdStudioTheme = 'green';
  let lcdStudioInitialized = false;
  const SFC_PIN_STORAGE_KEY = 'knexflow.sfcPinned';
  let sfcPinned = false;
  let sfcRefreshTimer = null;
  try {
    sfcPinned = window.localStorage.getItem(SFC_PIN_STORAGE_KEY) === '1';
  } catch (_) {
    sfcPinned = false;
  }

  function scheduleWorkspaceResize() {
    if (!workspace || editorMode !== 'blocks' || programmingPanel.classList.contains('hidden') || resizeFrame !== null) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = null;
      Blockly.svgResize(workspace);
    });
  }

  function selectTab(selectedTab) {
    const showProgramming = selectedTab === programmingTab;
    directPanel.classList.toggle('hidden', showProgramming);
    programmingPanel.classList.toggle('hidden', !showProgramming);
    [directTab, programmingTab].forEach((tab) => {
      const selected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.classList.toggle('active', selected);
    });
    if (showProgramming) {
      scheduleWorkspaceResize();
      if (window.__knexArenaController && typeof window.__knexArenaController.onArenaVisibilityChange === 'function') {
        window.__knexArenaController.onArenaVisibilityChange(true);
      }
    }
    if (window.__knexTelemetryUi && typeof window.__knexTelemetryUi.invalidateCanvases === 'function') {
      window.__knexTelemetryUi.invalidateCanvases();
    }
  }

  function hasExecutableCode(sourceText) {
    if (window.KnexTextProgramming && typeof window.KnexTextProgramming.hasExecutableCode === 'function') {
      return window.KnexTextProgramming.hasExecutableCode(sourceText);
    }
    if (window.KnexTextXmlCompiler && typeof window.KnexTextXmlCompiler.hasExecutableCode === 'function') {
      return window.KnexTextXmlCompiler.hasExecutableCode(sourceText);
    }
    if (!sourceText || typeof sourceText !== 'string') return false;
    return sourceText.split('\n').some(line => {
      const trimmed = line.trim();
      return trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//');
    });
  }

  function setEditorMode(mode, synchronize = true) {
    if (!synchronize) {
      textSourceSnapshot = null;
      textWorkspaceSnapshot = null;
    }
    if (synchronize && mode !== editorMode && workspace) {
      try {
        if (mode === 'text') {
          const currentXml = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
          if (textWorkspaceSnapshot !== null && currentXml === textWorkspaceSnapshot) {
            textEditor.value = textSourceSnapshot;
          } else {
            textEditor.value = workspaceToText();
          }
          textSourceSnapshot = null;
          textWorkspaceSnapshot = null;
        } else if (editorMode === 'text') {
          const sourceText = textEditor.value;
          if (!hasExecutableCode(sourceText)) {
            workspace.clear();
            textSourceSnapshot = sourceText;
            textWorkspaceSnapshot = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
          } else {
            const parsed = KnexTextProgramming.parse(sourceText);
            if (!parsed || parsed.length === 0) {
              workspace.clear();
              textSourceSnapshot = sourceText;
              textWorkspaceSnapshot = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
            } else {
              const xml = KnexTextProgramming.toBlocklyXml(parsed);
              const stagedWorkspace = new Blockly.Workspace();
              try {
                Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xml), stagedWorkspace);
              } finally {
                stagedWorkspace.dispose();
              }
              workspace.clear();
              Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xml), workspace);
              textSourceSnapshot = sourceText;
              textWorkspaceSnapshot = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
            }
          }
        }
      } catch (error) {
        setProgramStatus(`Cannot switch editor modes: ${error.message}`, 'warning');
        return;
      }
    }
    editorMode = mode;
    const textMode = mode === 'text';
    workspaceElement.classList.toggle('hidden', mode !== 'blocks');
    textEditorPanel.classList.toggle('hidden', !textMode);
    if (lcdStudioPanel) lcdStudioPanel.classList.toggle('hidden', mode !== 'lcd');
    const inFlightDebuggerPanel = document.getElementById('inFlightDebuggerPanel');
    const debuggerModeButton = document.getElementById('debuggerModeBtn');
    if (inFlightDebuggerPanel) inFlightDebuggerPanel.classList.toggle('hidden', mode !== 'debugger');
    if (debuggerModeButton) {
      debuggerModeButton.classList.toggle('active', mode === 'debugger');
      debuggerModeButton.setAttribute('aria-pressed', String(mode === 'debugger'));
    }
    blocksModeButton.classList.toggle('active', mode === 'blocks');
    textModeButton.classList.toggle('active', textMode);
    sfcModeButton.classList.toggle('active', mode === 'sfc');
    if (lcdModeButton) {
      lcdModeButton.classList.toggle('active', mode === 'lcd');
      lcdModeButton.setAttribute('aria-pressed', String(mode === 'lcd'));
    }
    blocksModeButton.setAttribute('aria-pressed', String(mode === 'blocks'));
    textModeButton.setAttribute('aria-pressed', String(textMode));
    sfcModeButton.setAttribute('aria-pressed', String(mode === 'sfc'));
    if (!textMode) {
      completionList.classList.add('hidden');
      if (mode === 'blocks') scheduleWorkspaceResize();
      if (mode === 'lcd') initLcdStudio();
    } else {
      completionList.classList.remove('hidden');
      textEditor.focus();
      validateTextProgram();
      renderCompletions();
      updateCodeGutter();
    }
    updateSfcCompanion();
  }

  /**
   * The SFC chart can be shown as the main view (mode 'sfc') or pinned below the Blocks / KinexBasic
   * editor as a live companion so code changes are reflected in the chart while editing.
   */
  function updateSfcCompanion() {
    const companion = sfcPinned && (editorMode === 'blocks' || editorMode === 'text');
    const showSfc = editorMode === 'sfc' || companion;
    sfcPreviewPanel.classList.toggle('hidden', !showSfc);
    sfcPreviewPanel.classList.toggle('sfc-companion', companion);
    if (sfcPinButton) {
      sfcPinButton.classList.toggle('active', sfcPinned);
      sfcPinButton.setAttribute('aria-pressed', String(sfcPinned));
    }
    if (showSfc) renderSfcPreview();
    if (editorMode === 'blocks') scheduleWorkspaceResize();
  }

  /** Coalesce rapid edits (typing, block drags) into one chart refresh. */
  function scheduleSfcRefresh() {
    if (!sfcPinned || (editorMode !== 'blocks' && editorMode !== 'text')) return;
    if (sfcRefreshTimer !== null) window.clearTimeout(sfcRefreshTimer);
    sfcRefreshTimer = window.setTimeout(() => {
      sfcRefreshTimer = null;
      if (sfcPinned && (editorMode === 'blocks' || editorMode === 'text')) renderSfcPreview();
    }, 250);
  }

  if (sfcPinButton) {
    sfcPinButton.addEventListener('click', () => {
      sfcPinned = !sfcPinned;
      try {
        window.localStorage.setItem(SFC_PIN_STORAGE_KEY, sfcPinned ? '1' : '0');
      } catch (_) {
        // Storage unavailable; the pin still applies for this session.
      }
      updateSfcCompanion();
    });
  }

  blocksModeButton.addEventListener('click', () => setEditorMode('blocks'));
  textModeButton.addEventListener('click', () => setEditorMode('text'));
  sfcModeButton.addEventListener('click', () => setEditorMode('sfc'));
  if (lcdModeButton) {
    lcdModeButton.addEventListener('click', () => setEditorMode('lcd'));
  }
  const debuggerModeButton = document.getElementById('debuggerModeBtn');
  if (debuggerModeButton) {
    debuggerModeButton.addEventListener('click', () => setEditorMode('debugger'));
  }

  // Code Gutter & Quick Reference Helpers (Studio 2.0)
  const textCodeGutter = document.getElementById('textCodeGutter');
  const textCodeHighlight = document.getElementById('textCodeHighlight');
  const textCodeHighlightInner = document.getElementById('textCodeHighlightInner');
  let currentGutterDiagnostics = new Map(); // lineNo -> [{ severity, message }]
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
    const scheduleFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb) => setTimeout(cb, 16);
    scheduleFn(() => {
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
    if (typeof KnexTextFormatter !== 'undefined' && typeof KnexTextFormatter.highlightKinexBasic === 'function') {
      textCodeHighlightInner.innerHTML = KnexTextFormatter.highlightKinexBasic(textEditor.value || '', errorLines);
    } else if (typeof KnexTextProgramming !== 'undefined' && typeof KnexTextProgramming.highlightCode === 'function') {
      textCodeHighlightInner.innerHTML = KnexTextProgramming.highlightCode(textEditor.value || '', errorLines);
    } else {
      textCodeHighlightInner.textContent = textEditor.value || '';
    }
    syncEditorScroll();
  }

  function updateCodeGutter() {
    if (!textCodeGutter || !textEditor) return;
    const lines = (textEditor.value || '').split('\n');
    const count = Math.max(1, lines.length);

    // Run semantic linter if available
    currentGutterDiagnostics.clear();
    if (typeof KnexTextFormatter !== 'undefined' && typeof KnexTextFormatter.lintKinexBasic === 'function') {
      const diags = KnexTextFormatter.lintKinexBasic(textEditor.value || '');
      for (const d of diags) {
        if (!currentGutterDiagnostics.has(d.line)) {
          currentGutterDiagnostics.set(d.line, []);
        }
        currentGutterDiagnostics.get(d.line).push(d);
      }
    }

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
      html += `<div class="gutter-line${diagClass}" data-line="${i}" title="${diagTitle ? diagTitle.replace(/"/g, '&quot;') : ''}">${i}</div>`;
    }
    textCodeGutter.innerHTML = html;
    updateCodeHighlighting();
  }

  // Gutter Tooltip Popover on Hover
  if (textCodeGutter) {
    textCodeGutter.addEventListener('mouseover', (e) => {
      const lineEl = e.target.closest('.gutter-line');
      if (!lineEl) return;
      const lineNo = parseInt(lineEl.getAttribute('data-line'), 10);
      const lineDiags = currentGutterDiagnostics.get(lineNo);
      if (!lineDiags || lineDiags.length === 0) return;

      if (!gutterTooltipEl) {
        gutterTooltipEl = document.createElement('div');
        gutterTooltipEl.className = 'gutter-tooltip';
        textCodeGutter.parentElement.appendChild(gutterTooltipEl);
      }
      const hasError = lineDiags.some(d => d.severity === 'error');
      gutterTooltipEl.className = `gutter-tooltip ${hasError ? 'gutter-tooltip-error' : 'gutter-tooltip-warning'}`;
      gutterTooltipEl.innerHTML = lineDiags.map(d => `<div><strong>${d.severity.toUpperCase()}:</strong> ${d.message}</div>`).join('');
      gutterTooltipEl.style.top = `${lineEl.offsetTop}px`;
      gutterTooltipEl.style.display = 'block';
    });

    textCodeGutter.addEventListener('mouseout', (e) => {
      if (gutterTooltipEl) {
        gutterTooltipEl.style.display = 'none';
      }
    });
  }

  // Format Code Action & Shortcut (Shift+Alt+F)
  const formatCodeBtn = document.getElementById('formatCodeBtn');
  function formatEditorCode() {
    if (!textEditor) return;
    const original = textEditor.value;
    let formatted = original;
    if (typeof KnexTextFormatter !== 'undefined' && typeof KnexTextFormatter.formatKinexBasic === 'function') {
      formatted = KnexTextFormatter.formatKinexBasic(original);
    } else if (typeof KnexTextProgramming !== 'undefined' && typeof KnexTextProgramming.formatCode === 'function') {
      formatted = KnexTextProgramming.formatCode(original);
    }

    if (formatted !== original) {
      const selStart = textEditor.selectionStart;
      const selEnd = textEditor.selectionEnd;
      const scrollPos = textEditor.scrollTop;

      textEditor.value = formatted;
      textEditor.selectionStart = Math.min(selStart, formatted.length);
      textEditor.selectionEnd = Math.min(selEnd, formatted.length);
      textEditor.scrollTop = scrollPos;

      textEditor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  if (formatCodeBtn) {
    formatCodeBtn.addEventListener('click', formatEditorCode);
  }

  // Keyboard shortcut Shift+Alt+F
  document.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.altKey && (e.key === 'F' || e.key === 'f')) {
      if (editorMode === 'text' || (textEditor && document.activeElement === textEditor)) {
        e.preventDefault();
        formatEditorCode();
      }
    }
  });

  if (textEditor) {
    textEditor.addEventListener('scroll', scheduleEditorScrollSync, { passive: true });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', scheduleEditorScrollSync, { passive: true });
  }

  const toggleSuggestionsBtn = document.getElementById('toggleSuggestionsBtn');
  const commandSuggestionsPanel = document.getElementById('commandSuggestionsPanel');
  if (toggleSuggestionsBtn && commandSuggestionsPanel) {
    toggleSuggestionsBtn.addEventListener('click', () => {
      commandSuggestionsPanel.classList.toggle('hidden');
      toggleSuggestionsBtn.textContent = commandSuggestionsPanel.classList.contains('hidden') ? 'SHOW REF ◀' : 'HIDE ▶';
    });
  }

  // Action Bar Menus & Live Dock Toggle (Studio 2.0)
  const libraryDropdownBtn = document.getElementById('libraryDropdownBtn');
  const libraryDropdownMenu = document.getElementById('libraryDropdownMenu');
  const packageDropdownBtn = document.getElementById('packageDropdownBtn');
  const packageDropdownMenu = document.getElementById('packageDropdownMenu');

  const closeDropdown = (menu) => {
    if (!menu) return;
    menu.classList.add('hidden');
    menu.style.left = '';
    menu.style.right = '';
    menu.style.maxWidth = '';
  };

  const clampDropdownMenu = (menu) => {
    if (!menu) return;
    menu.classList.remove('hidden');
    menu.style.left = '0px';
    menu.style.right = 'auto';
    menu.style.maxWidth = '';

    const vw = (typeof window !== 'undefined' && (window.innerWidth || (document.documentElement && document.documentElement.clientWidth))) || 1024;
    const padding = 12;

    const maxAvailableWidth = Math.max(260, vw - (padding * 2));
    menu.style.maxWidth = `${maxAvailableWidth}px`;

    const rect = menu.getBoundingClientRect();
    let offset = 0;

    // Shift left if right edge overflows viewport
    if (rect.right > vw - padding) {
      offset -= (rect.right - (vw - padding));
    }

    // Shift right if left edge underflows viewport left padding (never allow left clipping)
    if (rect.left + offset < padding) {
      offset += (padding - (rect.left + offset));
    }

    menu.style.left = `${Math.round(offset)}px`;
    menu.style.right = 'auto';
  };

  if (libraryDropdownBtn && libraryDropdownMenu) {
    libraryDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = libraryDropdownMenu.classList.contains('hidden');
      if (isHidden) {
        clampDropdownMenu(libraryDropdownMenu);
      } else {
        closeDropdown(libraryDropdownMenu);
      }
      closeDropdown(packageDropdownMenu);
    });
  }

  if (packageDropdownBtn && packageDropdownMenu) {
    packageDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = packageDropdownMenu.classList.contains('hidden');
      if (isHidden) {
        clampDropdownMenu(packageDropdownMenu);
      } else {
        closeDropdown(packageDropdownMenu);
      }
      closeDropdown(libraryDropdownMenu);
    });
  }

  document.addEventListener('click', (e) => {
    if (libraryDropdownMenu && !libraryDropdownMenu.contains(e.target) && e.target !== libraryDropdownBtn) {
      closeDropdown(libraryDropdownMenu);
    }
    if (packageDropdownMenu && !packageDropdownMenu.contains(e.target) && e.target !== packageDropdownBtn) {
      closeDropdown(packageDropdownMenu);
    }
  });

  window.addEventListener('resize', () => {
    if (libraryDropdownMenu && !libraryDropdownMenu.classList.contains('hidden')) {
      clampDropdownMenu(libraryDropdownMenu);
    }
    if (packageDropdownMenu && !packageDropdownMenu.classList.contains('hidden')) {
      clampDropdownMenu(packageDropdownMenu);
    }
  });

  const toggleHardwareDockBtn = document.getElementById('toggleHardwareDockBtn');
  const collapseHardwareDockBtn = document.getElementById('collapseHardwareDockBtn');
  const liveHardwareDock = document.getElementById('liveHardwareDock');

  const toggleDock = () => {
    if (liveHardwareDock) {
      const isHidden = liveHardwareDock.classList.toggle('hidden');
      if (toggleHardwareDockBtn) {
        toggleHardwareDockBtn.classList.toggle('active', !isHidden);
        toggleHardwareDockBtn.setAttribute('aria-pressed', String(!isHidden));
      }
      if (!isHidden && window.__knexTelemetryUi && typeof window.__knexTelemetryUi.invalidateCanvases === 'function') {
        window.__knexTelemetryUi.invalidateCanvases();
      }
      scheduleWorkspaceResize();
    }
  };

  if (toggleHardwareDockBtn) toggleHardwareDockBtn.addEventListener('click', toggleDock);
  if (collapseHardwareDockBtn) collapseHardwareDockBtn.addEventListener('click', toggleDock);

  directTab.addEventListener('click', () => selectTab(directTab));
  programmingTab.addEventListener('click', () => selectTab(programmingTab));

  if (!window.Blockly || !Blockly.JavaScript) {
    status.textContent = 'The block editor could not load. Check your internet connection and reload the page.';
    status.classList.add('text-rose-400');
    runButton.disabled = true;
    clearButton.disabled = true;
    return;
  }
  if (!window.KnexTextProgramming) {
    status.textContent = 'The text editor could not load. Reload the page and try again.';
    status.classList.add('text-rose-400');
    runButton.disabled = true;
    clearButton.disabled = true;
    return;
  }

  if (typeof KnexBlocks !== 'undefined' && KnexBlocks.registerBlocks) {
    KnexBlocks.registerBlocks(Blockly);
  }
  if (typeof KnexGenerators !== 'undefined' && KnexGenerators.registerGenerators) {
    KnexGenerators.registerGenerators(Blockly);
  }

  const toolbox = `
    <xml>
      <category name="Events &amp; Threads" colour="#ffab19">
        <block type="knex_start"></block>
        <block type="knex_thread_def"></block>
        <block type="knex_stop_thread"></block>
        <block type="knex_stop_all_threads"></block>
      </category>
      <category name="Drivetrain &amp; Motors" colour="#4c97ff">
        <block type="knex_drive_distance"></block>
        <block type="knex_turn_degrees"></block>
        <block type="knex_navigate_waypoint"></block>
        <block type="knex_motor_run"></block>
        <block type="knex_motor_rotations"></block>
        <block type="knex_motor_pair"></block>
        <block type="knex_stop_motors"></block>
      </category>
      <category name="Sensors &amp; Hardware" colour="#59c059">
        <block type="knex_sensor_value"></block>
        <block type="knex_button_value"></block>
        <block type="knex_light_value"></block>
        <block type="knex_timer_value"></block>
        <block type="knex_random_value"></block>
        <block type="knex_if_sensor_distance"></block>
        <block type="knex_if_sensor_color"></block>
        <block type="knex_if_sensor_light"></block>
        <block type="knex_sensor_led"></block>
        <block type="knex_sensor_gain"></block>
        <block type="knex_output_value"></block>
      </category>
      <category name="Display &amp; LCD" colour="#9966ff">
        <block type="knex_display_text"></block>
        <block type="knex_display_clear"></block>
        <block type="knex_display_image"></block>
      </category>
      <category name="Sound" colour="#cf63cf">
        <block type="knex_play_synth"></block>
        <block type="knex_synth_custom"></block>
        <block type="knex_play_note"></block>
        <block type="knex_tone"></block>
        <block type="knex_play_melody"></block>
        <block type="knex_play_sound"></block>
        <block type="knex_audio_cue"></block>
        <block type="knex_voice_say"></block>
        <block type="knex_sound_output"></block>
        <block type="knex_stop_sound"></block>
      </category>
      <category name="Control &amp; Loops" categorystyle="loop_category">
        <block type="knex_wait"></block>
        <block type="knex_repeat"></block>
        <block type="knex_while"></block>
        <block type="knex_loop_forever"></block>
        <block type="knex_loop_break"></block>
        <block type="knex_loop_continue"></block>
        <block type="controls_repeat_ext"></block>
        <block type="controls_whileUntil"></block>
        <block type="controls_for"></block>
        <block type="controls_flow_statements"></block>
      </category>
      <category name="Logic &amp; Variables" categorystyle="logic_category">
        <block type="knex_variable_set"></block>
        <block type="knex_array_decl"></block>
        <block type="knex_array_set"></block>
        <block type="knex_array_get"></block>
        <block type="knex_switch_case"></block>
        <block type="knex_if_variable"></block>
        <block type="knex_if_boolean"></block>
        <block type="controls_if"></block>
        <block type="logic_compare"></block>
        <block type="logic_operation"></block>
        <block type="logic_boolean"></block>
      </category>
      <category name="Math" categorystyle="math_category">
        <block type="math_number"></block>
        <block type="math_arithmetic"></block>
        <block type="math_number_property"></block>
      </category>
      <category name="Procedures" colour="#ff6680">
        <block type="knex_procedure_def"></block>
        <block type="knex_procedure_call"></block>
      </category>
    </xml>`;

  workspace = Blockly.inject(workspaceElement, {
    toolbox: Blockly.utils.xml.textToDom(toolbox),
    scrollbars: true,
    trashcan: true,
    sounds: false,
    zoom: {
      controls: true,
      wheel: true,
      startScale: 0.9,
      maxScale: 1.4,
      minScale: 0.5,
      scaleSpeed: 1.1
    }
  });
  window.addEventListener('resize', scheduleWorkspaceResize);
  window.addEventListener('knex:layout-resize', scheduleWorkspaceResize);
  scheduleWorkspaceResize();

  const starterProgram = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start" x="30" y="30">
        <statement name="DO">
          <block type="knex_motor_run">
            <field name="MOTOR">A</field>
            <field name="DIRECTION">fwd</field>
            <field name="SPEED">30</field>
            <next>
              <block type="knex_wait">
                <field name="SECONDS">1</field>
                <next>
                  <block type="knex_stop_motors"></block>
                </next>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>`;
  Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(starterProgram), workspace);
  textEditor.value = [
    'motor A forward 30',
    'wait 1',
    'stop'
  ].join('\n');
  setEditorMode('text', false);
  updateCodeGutter();

  function updateWorkspaceResourceEstimate() {
    if (!window.knexRobot || typeof window.knexRobot.updateResourceProfile !== 'function') return;
    try {
      let xmlText = '';
      if (editorMode === 'text') {
        const source = textEditor.value;
        if (!hasExecutableCode(source)) {
          xmlText = '<xml xmlns="https://developers.google.com/blockly/xml"></xml>';
        } else {
          const parsed = KnexTextProgramming.parse(source);
          xmlText = KnexTextProgramming.toBlocklyXml(parsed);
        }
      } else {
        xmlText = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
      }
      const varMatches = xmlText.match(/<block type="knex_variable_set">[\s\S]*?<field name="NAME">([^<]+)<\/field>/g) || [];
      const varNames = new Set();
      varMatches.forEach(m => {
        const nameMatch = m.match(/<field name="NAME">([^<]+)<\/field>/);
        if (nameMatch) varNames.add(nameMatch[1].trim().toLowerCase());
      });
      const threadMatches = xmlText.match(/<block type="knex_thread_def"/g) || [];
      const blockMatches = xmlText.match(/<block type="/g) || [];
      const audioMatches = xmlText.match(/<block type="knex_(?:play_note|tone|play_synth|synth_custom|play_melody|play_sound|sound_output)"/g) || [];
      const registersUsed = Math.min(16, varNames.size);
      const threadsUsed = Math.min(16, 1 + threadMatches.length);
      const bytecodeBytes = 136 + blockMatches.length * 10;
      const soundBytesUsed = audioMatches.length * 2048;
      const warnings = [];
      if (registersUsed >= 14) warnings.push(`High register pressure: ${registersUsed}/16 float registers in use.`);
      if (bytecodeBytes >= Math.floor(16384 * 0.8)) warnings.push(`High Flash bytecode usage: ${bytecodeBytes}/16384 B.`);
      window.knexRobot.updateResourceProfile({
        registersUsed,
        registersMax: 16,
        threadsUsed,
        threadsMax: 16,
        bytecodeBytes,
        bytecodeMax: 16384,
        soundClipsUsed: audioMatches.length,
        soundBytesUsed,
        soundBytesMax: 131072,
        warnings
      });
    } catch (_) {
      // Ignore transient syntax errors during typing
    }
  }

  function renderSfcPreview() {
    sfcPreviewFlow.replaceChildren();
    if (typeof KnexSfcModel === 'undefined' || typeof KnexSfcView === 'undefined') return;
    if (editorMode !== 'text') {
      const model = KnexSfcModel.buildSfcModel(workspace.getTopBlocks(true));
      KnexSfcView.render(model, sfcPreviewFlow, sfcPreviewStatus);
      return;
    }
    // KinexBasic is the source of truth in text mode (the block workspace is only synced on a mode
    // switch), so stage the text into a throwaway workspace to build the chart without touching it.
    let staged = null;
    try {
      const sourceText = textEditor.value;
      const parsed = hasExecutableCode(sourceText) ? KnexTextProgramming.parse(sourceText) : [];
      if (!parsed || parsed.length === 0) {
        if (sfcPreviewStatus) sfcPreviewStatus.textContent = 'Write a KinexBasic program to see its chart.';
        return;
      }
      staged = new Blockly.Workspace();
      Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(KnexTextProgramming.toBlocklyXml(parsed)), staged);
      const model = KnexSfcModel.buildSfcModel(staged.getTopBlocks(true));
      KnexSfcView.render(model, sfcPreviewFlow, sfcPreviewStatus);
    } catch (error) {
      if (sfcPreviewStatus) sfcPreviewStatus.textContent = `Chart paused until the program parses: ${error.message}`;
    } finally {
      if (staged) staged.dispose();
    }
  }

  // --- Visual 128x64 LCD Pixel Canvas & Sprite Studio Integration ---
  function initLcdStudio() {
    if (typeof KnexImageEditor === 'undefined') return;
    if (!lcdStudioEditor) {
      lcdStudioEditor = new KnexImageEditor({
        preset: 'robot_eyes_neutral',
        onFrameChanged: (frameIdx) => {
          updateLcdStudioFrameUi(frameIdx);
          renderLcdCanvas();
          mirrorToVirtualLcd();
        },
        onCanvasUpdated: (grid) => {
          renderLcdCanvas(grid);
          mirrorToVirtualLcd(grid);
        }
      });
    }
    if (!lcdStudioInitialized) {
      setupLcdStudioUi();
      lcdStudioInitialized = true;
    }
    updateLcdStudioFrameUi(lcdStudioEditor.activeFrameIndex);
    renderLcdCanvas();
    mirrorToVirtualLcd();
  }

  function getLcdThemePalette(theme = lcdStudioTheme) {
    switch (theme) {
      case 'amber':
        return { bg: '#180a01', dotOff: '#2e1403', dotOn: '#f59e0b', bezelBorder: 'border-amber-900/70', bezelBg: 'bg-amber-950/80' };
      case 'mono':
        return { bg: '#0b1120', dotOff: '#1e293b', dotOn: '#f8fafc', bezelBorder: 'border-slate-700/70', bezelBg: 'bg-slate-900/80' };
      case 'green':
      default:
        return { bg: '#041007', dotOff: '#0a2211', dotOn: '#22c55e', bezelBorder: 'border-emerald-900/70', bezelBg: 'bg-emerald-950/80' };
    }
  }

  function updateLcdStudioFrameUi(frameIdx) {
    const frameSelect = document.getElementById('lcdFrameSelect');
    if (frameSelect && frameSelect.value !== String(frameIdx)) {
      frameSelect.value = String(frameIdx);
    }
  }

  function renderLcdCanvas(gridOverride = null) {
    if (!lcdStudioEditor) return;
    const canvas = document.getElementById('lcdPixelCanvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    const grid = gridOverride || lcdStudioEditor.getActiveGrid();
    if (!grid) return;

    const palette = getLcdThemePalette(lcdStudioTheme);
    const pixelSize = 4; // 128 * 4 = 512, 64 * 4 = 256

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < 64; y++) {
      const row = grid[y];
      for (let x = 0; x < 128; x++) {
        if (row && row[x]) {
          ctx.fillStyle = palette.dotOn;
          ctx.fillRect(x * pixelSize, y * pixelSize, pixelSize, pixelSize);
        } else {
          ctx.fillStyle = palette.dotOff;
          ctx.fillRect(x * pixelSize, y * pixelSize, pixelSize - 1, pixelSize - 1);
        }
      }
    }
  }

  function mirrorToVirtualLcd(gridOverride = null) {
    if (!lcdStudioEditor || editorMode !== 'lcd') return;
    const virtualCanvas = document.getElementById('virtualLcdCanvas');
    if (!virtualCanvas || !virtualCanvas.getContext) return;
    const ctx = virtualCanvas.getContext('2d');
    const grid = gridOverride || lcdStudioEditor.getActiveGrid();
    if (!grid) return;

    const palette = getLcdThemePalette(lcdStudioTheme);
    const w = virtualCanvas.width;
    const h = virtualCanvas.height;
    const pixelW = w / 128;
    const pixelH = h / 64;

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);

    for (let y = 0; y < 64; y++) {
      const row = grid[y];
      for (let x = 0; x < 128; x++) {
        if (row && row[x]) {
          ctx.fillStyle = palette.dotOn;
          ctx.fillRect(Math.floor(x * pixelW), Math.floor(y * pixelH), Math.ceil(pixelW), Math.ceil(pixelH));
        }
      }
    }
  }

  function setupLcdStudioUi() {
    const frameSelect = document.getElementById('lcdFrameSelect');
    if (frameSelect && frameSelect.options.length === 0) {
      for (let i = 0; i < 32; i++) {
        const hex = '0x' + i.toString(16).toUpperCase().padStart(2, '0');
        const opt = new Option(`Frame ${i} (${hex})`, String(i));
        frameSelect.appendChild(opt);
      }
      frameSelect.addEventListener('change', () => {
        const idx = parseInt(frameSelect.value, 10);
        if (!isNaN(idx) && lcdStudioEditor) {
          lcdStudioEditor.setActiveFrame(idx);
        }
      });
    }

    const prevFrameBtn = document.getElementById('lcdPrevFrameBtn');
    if (prevFrameBtn) {
      prevFrameBtn.addEventListener('click', () => {
        if (!lcdStudioEditor) return;
        const next = (lcdStudioEditor.activeFrameIndex + 31) % 32;
        lcdStudioEditor.setActiveFrame(next);
      });
    }

    const nextFrameBtn = document.getElementById('lcdNextFrameBtn');
    if (nextFrameBtn) {
      nextFrameBtn.addEventListener('click', () => {
        if (!lcdStudioEditor) return;
        const next = (lcdStudioEditor.activeFrameIndex + 1) % 32;
        lcdStudioEditor.setActiveFrame(next);
      });
    }

    const copyFrameBtn = document.getElementById('lcdCopyFrameBtn');
    if (copyFrameBtn) {
      copyFrameBtn.addEventListener('click', () => {
        if (!lcdStudioEditor) return;
        const cur = lcdStudioEditor.activeFrameIndex;
        const targetStr = window.prompt(`Copy Frame ${cur} to destination frame (0..31):`, String((cur + 1) % 32));
        if (targetStr === null) return;
        const target = parseInt(targetStr, 10);
        if (!isNaN(target) && target >= 0 && target < 32) {
          lcdStudioEditor.copyFrame(cur, target);
          setLcdStudioStatus(`Copied Frame ${cur} to Frame ${target}.`);
        } else {
          setLcdStudioStatus(`Invalid target frame: must be between 0 and 31.`, 'warning');
        }
      });
    }

    const clearFrameBtn = document.getElementById('lcdClearFrameBtn');
    if (clearFrameBtn) {
      clearFrameBtn.addEventListener('click', () => {
        if (!lcdStudioEditor) return;
        lcdStudioEditor.clear(0);
        setLcdStudioStatus(`Frame ${lcdStudioEditor.activeFrameIndex} cleared.`);
      });
    }

    const presetSelect = document.getElementById('lcdPresetSelect');
    if (presetSelect) {
      presetSelect.addEventListener('change', () => {
        if (!lcdStudioEditor || !presetSelect.value) return;
        const presetName = presetSelect.value;
        const success = lcdStudioEditor.loadPreset(presetName);
        if (success) {
          setLcdStudioStatus(`Loaded preset stamp: ${presetName}.`);
        }
        presetSelect.value = '';
      });
    }

    const themeSelect = document.getElementById('lcdThemeSelect');
    if (themeSelect) {
      themeSelect.addEventListener('change', () => {
        lcdStudioTheme = themeSelect.value || 'green';
        const bezel = document.getElementById('lcdCanvasBezel');
        if (bezel) {
          bezel.classList.remove('theme-green', 'theme-amber', 'theme-mono');
          bezel.classList.add(`theme-${lcdStudioTheme}`);
        }
        renderLcdCanvas();
        mirrorToVirtualLcd();
      });
    }

    // Tools
    const toolButtons = document.querySelectorAll('.lcd-tool-btn');
    toolButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tool = btn.dataset.tool;
        if (!tool || !lcdStudioEditor) return;
        lcdStudioEditor.currentTool = tool;
        toolButtons.forEach((b) => b.classList.toggle('active', b === btn));
        setLcdStudioStatus(`Selected tool: ${tool}.`);
      });
    });

    const invertBtn = document.getElementById('lcdInvertBtn');
    if (invertBtn) {
      invertBtn.addEventListener('click', () => {
        if (lcdStudioEditor) {
          lcdStudioEditor.invert();
          setLcdStudioStatus('Inverted frame pixels.');
        }
      });
    }

    const bindShift = (btnId, dx, dy, desc) => {
      const btn = document.getElementById(btnId);
      if (btn) {
        btn.addEventListener('click', () => {
          if (lcdStudioEditor) {
            lcdStudioEditor.shift(dx, dy, true);
            setLcdStudioStatus(`Shifted pixels ${desc}.`);
          }
        });
      }
    };
    bindShift('lcdShiftUpBtn', 0, -1, 'up');
    bindShift('lcdShiftDownBtn', 0, 1, 'down');
    bindShift('lcdShiftLeftBtn', -1, 0, 'left');
    bindShift('lcdShiftRightBtn', 1, 0, 'right');

    const undoBtn = document.getElementById('lcdUndoBtn');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        if (lcdStudioEditor) {
          const success = lcdStudioEditor.undo();
          setLcdStudioStatus(success ? 'Undo successful.' : 'Nothing to undo.');
        }
      });
    }

    const redoBtn = document.getElementById('lcdRedoBtn');
    if (redoBtn) {
      redoBtn.addEventListener('click', () => {
        if (lcdStudioEditor) {
          const success = lcdStudioEditor.redo();
          setLcdStudioStatus(success ? 'Redo successful.' : 'Nothing to redo.');
        }
      });
    }

    // Animation Playback
    const playAnimBtn = document.getElementById('lcdPlayAnimBtn');
    const fpsInput = document.getElementById('lcdFpsInput');
    if (playAnimBtn) {
      playAnimBtn.addEventListener('click', () => {
        if (!lcdStudioEditor) return;
        if (lcdStudioEditor.isPlaying) {
          lcdStudioEditor.stopAnimation();
          playAnimBtn.classList.remove('bg-amber-800', 'text-amber-100');
          playAnimBtn.classList.add('bg-emerald-950/70', 'text-emerald-200');
          playAnimBtn.innerHTML = '<i data-lucide="play" class="w-3.5 h-3.5"></i><span>PLAY ANIMATION</span>';
          if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
          setLcdStudioStatus('Animation stopped.');
        } else {
          const fps = fpsInput ? Math.max(1, Math.min(15, parseInt(fpsInput.value, 10) || 4)) : 4;
          lcdStudioEditor.fps = fps;
          lcdStudioEditor.startAnimation(() => {
            updateLcdStudioFrameUi(lcdStudioEditor.activeFrameIndex);
          });
          playAnimBtn.classList.remove('bg-emerald-950/70', 'text-emerald-200');
          playAnimBtn.classList.add('bg-amber-800', 'text-amber-100');
          playAnimBtn.innerHTML = '<i data-lucide="square" class="w-3.5 h-3.5"></i><span>STOP ANIMATION</span>';
          if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
          setLcdStudioStatus(`Animation running at ${fps} FPS.`);
        }
      });
    }

    // Interactive Pixel Grid Canvas Pointer Drawing
    const canvas = document.getElementById('lcdPixelCanvas');
    const coordsBadge = document.getElementById('lcdCoordinatesBadge');
    if (canvas) {
      const getPixelCoords = (e) => {
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
        const clientY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
        const canvasX = (clientX - rect.left) * scaleX;
        const canvasY = (clientY - rect.top) * scaleY;
        const x = Math.max(0, Math.min(127, Math.floor(canvasX / 4)));
        const y = Math.max(0, Math.min(63, Math.floor(canvasY / 4)));
        return { x, y };
      };

      canvas.addEventListener('pointerdown', (e) => {
        if (!lcdStudioEditor) return;
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        const { x, y } = getPixelCoords(e);
        lcdStudioEditor.startPointerDraw(x, y);
      });

      canvas.addEventListener('pointermove', (e) => {
        const { x, y } = getPixelCoords(e);
        if (coordsBadge) {
          coordsBadge.textContent = `X: ${x}, Y: ${y}`;
        }
        if (lcdStudioEditor && lcdStudioEditor.isDrawing) {
          lcdStudioEditor.movePointerDraw(x, y);
        }
      });

      const handlePointerEnd = (e) => {
        if (lcdStudioEditor && lcdStudioEditor.isDrawing) {
          const { x, y } = getPixelCoords(e);
          lcdStudioEditor.endPointerDraw(x, y);
        }
        try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      };
      canvas.addEventListener('pointerup', handlePointerEnd);
      canvas.addEventListener('pointercancel', handlePointerEnd);

      canvas.addEventListener('pointerleave', () => {
        if (coordsBadge) coordsBadge.textContent = 'X: --, Y: --';
      });
    }

    // Code and Bytecode Export Bar
    const insertCodeBtn = document.getElementById('lcdInsertCodeBtn');
    if (insertCodeBtn) {
      insertCodeBtn.addEventListener('click', () => {
        if (!lcdStudioEditor) return;
        const frameIndex = lcdStudioEditor.activeFrameIndex;
        const snippet = `\ndisplay image ${frameIndex}\n`;

        // Switch to KinexBasic text mode first so the workspace synchronizes cleanly
        setEditorMode('text');

        if (textEditor) {
          const pos = textEditor.selectionStart !== undefined ? textEditor.selectionStart : textEditor.value.length;
          textEditor.value = textEditor.value.slice(0, pos) + snippet + textEditor.value.slice(pos);
          textEditor.selectionStart = textEditor.selectionEnd = pos + snippet.length;
          textEditor.focus();
          validateTextProgram();
          updateCodeGutter();
        }
        setProgramStatus(`Inserted 'display image ${frameIndex}' into KinexBasic code.`, 'success');
        setLcdStudioStatus(`Inserted 'display image ${frameIndex}' into program.`);
      });
    }

    const copyHexBtn = document.getElementById('lcdCopyHexBtn');
    if (copyHexBtn) {
      copyHexBtn.addEventListener('click', async () => {
        if (!lcdStudioEditor) return;
        const hex = lcdStudioEditor.toHex();
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(hex);
            setLcdStudioStatus(`Copied 1,024-byte hex array for Frame ${lcdStudioEditor.activeFrameIndex} to clipboard.`);
          } else {
            setLcdStudioStatus(`Hex: ${hex.slice(0, 32)}... (copy from console)`);
            console.log(`[KnexFlow LCD Frame ${lcdStudioEditor.activeFrameIndex} Hex]\n${hex}`);
          }
        } catch (_) {
          setLcdStudioStatus('Could not copy to clipboard; check console log.', 'warning');
          console.log(`[KnexFlow LCD Frame ${lcdStudioEditor.activeFrameIndex} Hex]\n${hex}`);
        }
      });
    }

    const downloadPngBtn = document.getElementById('lcdDownloadPngBtn');
    if (downloadPngBtn) {
      downloadPngBtn.addEventListener('click', () => {
        if (!lcdStudioEditor) return;
        const canvasEl = document.getElementById('lcdPixelCanvas');
        if (!canvasEl) return;
        const dataUrl = canvasEl.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `knex_lcd_frame_${lcdStudioEditor.activeFrameIndex}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setLcdStudioStatus(`Exported Frame ${lcdStudioEditor.activeFrameIndex} as PNG.`);
      });
    }

    const importImageInput = document.getElementById('lcdImportImageInput');
    if (importImageInput) {
      importImageInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file || !lcdStudioEditor) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          const img = new Image();
          img.onload = () => {
            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = 128;
            tempCanvas.height = 64;
            const tempCtx = tempCanvas.getContext('2d');
            tempCtx.fillStyle = '#ffffff';
            tempCtx.fillRect(0, 0, 128, 64);
            // Draw image scaled to fit 128x64 maintaining aspect ratio or fill
            tempCtx.drawImage(img, 0, 0, 128, 64);
            const imageData = tempCtx.getImageData(0, 0, 128, 64);
            lcdStudioEditor.loadFromImageData(imageData, 128, 'floyd-steinberg');
            setLcdStudioStatus(`Imported and dithered image into Frame ${lcdStudioEditor.activeFrameIndex}.`);
          };
          img.src = event.target.result;
        };
        reader.readAsDataURL(file);
        importImageInput.value = '';
      });
    }
  }

  function setLcdStudioStatus(msg, tone = 'normal') {
    const el = document.getElementById('lcdStudioStatus');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('text-rose-400', 'text-amber-300', 'text-emerald-300', 'text-slate-400');
    if (tone === 'warning') el.classList.add('text-amber-300');
    else if (tone === 'error') el.classList.add('text-rose-400');
    else el.classList.add('text-emerald-300');
  }

  workspace.addChangeListener(() => {
    if (editorMode === 'sfc') renderSfcPreview();
    else if (editorMode === 'blocks') scheduleSfcRefresh();
    if (editorMode === 'blocks') updateWorkspaceResourceEstimate();
  });

  function setProgramStatus(message, tone = 'normal') {
    status.textContent = message;
    status.classList.remove('text-rose-400', 'text-amber-300', 'text-emerald-300');
    if (tone === 'error') status.classList.add('text-rose-400');
    if (tone === 'warning') status.classList.add('text-amber-300');
    if (tone === 'success') status.classList.add('text-emerald-300');
  }

  window.addEventListener('knex:compiler-error', (ev) => {
    const diagnostic = ev ? ev.detail : null;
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
          textEditor.focus();
          textEditor.setSelectionRange(start, end);
        } catch (_) {}
      }
    }
  });

  function readSavedPrograms() {
    if (typeof KnexProgramRepository !== 'undefined' && KnexProgramRepository.readSavedPrograms) {
      return KnexProgramRepository.readSavedPrograms();
    }
    const stored = window.localStorage.getItem(PROGRAM_STORAGE_KEY);
    if (!stored) return [];
    const programs = JSON.parse(stored);
    if (!Array.isArray(programs) || programs.some(program => {
      if (!program || typeof program.name !== 'string' ||
          typeof program.updatedAt !== 'string' ||
          (program.sourceText !== undefined && typeof program.sourceText !== 'string') ||
          (program.editorMode !== undefined && !['blocks', 'text'].includes(program.editorMode))) {
        return true;
      }
      const textDraft = program.editorMode === 'text' && typeof program.sourceText === 'string';
      return typeof program.xml !== 'string' && !textDraft;
    })) {
      throw new Error('Saved program data is invalid. Export anything important before clearing browser storage.');
    }
    return programs;
  }

  function refreshSavedPrograms(selectedName = savedProgramSelect.value) {
    const programs = readSavedPrograms().sort((a, b) => a.name.localeCompare(b.name));
    savedProgramSelect.replaceChildren(new Option('Select a saved program', ''));
    programs.forEach(program => {
      savedProgramSelect.add(new Option(program.name, program.name));
    });
    if (programs.some(program => program.name === selectedName)) {
      savedProgramSelect.value = selectedName;
    }
    loadProgramButton.disabled = !savedProgramSelect.value;
    duplicateProgramButton.disabled = !savedProgramSelect.value;
    deleteProgramButton.disabled = !savedProgramSelect.value;
  }

  function workspaceToText(sourceWorkspace = workspace) {
    if (window.KnexTextXmlCompiler && typeof window.KnexTextXmlCompiler.workspaceToText === 'function') {
      return window.KnexTextXmlCompiler.workspaceToText(sourceWorkspace);
    }
    if (window.KnexTextProgramming && typeof window.KnexTextProgramming.workspaceToText === 'function') {
      return window.KnexTextProgramming.workspaceToText(sourceWorkspace);
    }
    throw new Error('KnexTextXmlCompiler is required to decompile workspace to text.');
  }

  function workspaceXmlToText(xmlDom) {
    if (window.KnexTextXmlCompiler && typeof window.KnexTextXmlCompiler.workspaceXmlToText === 'function') {
      return window.KnexTextXmlCompiler.workspaceXmlToText(xmlDom);
    }
    if (window.KnexTextProgramming && typeof window.KnexTextProgramming.workspaceXmlToText === 'function') {
      return window.KnexTextProgramming.workspaceXmlToText(xmlDom);
    }
    throw new Error('KnexTextXmlCompiler is required to decompile workspace XML to text.');
  }

  function getCurrentWorkspaceXml() {
    if (editorMode === 'text') {
      const source = textEditor.value;
      if (!hasExecutableCode(source)) {
        return '<xml xmlns="https://developers.google.com/blockly/xml"></xml>';
      }
      return KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(source));
    }
    return Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
  }

  function validateTextProgram() {
    textDiagnostics.classList.remove('text-rose-400', 'text-emerald-300', 'text-slate-400');
    try {
      if (!hasExecutableCode(textEditor.value)) {
        textDiagnostics.textContent = 'Empty program · Enter commands to begin or switch to Blocks.';
        textDiagnostics.classList.add('text-slate-400');
        return true;
      }
      const program = KnexTextProgramming.parse(textEditor.value);
      const commandCount = program.filter(node => node.type !== 'procedure-definition').length;
      function containsBrowserColourPredicate(nodes) {
        return nodes.some(node =>
          node.type === 'runtime-if-color' ||
          node.type === 'runtime-if-light' ||
          /\b(?:color|colour)\s*\(/i.test(node.source || '') ||
          containsBrowserColourPredicate(node.body || []) ||
          containsBrowserColourPredicate(node.thenBody || []) ||
          containsBrowserColourPredicate(node.elseBody || [])
        );
      }
      const browserColourPredicate = containsBrowserColourPredicate(program);
      textDiagnostics.textContent = browserColourPredicate
        ? `Valid program · ${commandCount} top-level command(s). Browser-calibrated colour/light predicates require a connected controller; package uploads reject them.`
        : `Valid program · ${commandCount} top-level command(s). Supported commands only; execution uses the same Blockly/compiler pipeline.`;
      textDiagnostics.classList.add('text-emerald-300');
      return true;
    } catch (error) {
      textDiagnostics.textContent = error.message;
      textDiagnostics.classList.add('text-rose-400');
      return false;
    }
  }

  function getCurrentLineRange() {
    const start = textEditor.value.lastIndexOf('\n', textEditor.selectionStart - 1) + 1;
    const endIndex = textEditor.value.indexOf('\n', textEditor.selectionStart);
    return { start, end: endIndex === -1 ? textEditor.value.length : endIndex };
  }

  function renderCompletions() {
    completionList.classList.remove('hidden');
    const { start } = getCurrentLineRange();
    const line = textEditor.value.slice(start, textEditor.selectionStart);
    let suggestions = KnexTextProgramming.getCompletions(line);
    if (!suggestions.length && (completionActive || !line.trim())) {
      suggestions = KnexTextProgramming.getCompletions('');
    }
    const displaySuggestions = suggestions.slice(0, 30);
    completionList.replaceChildren();
    selectedCompletion = -1;
    textEditor.removeAttribute('aria-activedescendant');
    if (!displaySuggestions.length) {
      const emptyState = document.createElement('p');
      emptyState.className = 'px-2 py-2 text-xs text-slate-500';
      emptyState.textContent = line.trim()
        ? 'No matching command suggestions.'
        : 'No suggestions available.';
      completionList.append(emptyState);
      return;
    }
    displaySuggestions.forEach((suggestion, index) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.id = `text-completion-${index}`;
      option.className = 'block w-full rounded px-2 py-1.5 text-left font-mono text-xs text-slate-200 hover:bg-slate-800 focus:bg-slate-800';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = suggestion;
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => {
        completionActive = false;
        completionActivateButton.setAttribute('aria-pressed', 'false');
        applyCompletion(suggestion);
      });
      completionList.append(option);
    });
  }

  function selectCompletion(index) {
    const options = Array.from(completionList.querySelectorAll('[role="option"]'));
    if (index < 0 || index >= options.length) return;
    selectedCompletion = index;
    options.forEach((option, optionIndex) => {
      const selected = optionIndex === selectedCompletion;
      option.setAttribute('aria-selected', String(selected));
      option.classList.toggle('bg-slate-800', selected);
    });
    textEditor.setAttribute('aria-activedescendant', options[selectedCompletion].id);
    if (typeof options[selectedCompletion].scrollIntoView === 'function') {
      options[selectedCompletion].scrollIntoView({ block: 'nearest' });
    }
  }

  function activateCompletions() {
    completionActive = true;
    completionActivateButton.setAttribute('aria-pressed', 'true');
    completionList.classList.remove('hidden');
    renderCompletions();
    selectCompletion(0);
  }

  completionActivateButton.addEventListener('click', () => {
    textEditor.focus();
    activateCompletions();
  });

  function applyCompletion(suggestion) {
    const { start, end } = getCurrentLineRange();
    const currentLine = textEditor.value.slice(start, end);
    const lineStart = textEditor.value.slice(start, textEditor.selectionStart);
    const indent = lineStart.match(/^\s*/)[0];

    // If the line already has content that is not a prefix of the suggestion,
    // and the cursor is at the end of the line, append as a new line!
    if (currentLine.trim() && !suggestion.toLowerCase().startsWith(currentLine.trim().toLowerCase()) && textEditor.selectionStart === end) {
      const replacement = `\n${indent}${suggestion}`;
      textEditor.setRangeText(replacement, end, end, 'end');
    } else {
      const replacement = `${indent}${suggestion}`;
      textEditor.setRangeText(replacement, start, end, 'end');
    }

    textEditor.dispatchEvent(new Event('input', { bubbles: true }));
    textEditor.focus();
  }

  textEditor.addEventListener('input', () => {
    validateTextProgram();
    updateCodeGutter();
    updateWorkspaceResourceEstimate();
    completionActive = false;
    completionActivateButton.setAttribute('aria-pressed', 'false');
    renderCompletions();
    scheduleTextDraftRecovery();
    scheduleSfcRefresh();
  });

  function showTextDraftRecovery(draft) {
    textDraftRecoverySummary.textContent =
      `A local recovery copy${draft.programName ? ` for "${draft.programName}"` : ''} was saved ${new Date(draft.updatedAt).toLocaleString()}.`;
    textDraftRecoveryPanel.hidden = false;
  }

  function saveTextDraftRecovery() {
    textDraftRecoveryTimer = null;
    const draft = KnexTextDraftRecovery.createDraft(
      textEditor.value,
      programNameInput.value.trim()
    );
    window.localStorage.setItem(TEXT_DRAFT_RECOVERY_KEY, JSON.stringify(draft));
    showTextDraftRecovery(draft);
  }

  function scheduleTextDraftRecovery() {
    window.clearTimeout(textDraftRecoveryTimer);
    textDraftRecoveryTimer = window.setTimeout(() => {
      try {
        saveTextDraftRecovery();
      } catch (error) {
        setProgramStatus(`Could not save local text recovery copy: ${error.message}`, 'error');
      }
    }, 400);
  }

  try {
    const storedDraft = window.localStorage.getItem(TEXT_DRAFT_RECOVERY_KEY);
    if (storedDraft) showTextDraftRecovery(KnexTextDraftRecovery.parseDraft(storedDraft));
  } catch (error) {
    setProgramStatus(`Could not read local text recovery copy: ${error.message}`, 'error');
  }

  restoreTextDraftButton.addEventListener('click', () => {
    try {
      const storedDraft = window.localStorage.getItem(TEXT_DRAFT_RECOVERY_KEY);
      if (!storedDraft) throw new Error('The local recovery copy is no longer available.');
      const draft = KnexTextDraftRecovery.parseDraft(storedDraft);
      textEditor.value = draft.sourceText;
      if (draft.programName) programNameInput.value = draft.programName;
      setEditorMode('text', false);
      textEditor.focus();
      validateTextProgram();
      setProgramStatus('Restored the local text recovery copy. It has not been run or uploaded.', 'success');
    } catch (error) {
      setProgramStatus(`Could not restore local text recovery copy: ${error.message}`, 'error');
    }
  });

  discardTextDraftButton.addEventListener('click', () => {
    try {
      window.localStorage.removeItem(TEXT_DRAFT_RECOVERY_KEY);
      window.clearTimeout(textDraftRecoveryTimer);
      textDraftRecoveryTimer = null;
      textDraftRecoveryPanel.hidden = true;
      setProgramStatus('Discarded the local text recovery copy.', 'success');
    } catch (error) {
      setProgramStatus(`Could not discard local text recovery copy: ${error.message}`, 'error');
    }
  });

  window.addEventListener('pagehide', () => {
    if (textDraftRecoveryTimer !== null) {
      window.clearTimeout(textDraftRecoveryTimer);
      try {
        saveTextDraftRecovery();
      } catch (error) {
        setProgramStatus(`Could not save local text recovery copy: ${error.message}`, 'error');
      }
    }
  });
  textEditor.addEventListener('click', () => {
    if (!completionActive) renderCompletions();
  });
  textEditor.addEventListener('keyup', () => {
    if (!completionActive) renderCompletions();
  });
  textEditor.addEventListener('keydown', event => {
    const options = Array.from(completionList.querySelectorAll('[role="option"]'));
    if (event.altKey && !event.ctrlKey && !event.metaKey &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const result = KnexTextEditorHelpers.moveSelectedLines(
        textEditor.value,
        textEditor.selectionStart,
        textEditor.selectionEnd,
        event.key === 'ArrowUp' ? -1 : 1
      );
      if (result.text !== textEditor.value) {
        textEditor.value = result.text;
        textEditor.setSelectionRange(result.selectionStart, result.selectionEnd);
        textEditor.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === '/') {
      event.preventDefault();
      const result = KnexTextEditorHelpers.toggleLineComments(
        textEditor.value,
        textEditor.selectionStart,
        textEditor.selectionEnd
      );
      textEditor.value = result.text;
      textEditor.setSelectionRange(result.selectionStart, result.selectionEnd);
      textEditor.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if ((event.ctrlKey || event.metaKey) &&
        (event.key === ' ' || event.key === 'Spacebar' || event.code === 'Space')) {
      event.preventDefault();
      event.stopPropagation();
      activateCompletions();
      return;
    }
    if (event.key === 'Escape') {
      completionActive = false;
      completionActivateButton.setAttribute('aria-pressed', 'false');
      selectedCompletion = -1;
      textEditor.removeAttribute('aria-activedescendant');
      options.forEach(option => {
        option.setAttribute('aria-selected', 'false');
        option.classList.remove('bg-slate-800');
      });
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!completionActive || !options.length) return;
      event.preventDefault();
      const nextIndex = selectedCompletion < 0
        ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
        : (selectedCompletion + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
      selectCompletion(nextIndex);
      return;
    }
    if (event.key === 'Tab' && completionActive && options.length) {
      event.preventDefault();
      const index = selectedCompletion < 0 ? 0 : selectedCompletion;
      completionActive = false;
      completionActivateButton.setAttribute('aria-pressed', 'false');
      applyCompletion(options[index].textContent);
      return;
    }
    if (event.key === 'Enter' && completionActive && options.length) {
      event.preventDefault();
      const index = selectedCompletion < 0 ? 0 : selectedCompletion;
      completionActive = false;
      completionActivateButton.setAttribute('aria-pressed', 'false');
      applyCompletion(options[index].textContent);
      return;
    }
    if (event.key === 'Enter') {
      completionActive = false;
      completionActivateButton.setAttribute('aria-pressed', 'false');
      if (textEditor.selectionStart === textEditor.selectionEnd) {
        const cursor = textEditor.selectionStart;
        const lineStart = textEditor.value.lastIndexOf('\n', cursor - 1) + 1;
        const lineEndIndex = textEditor.value.indexOf('\n', cursor);
        const lineEnd = lineEndIndex === -1 ? textEditor.value.length : lineEndIndex;
        const linePrefix = textEditor.value.slice(lineStart, cursor);
        const lineSuffix = textEditor.value.slice(cursor, lineEnd);
        if (!lineSuffix.trim()) {
          event.preventDefault();
          const indentation = KnexTextEditorHelpers.getNewlineIndent(textEditor.value, cursor);
          const terminator = KnexTextEditorHelpers.getExplicitBlockTerminator(linePrefix);
          if (terminator) {
            const currentIndent = linePrefix.match(/^[ \t]*/)[0];
            const insertion = `\n${indentation}\n${currentIndent}${terminator}`;
            textEditor.setRangeText(insertion, cursor, cursor, 'end');
            textEditor.setSelectionRange(cursor + 1 + indentation.length, cursor + 1 + indentation.length);
          } else {
            textEditor.setRangeText(`\n${indentation}`, cursor, cursor, 'end');
          }
          textEditor.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const start = textEditor.selectionStart;
      const end = textEditor.selectionEnd;
      if (event.shiftKey || start !== end) {
        const result = KnexTextEditorHelpers.changeLineIndentation(
          textEditor.value,
          start,
          end,
          event.shiftKey
        );
        textEditor.value = result.text;
        textEditor.setSelectionRange(result.selectionStart, result.selectionEnd);
      } else {
        textEditor.setRangeText('    ', start, end, 'end');
      }
      textEditor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  function validateProgramXml(xmlText) {
    if (typeof xmlText !== 'string' || xmlText.length === 0 || xmlText.length > 1024 * 1024) {
      throw new Error('Program XML must be present and smaller than 1 MB.');
    }
    const xmlDom = Blockly.utils.xml.textToDom(xmlText);
    if (xmlDom.tagName.toLowerCase() !== 'xml') {
      throw new Error('The selected file is not a Blockly XML program.');
    }

    const stagingWorkspace = new Blockly.Workspace();
    try {
      Blockly.Xml.domToWorkspace(xmlDom, stagingWorkspace);
    } finally {
      stagingWorkspace.dispose();
    }
    return xmlDom;
  }

  function saveProgram(name, xml, overwrite = false, source = null) {
    if (typeof KnexProgramRepository !== 'undefined' && KnexProgramRepository.saveProgram) {
      const saved = KnexProgramRepository.saveProgram(name, xml, overwrite, source);
      if (saved) refreshSavedPrograms(name);
      return saved;
    }
    const programs = readSavedPrograms();
    const existingIndex = programs.findIndex(program => program.name === name);
    if (existingIndex !== -1 && !overwrite && !window.confirm(`Replace saved program "${name}"?`)) {
      return false;
    }
    const entry = {
      name,
      xml,
      updatedAt: new Date().toISOString(),
      editorMode: source === null ? 'blocks' : 'text',
      ...(source === null ? {} : { sourceText: source })
    };
    if (existingIndex === -1) programs.push(entry);
    else programs[existingIndex] = entry;
    window.localStorage.setItem(PROGRAM_STORAGE_KEY, JSON.stringify(programs));
    refreshSavedPrograms(name);
    return true;
  }

  try {
    refreshSavedPrograms('');
  } catch (error) {
    setProgramStatus(`Could not read saved programs: ${error.message}`, 'error');
  }

  savedProgramSelect.addEventListener('change', () => {
    loadProgramButton.disabled = !savedProgramSelect.value;
    duplicateProgramButton.disabled = !savedProgramSelect.value;
    deleteProgramButton.disabled = !savedProgramSelect.value;
    if (savedProgramSelect.value) programNameInput.value = savedProgramSelect.value;
  });

  duplicateProgramButton.addEventListener('click', () => {
    const name = savedProgramSelect.value;
    if (!name) return;
    try {
      if (typeof KnexProgramRepository !== 'undefined' && KnexProgramRepository.duplicateProgram) {
        const duplicate = KnexProgramRepository.duplicateProgram(name);
        refreshSavedPrograms(duplicate.name);
        setProgramStatus(`Created "${duplicate.name}" as a copy of "${name}". Load it to edit; the original is unchanged.`, 'success');
      } else {
        const programs = readSavedPrograms();
        const program = programs.find(item => item.name === name);
        if (!program) throw new Error('The selected saved program was not found.');
        const duplicateName = KnexProgramLibraryBackup.createDuplicateName(
          program.name,
          programs.map(item => item.name)
        );
        programs.push({ ...program, name: duplicateName, updatedAt: new Date().toISOString() });
        window.localStorage.setItem(PROGRAM_STORAGE_KEY, JSON.stringify(programs));
        refreshSavedPrograms(duplicateName);
        setProgramStatus(`Created "${duplicateName}" as a copy of "${name}". Load it to edit; the original is unchanged.`, 'success');
      }
    } catch (error) {
      setProgramStatus(`Could not duplicate program: ${error.message}`, 'error');
    }
  });

  saveProgramButton.addEventListener('click', () => {
    const name = programNameInput.value.trim();
    if (!name) {
      setProgramStatus('Enter a name before saving the program.', 'warning');
      programNameInput.focus();
      return;
    }
    try {
      let source = editorMode === 'text'
        ? textEditor.value
        : null;
      let xml;
      let draftError = null;
      if (source === null) {
        try {
          source = workspaceToText();
          xml = hasExecutableCode(source)
            ? KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(source))
            : Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
        } catch (error) {
          source = null;
          draftError = error;
          xml = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
        }
      } else {
        try {
          xml = getCurrentWorkspaceXml();
        } catch (error) {
          if (!(error instanceof SyntaxError || error instanceof RangeError)) throw error;
          xml = '';
          draftError = error;
        }
      }
      if (saveProgram(name, xml, false, source)) {
        if (draftError) {
          setProgramStatus(
            source === null
              ? `Saved "${name}" as a Blocks-only program; it cannot yet be represented in the text language: ${draftError.message}`
              : `Saved "${name}" as a text draft. Fix the syntax before running or uploading: ${draftError.message}`,
            'warning'
          );
        } else {
          setProgramStatus(`Saved "${name}" with text as its source in this browser.`, 'success');
        }
      }
    } catch (error) {
      setProgramStatus(`Could not save program: ${error.message}`, 'error');
    }
  });

  loadProgramButton.addEventListener('click', () => {
    const name = savedProgramSelect.value;
    if (!name) return;
    try {
      const program = readSavedPrograms().find(item => item.name === name);
      if (!program) throw new Error('The selected saved program was not found.');
      if (program.editorMode === 'text' && typeof program.sourceText === 'string') {
        textEditor.value = program.sourceText;
        setEditorMode('text', false);
        textEditor.dispatchEvent(new Event('input', { bubbles: true }));
        programNameInput.value = name;
        setProgramStatus(`Loaded "${name}" in the text editor.`, 'success');
        return;
      }
      const xmlDom = validateProgramXml(program.xml);
      let sourceText = null;
      let conversionError = null;
      try {
        sourceText = workspaceXmlToText(xmlDom);
      } catch (error) {
        conversionError = error;
      }
      if (sourceText !== null) {
        textEditor.value = sourceText;
        const canonicalXml = hasExecutableCode(sourceText)
          ? KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(sourceText))
          : '<xml xmlns="https://developers.google.com/blockly/xml"></xml>';
        workspace.clear();
        Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(canonicalXml), workspace);
        setEditorMode('text', false);
        textEditor.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        textEditor.value = '';
        setEditorMode('blocks', false);
        workspace.clear();
        Blockly.Xml.domToWorkspace(xmlDom, workspace);
      }
      programNameInput.value = name;
      setProgramStatus(
        sourceText !== null
          ? `Loaded "${name}" in Text mode. Its Blocks view is generated from the text source.`
          : `Loaded "${name}" in Blocks mode; text conversion is not yet supported: ${conversionError.message}`,
        sourceText !== null ? 'success' : 'warning'
      );
      scheduleWorkspaceResize();
    } catch (error) {
      setProgramStatus(`Could not load program: ${error.message}`, 'error');
    }
  });

  deleteProgramButton.addEventListener('click', () => {
    const name = savedProgramSelect.value;
    if (!name || !window.confirm(`Delete saved program "${name}"?`)) return;
    try {
      if (typeof KnexProgramRepository !== 'undefined' && KnexProgramRepository.deleteProgram) {
        KnexProgramRepository.deleteProgram(name);
      } else {
        const programs = readSavedPrograms().filter(program => program.name !== name);
        window.localStorage.setItem(PROGRAM_STORAGE_KEY, JSON.stringify(programs));
      }
      refreshSavedPrograms('');
      if (programNameInput.value.trim() === name) programNameInput.value = '';
      setProgramStatus(`Deleted "${name}".`, 'success');
    } catch (error) {
      setProgramStatus(`Could not delete program: ${error.message}`, 'error');
    }
  });

  if (exportProjectButton) {
    exportProjectButton.addEventListener('click', () => {
      try {
        if (typeof KnexProjectBundler === 'undefined') {
          throw new Error('KnexProjectBundler is not loaded.');
        }
        const name = (programNameInput.value.trim() || 'knex-project')
          .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');

        let kinexbasic = textEditor ? textEditor.value : '';
        let blocklyXml = '';
        try {
          blocklyXml = getCurrentWorkspaceXml();
        } catch (_) {}

        if (editorMode === 'blocks' && !kinexbasic.trim() && blocklyXml) {
          try {
            const dom = Blockly.utils.xml.textToDom(blocklyXml);
            kinexbasic = workspaceXmlToText(dom);
          } catch (_) {}
        }

        const lcdFrames = [];
        if (lcdStudioEditor && Array.isArray(lcdStudioEditor.frames) && typeof KnexImageEditor !== 'undefined') {
          for (let i = 0; i < lcdStudioEditor.frames.length; i++) {
            const grid = lcdStudioEditor.frames[i];
            if (grid && grid.some(p => p !== 0)) {
              const hex = Array.from(KnexImageEditor.encodeBitmapFrame(grid))
                .map(b => b.toString(16).padStart(2, '0')).join('');
              lcdFrames.push({ frame: i, hex });
            }
          }
        }

        let arena = undefined;
        if (window.knexVirtualArena) {
          try {
            const arenaConfig = typeof window.knexVirtualArena.getConfig === 'function'
              ? window.knexVirtualArena.getConfig()
              : {};
            arena = {
              preset: arenaConfig.preset || 'slalom',
              drivetrain: arenaConfig.drivetrain,
              robotPose: arenaConfig.robotPose,
              obstacles: arenaConfig.obstacles
            };
          } catch (_) {}
        }

        const slot = programUploadSlot ? Number(programUploadSlot.value) || 0 : 0;
        const bundle = KnexProjectBundler.createProjectBundle({
          metadata: {
            name: programNameInput.value.trim() || 'Untitled Project',
            targetSlot: slot,
            targetDevice: 'KNEX-ControlBox-PIC16F1527'
          },
          program: {
            editorMode: editorMode === 'blocks' ? 'blocks' : 'text',
            kinexbasic: kinexbasic,
            blocklyXml: blocklyXml
          },
          assets: {
            lcdFrames: lcdFrames,
            audioTracks: []
          },
          arena: arena
        });

        const json = JSON.stringify(bundle, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const download = document.createElement('a');
        download.href = url;
        download.download = `${name}.knexproj`;
        download.click();
        URL.revokeObjectURL(url);
        setProgramStatus(`Exported project "${name}.knexproj".`, 'success');
      } catch (error) {
        setProgramStatus(`Could not export project: ${error.message}`, 'error');
      }
    });
  }

  if (importProjectButton && importProjectFile) {
    importProjectButton.addEventListener('click', () => importProjectFile.click());
    importProjectFile.addEventListener('change', async () => {
      const file = importProjectFile.files[0];
      importProjectFile.value = '';
      if (!file) return;

      try {
        if (typeof KnexProjectBundler === 'undefined') {
          throw new Error('KnexProjectBundler is not loaded.');
        }
        const text = await file.text();
        const bundle = KnexProjectBundler.parseProjectBundle(text);

        const name = bundle.metadata && bundle.metadata.name
          ? bundle.metadata.name
          : file.name.replace(/\.knexproj$/i, '').slice(0, 60);

        const pMode = bundle.program.editorMode || 'text';
        const kinexbasic = bundle.program.kinexbasic || '';
        const blocklyXml = bundle.program.blocklyXml || '';

        let xmlToSave = blocklyXml;
        let textToSave = kinexbasic;

        if (textToSave && !xmlToSave && window.KnexTextProgramming) {
          try {
            xmlToSave = hasExecutableCode(textToSave)
              ? KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(textToSave))
              : '<xml xmlns="https://developers.google.com/blockly/xml"></xml>';
          } catch (_) {}
        } else if (xmlToSave && !textToSave) {
          try {
            const dom = Blockly.utils.xml.textToDom(xmlToSave);
            textToSave = workspaceXmlToText(dom);
          } catch (_) {}
        }

        saveProgram(name, xmlToSave || '<xml xmlns="https://developers.google.com/blockly/xml"></xml>', false, textToSave);

        programNameInput.value = name;
        if (pMode === 'text' && textToSave) {
          textEditor.value = textToSave;
          if (xmlToSave) {
            workspace.clear();
            try {
              Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xmlToSave), workspace);
            } catch (_) {}
          }
          setEditorMode('text', false);
          textEditor.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (xmlToSave) {
          workspace.clear();
          Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xmlToSave), workspace);
          if (textToSave) textEditor.value = textToSave;
          setEditorMode('blocks', false);
        }

        if (bundle.assets && Array.isArray(bundle.assets.lcdFrames) && bundle.assets.lcdFrames.length > 0) {
          if (!lcdStudioEditor && typeof KnexImageEditor !== 'undefined') {
            initLcdStudio();
          }
          if (lcdStudioEditor && typeof KnexImageEditor !== 'undefined') {
            for (const item of bundle.assets.lcdFrames) {
              if (item.hex && Number.isInteger(item.frame) && item.frame >= 0 && item.frame < 32) {
                const hexMatches = item.hex.match(/.{1,2}/g);
                if (hexMatches) {
                  const bytes = new Uint8Array(hexMatches.map(b => parseInt(b, 16)));
                  lcdStudioEditor.frames[item.frame] = KnexImageEditor.decodeBitmapFrame(bytes);
                }
              }
            }
            renderLcdCanvas();
            mirrorToVirtualLcd();
          }
        }

        if (bundle.arena && window.knexVirtualArena && typeof window.knexVirtualArena.loadConfig === 'function') {
          try {
            window.knexVirtualArena.loadConfig(bundle.arena);
          } catch (_) {}
        }

        setProgramStatus(`Opened project "${name}.knexproj" successfully.`, 'success');
        scheduleWorkspaceResize();
      } catch (error) {
        setProgramStatus(`Could not open project: ${error.message}`, 'error');
      }
    });
  }

  exportProgramButton.addEventListener('click', () => {
    try {
      const name = (programNameInput.value.trim() || 'knex-program')
        .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
      const blob = new Blob([getCurrentWorkspaceXml()], { type: 'application/xml' });
      const url = URL.createObjectURL(blob);
      const download = document.createElement('a');
      download.href = url;
      download.download = `${name}.xml`;
      download.click();
      URL.revokeObjectURL(url);
      setProgramStatus(`Exported "${name}.xml".`, 'success');
    } catch (error) {
      setProgramStatus(`Could not export program: ${error.message}`, 'error');
    }
  });

  importProgramButton.addEventListener('click', () => importProgramFile.click());
  importProgramFile.addEventListener('change', async () => {
    const file = importProgramFile.files[0];
    importProgramFile.value = '';
    if (!file) return;

    try {
      const xmlText = await file.text();
      const xmlDom = validateProgramXml(xmlText);
      const fallbackName = file.name.replace(/\.xml$/i, '').slice(0, 60);
      const name = (programNameInput.value.trim() || fallbackName).trim();
      if (!name) throw new Error('Enter a name for the imported program.');
      let sourceText = null;
      let conversionError = null;
      try {
        sourceText = workspaceXmlToText(xmlDom);
      } catch (error) {
        conversionError = error;
      }
      const importedXml = (sourceText === null || !hasExecutableCode(sourceText))
        ? Blockly.Xml.domToText(xmlDom)
        : KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(sourceText));
      if (!saveProgram(name, importedXml, false, sourceText)) return;
      if (sourceText !== null) {
        textEditor.value = sourceText;
        workspace.clear();
        Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(importedXml), workspace);
        setEditorMode('text', false);
        textEditor.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        textEditor.value = '';
        setEditorMode('blocks', false);
        workspace.clear();
        Blockly.Xml.domToWorkspace(xmlDom, workspace);
      }
      programNameInput.value = name;
      setProgramStatus(
        sourceText !== null
          ? `Imported "${name}" into Text mode. Its Blocks view is generated from the text source.`
          : `Imported "${name}" in Blocks mode; text conversion is not yet supported: ${conversionError.message}`,
        sourceText !== null ? 'success' : 'warning'
      );
      scheduleWorkspaceResize();
    } catch (error) {
      setProgramStatus(`Could not import program: ${error.message}`, 'error');
    }
  });

  backupProgramLibraryButton.addEventListener('click', () => {
    try {
      const backup = KnexProgramLibraryBackup.createBackup(readSavedPrograms());
      const date = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const download = document.createElement('a');
      download.href = url;
      download.download = `knexflow-library-${date}.json`;
      download.click();
      URL.revokeObjectURL(url);
      setProgramStatus(`Backed up ${backup.programs.length} saved program${backup.programs.length === 1 ? '' : 's'}.`, 'success');
    } catch (error) {
      setProgramStatus(`Could not back up program library: ${error.message}`, 'error');
    }
  });

  restoreProgramLibraryButton.addEventListener('click', () => restoreProgramLibraryFile.click());
  restoreProgramLibraryFile.addEventListener('change', async () => {
    const file = restoreProgramLibraryFile.files[0];
    restoreProgramLibraryFile.value = '';
    if (!file) return;

    try {
      if (file.size > 10 * 1024 * 1024) {
        throw new Error('Library backup must be smaller than 10 MB.');
      }
      const backup = KnexProgramLibraryBackup.parseBackup(JSON.parse(await file.text()));
      backup.forEach(program => {
        if (program.xml) validateProgramXml(program.xml);
      });

      const currentPrograms = readSavedPrograms();
      if (!window.confirm(
        `Restore ${backup.length} saved program${backup.length === 1 ? '' : 's'}? ` +
        `This will replace the current library of ${currentPrograms.length}.`
      )) return;

      if (typeof KnexProgramRepository !== 'undefined' && KnexProgramRepository.restorePrograms) {
        KnexProgramRepository.restorePrograms(backup);
      } else {
        window.localStorage.setItem(PROGRAM_STORAGE_KEY, JSON.stringify(backup));
      }
      refreshSavedPrograms('');
      setProgramStatus(`Restored ${backup.length} saved program${backup.length === 1 ? '' : 's'} from "${file.name}".`, 'success');
    } catch (error) {
      setProgramStatus(`Could not restore program library: ${error.message}`, 'error');
    }
  });

  function setUploadStatus(message, tone = 'normal') {
    programUploadStatus.textContent = message;
    programUploadStatus.classList.remove('text-rose-400', 'text-amber-300', 'text-emerald-300', 'text-slate-400');
    const toneClass = {
      error: 'text-rose-400',
      warning: 'text-amber-300',
      success: 'text-emerald-300',
      normal: 'text-slate-400'
    }[tone];
    programUploadStatus.classList.add(toneClass);
  }

  function getUploadFailureMessage(error) {
    const message = error && error.message ? error.message : String(error);
    if (/acknowledgement timed out|received a non-success controller response/i.test(message)) {
      return `Transfer interrupted (${message}). The program area may contain a partial transfer; do not run it. Reconnect and verify the target before trying again.`;
    }
    if (/Controller (?:did not report a program stored|returned incomplete .* metadata|reports .* in slot)/i.test(message)) {
      return `Upload could not be verified (${message}). Do not run the slot; check its contents on the controller before retrying.`;
    }
    return message;
  }

  uploadProgramButton.addEventListener('click', () => {
    if (!window.knexRobot || !window.knexRobot.isReady()) {
      setUploadStatus('Connect the physical controller before uploading a program.', 'warning');
      return;
    }
    compiledProgramFile.click();
  });

  stageDevelopmentProgramButton.addEventListener('click', () => {
    if (!window.knexRobot || !window.knexRobot.isPhysicalControllerConnected()) {
      setUploadStatus('Connect the physical controller over USB before staging a development program.', 'warning');
      return;
    }
    developmentProgramFile.click();
  });

  compileUploadProgramButton.addEventListener('click', async () => {
    if (!window.knexRobot || !window.knexRobot.isPhysicalControllerConnected()) {
      setUploadStatus('Connect the physical controller over USB before compiling and uploading.', 'warning');
      return;
    }

    const slot = Number(programUploadSlot.value);
    const name = (programNameInput.value.trim() || 'Blockly Program').slice(0, 25);
    if (!window.confirm(`Compile "${name}" using the local official compiler and upload it to slot ${slot}? Any existing program in this slot will be replaced. The program will not start.`)) {
      setUploadStatus('Compile and upload cancelled; controller slot was not changed.', 'warning');
      return;
    }

    compileUploadProgramButton.disabled = true;
    uploadProgramButton.disabled = true;
    setUploadStatus(`Compiling supported ${editorMode === 'text' ? 'text commands' : 'Blockly blocks'} with the local official compiler...`);
    try {
      const manifest = await window.knexRobot.compileBlocklyWorkspace(getCurrentWorkspaceXml(), name);
      const prepared = window.knexRobot.prepareCompiledProgramPackage(manifest, slot);
      setUploadStatus(`Compiler succeeded. Uploading "${prepared.name}" to slot ${prepared.slot}...`);
      const result = await window.knexRobot.storeCompiledProgram(
        prepared.slot,
        prepared.compiledProgram
      );
      const soundNote = prepared.soundCount > 0 ? ` (${prepared.soundCount} ISD2130 sound asset(s))` : '';
      setUploadStatus(
        `Compiled, uploaded, and verified "${prepared.name}" in slot ${result.slot}${soundNote}${result.nameVerified ? '' : ' (controller confirmed slot presence; name metadata was incomplete)'}. Start the program on the Control Box to run it.`,
        'success'
      );
    } catch (error) {
      setUploadStatus(`Compile/upload failed: ${getUploadFailureMessage(error)}`, 'error');
    } finally {
      compileUploadProgramButton.disabled = false;
      uploadProgramButton.disabled = false;
    }
  });

  if (runDevelopmentProgramButton) {
    runDevelopmentProgramButton.addEventListener('click', async () => {
      if (!window.knexRobot || !window.knexRobot.isPhysicalControllerConnected()) {
        setUploadStatus('Connect the physical controller over USB before running on the brick.', 'warning');
        return;
      }

      const name = (programNameInput.value.trim() || 'Blockly Program').slice(0, 25);
      runDevelopmentProgramButton.disabled = true;
      setUploadStatus(`Compiling "${name}" with ISD2130 audio for direct hardware execution...`);
      try {
        const manifest = await window.knexRobot.compileBlocklyWorkspace(getCurrentWorkspaceXml(), name);
        const prepared = window.knexRobot.prepareCompiledProgramPackage(manifest, -1);
        setUploadStatus(`Uploading to Development Slot 255 (${prepared.soundCount} sound asset(s))...`);
        const result = await window.knexRobot.runDevelopmentProgram(prepared.compiledProgram);
        const soundMsg = prepared.soundCount > 0 ? ` with ${prepared.soundCount} sound asset(s)` : '';
        setUploadStatus(
          `Executing "${prepared.name}" on Control Box (Slot 255)${soundMsg}! Audio playing on onboard speaker.`,
          'success'
        );
        if (packageDropdownMenu) closeDropdown(packageDropdownMenu);
      } catch (error) {
        setUploadStatus(`Hardware execution failed: ${getUploadFailureMessage(error)}`, 'error');
      } finally {
        runDevelopmentProgramButton.disabled = false;
      }
    });
  }

  compiledProgramFile.addEventListener('change', async () => {
    const file = compiledProgramFile.files && compiledProgramFile.files[0];
    compiledProgramFile.value = '';
    if (!file) return;

    uploadProgramButton.disabled = true;
    setUploadStatus(`Validating compiler package "${file.name}"...`);
    try {
      const manifest = JSON.parse(await file.text());
      const prepared = window.knexRobot.prepareCompiledProgramPackage(
        manifest,
        Number(programUploadSlot.value)
      );
      const confirmation = `Upload "${prepared.name}" to controller slot ${prepared.slot}? Any existing program in this slot will be replaced. The program will not start automatically.`;
      if (!window.confirm(confirmation)) {
        setUploadStatus('Upload cancelled; controller slot was not changed.', 'warning');
        return;
      }

      setUploadStatus(`Uploading "${prepared.name}" to slot ${prepared.slot}...`);
      const result = await window.knexRobot.storeCompiledProgram(
        prepared.slot,
        prepared.compiledProgram
      );
      setUploadStatus(
        `Uploaded and verified "${prepared.name}" in slot ${result.slot} (${prepared.soundCount} sound asset(s))${result.nameVerified ? '' : ' (controller confirmed slot presence; name metadata was incomplete)'}. It is stored, not started.`,
        'success'
      );
    } catch (error) {
      setUploadStatus(`Upload failed: ${getUploadFailureMessage(error)}`, 'error');
    } finally {
      uploadProgramButton.disabled = false;
    }
  });

  developmentProgramFile.addEventListener('change', async () => {
    const file = developmentProgramFile.files && developmentProgramFile.files[0];
    developmentProgramFile.value = '';
    if (!file) return;

    stageDevelopmentProgramButton.disabled = true;
    setUploadStatus(`Validating development-program package "${file.name}"...`);
    try {
      const manifest = JSON.parse(await file.text());
      const prepared = window.knexRobot.prepareCompiledProgramPackage(manifest, -1);
      if (!window.confirm(
        `Stage "${prepared.name}" in the controller's temporary development-program area? This replaces that area, does not alter stored slots 0–9, and will not start the program. The controller must report its interpreter stopped.`
      )) {
        setUploadStatus('Development-program staging cancelled; controller memory was not changed.', 'warning');
        return;
      }

      setUploadStatus(`Staging "${prepared.name}" in the development-program area. This does not start it...`);
      const result = await window.knexRobot.stageDevelopmentProgram(prepared.compiledProgram);
      stagedDevelopmentStartProfile = result.startProfile;
      setUploadStatus(
        `Staged "${prepared.name}" in the development-program area (${result.soundLength} sound bytes). The controller did not provide readback verification, and the program was not started.`,
        'success'
      );
      startStagedDevelopmentProgramButton.classList.remove('hidden');
    } catch (error) {
      setUploadStatus(`Development-program staging failed: ${getUploadFailureMessage(error)}`, 'error');
    } finally {
      stageDevelopmentProgramButton.disabled = false;
    }
  });

  startStagedDevelopmentProgramButton.addEventListener('click', async () => {
    if (!window.knexRobot || !window.knexRobot.isPhysicalControllerConnected()) {
      setUploadStatus('Reconnect the physical controller and stage the development package again before starting.', 'warning');
      startStagedDevelopmentProgramButton.classList.add('hidden');
      return;
    }
    const confirmation = stagedDevelopmentStartProfile === 'ab-fixture-diagnostic'
      ? 'Start the exact, hash-verified A/B fixture diagnostic once? Confirm motors A and B are fixed to a stable fixture, have bare unloaded shafts, and can move only in the clear area; ports C and D are disconnected. The program commands A and B forward at 40% for 1 second, then sends stop-all. A controller stall could prevent that stop; keep the physical power switch accessible. Program contents cannot be read back. Do not retry if acknowledgment is uncertain.'
      : 'Start the staged development program exactly once? Confirm every motor is physically unplugged. This starts execution and cannot verify the program contents by readback. Do not retry if the acknowledgment times out.';
    if (!window.confirm(confirmation)) {
      setUploadStatus('One-time development-program start cancelled; the program was not started.', 'warning');
      return;
    }

    startStagedDevelopmentProgramButton.disabled = true;
    try {
      const result = await window.knexRobot.startStagedDevelopmentProgramOnce();
      stagedDevelopmentStartProfile = null;
      setUploadStatus(
        `The controller acknowledged one start request for "${result.name}". Execution and physical motor behavior are not independently verified; no further start or resume was sent.`,
        'warning'
      );
    } catch (error) {
      setUploadStatus(
        error.startRequestSent === false
          ? `Start command was not sent (${error.message}). Restage and reconfirm before any new attempt.`
          : `One-time start was not confirmed (${error.message}). Treat execution as uncertain; do not retry.`,
        'error'
      );
    } finally {
      stagedDevelopmentStartProfile = null;
      startStagedDevelopmentProgramButton.classList.add('hidden');
      startStagedDevelopmentProgramButton.disabled = false;
    }
  });

  let activeController = null;
  let runningProgram = null;

  function waitProgram(seconds, signal) {
    if (signal.aborted) return Promise.reject(new Error('Program stopped.'));
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', handleAbort);
        resolve();
      }, seconds * 1000);
      function handleAbort() {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', handleAbort);
        reject(new Error('Program stopped.'));
      }
      signal.addEventListener('abort', handleAbort, { once: true });
    });
  }

  runButton.addEventListener('click', async () => {
    if (!window.knexRobot || !window.knexRobot.isReady()) {
      status.textContent = 'Connect using USB HID or enable the simulator before running a program.';
      status.classList.add('text-amber-300');
      return;
    }

    let executionWorkspace = workspace;
    let temporaryWorkspace = null;
    if (editorMode === 'text') {
      try {
        const textXml = Blockly.utils.xml.textToDom(getCurrentWorkspaceXml());
        temporaryWorkspace = new Blockly.Workspace();
        Blockly.Xml.domToWorkspace(textXml, temporaryWorkspace);
        executionWorkspace = temporaryWorkspace;
        const sourceLines = (textEditor.value || '').split('\n');
        const activeLineNums = [];
        sourceLines.forEach((rawLine, idx) => {
          const trimmed = rawLine.trim();
          if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//') && !/^(?:endif|endwhile|endfor|endrepeat|endswitch|else)\b/i.test(trimmed)) {
            activeLineNums.push(idx + 1);
          }
        });
        const execBlocks = executionWorkspace.getAllBlocks(true).filter(b => b.type !== 'knex_start');
        execBlocks.forEach((blk, idx) => {
          if (idx < activeLineNums.length) {
            blk.lineNumber = activeLineNums[idx];
          }
        });
      } catch (error) {
        setProgramStatus(`Text program error: ${error.message}`, 'error');
        return;
      }
    }

    if (window.knexRobot && Array.isArray(window.knexRobot.traceHistory)) {
      window.knexRobot.traceHistory.length = 0;
    }

    const hasAudioSynthBlocks = executionWorkspace.getAllBlocks(false).some(block =>
      ['knex_play_note', 'knex_tone', 'knex_play_synth', 'knex_synth_custom', 'knex_play_melody', 'knex_audio_cue', 'knex_voice_say'].includes(block.type)
    );
    const code = Blockly.JavaScript.workspaceToCode(executionWorkspace);
    if (temporaryWorkspace) temporaryWorkspace.dispose();
    if (!code.trim()) {
      status.textContent = 'Add a "when program starts" block and connect blocks beneath it.';
      status.classList.add('text-amber-300');
      return;
    }

    activeController = new AbortController();
    const signal = activeController.signal;
    runButton.disabled = true;
    stopButton.disabled = false;
    status.classList.remove('text-rose-400', 'text-amber-300');
    status.textContent = hasAudioSynthBlocks && window.knexRobot.isPhysicalControllerConnected && window.knexRobot.isPhysicalControllerConnected()
      ? 'Program running (audio previews in browser; use Compile & Upload for physical Control Box speaker)...'
      : 'Program running...';

    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const execute = new AsyncFunction(
      'knexRobot',
      'waitProgram',
      'signal',
      'evaluateNumericExpression',
      'evaluateRuntimeCondition',
      code
    );
    runningProgram = execute(
      window.knexRobot,
      waitProgram,
      signal,
      KnexTextProgramming.evaluateRuntimeExpression,
      KnexTextProgramming.evaluateRuntimeCondition
    );

    try {
      await runningProgram;
      status.textContent = hasAudioSynthBlocks && window.knexRobot.isPhysicalControllerConnected && window.knexRobot.isPhysicalControllerConnected()
        ? 'Program finished. Use "Compile & Upload" below to flash audio to the Control Box speaker.'
        : 'Program finished.';
    } catch (error) {
      if (signal.aborted) {
        status.textContent = 'Program stopped.';
      } else {
        status.textContent = `Program error: ${error.message}`;
        status.classList.add('text-rose-400');
      }
    } finally {
      if (window.knexRobot && typeof window.knexRobot.clearTrace === 'function') {
        window.knexRobot.clearTrace();
      }
      try {
        await window.knexRobot.stopAll();
      } catch (error) {
        status.textContent = `Could not stop motors: ${error.message}`;
        status.classList.add('text-rose-400');
      }
      activeController = null;
      runningProgram = null;
      runButton.disabled = false;
      stopButton.disabled = true;
    }
  });

  stopButton.addEventListener('click', () => {
    if (activeController) activeController.abort();
  });

  window.addEventListener('knex:emergency-stop', () => {
    if (activeController) activeController.abort();
  });

  clearButton.addEventListener('click', () => {
    if (activeController) activeController.abort();
    if (editorMode === 'text') {
      textEditor.value = '';
      workspace.clear();
      textSourceSnapshot = null;
      textWorkspaceSnapshot = null;
      validateTextProgram();
      completionList.classList.remove('hidden');
      renderCompletions();
    } else {
      workspace.clear();
      textSourceSnapshot = null;
      textWorkspaceSnapshot = null;
    }
    status.classList.remove('text-rose-400', 'text-amber-300');
    status.textContent = 'Workspace cleared.';
    updateWorkspaceResourceEstimate();
  });

  if (typeof window !== 'undefined') {
    window.__knexWorkspace = workspace;
    window.__knexSfcPreview = renderSfcPreview;
    window.__knexLcdStudio = {
      getEditor: () => lcdStudioEditor,
      render: renderLcdCanvas,
      mirror: mirrorToVirtualLcd,
      init: initLcdStudio,
      buildImageArea: () => {
        if (!lcdStudioEditor || typeof lcdStudioEditor.buildImageArea !== 'function') return null;
        return lcdStudioEditor.buildImageArea();
      },
      getImageAreaBase64: () => {
        if (!lcdStudioEditor || typeof lcdStudioEditor.buildImageArea !== 'function') return null;
        const res = lcdStudioEditor.buildImageArea();
        if (!res || res.usableLength === 0) return null;
        let binary = '';
        for (let i = 0; i < res.area.byteLength; i++) binary += String.fromCharCode(res.area[i]);
        return { imageArea: btoa(binary), imageLength: res.usableLength };
      }
    };
    window.getCurrentWorkspaceXml = getCurrentWorkspaceXml;
  }
  updateWorkspaceResourceEstimate();
});
