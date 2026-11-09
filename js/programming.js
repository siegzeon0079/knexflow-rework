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
  const sfcPreviewPanel = document.getElementById('sfcPreviewPanel');
  const sfcPreviewStatus = document.getElementById('sfcPreviewStatus');
  const sfcPreviewFlow = document.getElementById('sfcPreviewFlow');
  const ldModeButton = document.getElementById('ldModeBtn');
  const ldWorkbenchPanel = document.getElementById('ldWorkbenchPanel');
  const ldDiagramContainer = document.getElementById('ldDiagramContainer');
  const ldIoTableContainer = document.getElementById('ldIoTableContainer');
  const ldCircuitSelector = document.getElementById('ldCircuitSelector');
  const ldCycleStepBtn = document.getElementById('ldCycleStepBtn');
  const ldCycleRunBtn = document.getElementById('ldCycleRunBtn');
  const ldResetBtn = document.getElementById('ldResetBtn');
  const ldTranspileBtn = document.getElementById('ldTranspileBtn');
  const ldScanRateBadge = document.getElementById('ldScanRateBadge');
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
  let activeLdDiagram = null;
  let isLdPreset = false;
  let ldScanInterval = null;
  let ldSimState = {};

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
    if (showProgramming) scheduleWorkspaceResize();
  }

  function setEditorMode(mode, synchronize = true) {
    if (!synchronize) {
      textSourceSnapshot = null;
      textWorkspaceSnapshot = null;
    }
    if (synchronize && mode !== editorMode && workspace) {
      try {
        const transpiler = window.KnexLdTranspiler || (typeof KnexLdTranspiler !== 'undefined' ? KnexLdTranspiler : null);
        if (mode === 'text') {
          if (editorMode === 'ladder') {
            if (!isLdPreset && activeLdDiagram && transpiler && activeLdDiagram.rungs && activeLdDiagram.rungs.length > 0) {
              textEditor.value = transpiler.ldToKinexBasic(activeLdDiagram, { scanRateHz: 50, speed: 100 });
              textSourceSnapshot = null;
              textWorkspaceSnapshot = null;
            }
          } else {
            const currentXml = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
            if (textWorkspaceSnapshot !== null && currentXml === textWorkspaceSnapshot) {
              textEditor.value = textSourceSnapshot;
            } else {
              textEditor.value = workspaceToText();
            }
            textSourceSnapshot = null;
            textWorkspaceSnapshot = null;
          }
        } else if (editorMode === 'text') {
          const sourceText = textEditor.value;
          if (mode === 'ladder') {
            syncLdFromCurrentProgram();
          } else {
            const xml = KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(sourceText));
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
        } else if (editorMode === 'ladder') {
          if (!isLdPreset && activeLdDiagram && transpiler && activeLdDiagram.rungs && activeLdDiagram.rungs.length > 0) {
            const xml = transpiler.ldToBlocklyXml(activeLdDiagram, { scanRateHz: 50, speed: 100 });
            workspace.clear();
            Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xml), workspace);
          }
        } else if (mode === 'ladder') {
          syncLdFromCurrentProgram();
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
    sfcPreviewPanel.classList.toggle('hidden', mode !== 'sfc');
    if (ldWorkbenchPanel) ldWorkbenchPanel.classList.toggle('hidden', mode !== 'ladder');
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
    if (ldModeButton) {
      ldModeButton.classList.toggle('active', mode === 'ladder');
      ldModeButton.setAttribute('aria-pressed', String(mode === 'ladder'));
    }
    blocksModeButton.setAttribute('aria-pressed', String(mode === 'blocks'));
    textModeButton.setAttribute('aria-pressed', String(textMode));
    sfcModeButton.setAttribute('aria-pressed', String(mode === 'sfc'));
    if (!textMode) {
      completionList.classList.add('hidden');
      if (mode === 'blocks') scheduleWorkspaceResize();
      if (mode === 'sfc') renderSfcPreview();
      if (mode === 'ladder') {
        initLdWorkbench();
      } else {
        stopLdScanLoop();
      }
    } else {
      stopLdScanLoop();
      completionList.classList.remove('hidden');
      textEditor.focus();
      validateTextProgram();
      renderCompletions();
      updateCodeGutter();
    }
  }

  blocksModeButton.addEventListener('click', () => setEditorMode('blocks'));
  textModeButton.addEventListener('click', () => setEditorMode('text'));
  sfcModeButton.addEventListener('click', () => setEditorMode('sfc'));
  if (ldModeButton) {
    ldModeButton.addEventListener('click', () => setEditorMode('ladder'));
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

  function syncEditorScroll() {
    if (!textEditor) return;
    if (textCodeGutter) {
      textCodeGutter.scrollTop = textEditor.scrollTop;
    }
    if (textCodeHighlight) {
      textCodeHighlight.scrollTop = textEditor.scrollTop;
      textCodeHighlight.scrollLeft = textEditor.scrollLeft;
    }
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

  textEditor.addEventListener('scroll', syncEditorScroll);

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

  if (libraryDropdownBtn && libraryDropdownMenu) {
    libraryDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      libraryDropdownMenu.classList.toggle('hidden');
      if (packageDropdownMenu) packageDropdownMenu.classList.add('hidden');
    });
  }

  if (packageDropdownBtn && packageDropdownMenu) {
    packageDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      packageDropdownMenu.classList.toggle('hidden');
      if (libraryDropdownMenu) libraryDropdownMenu.classList.add('hidden');
    });
  }

  document.addEventListener('click', (e) => {
    if (libraryDropdownMenu && !libraryDropdownMenu.contains(e.target) && e.target !== libraryDropdownBtn) {
      libraryDropdownMenu.classList.add('hidden');
    }
    if (packageDropdownMenu && !packageDropdownMenu.contains(e.target) && e.target !== packageDropdownBtn) {
      packageDropdownMenu.classList.add('hidden');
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
      if (editorMode === 'ladder' && activeLdDiagram && !isLdPreset) {
        const transpiler = window.KnexLdTranspiler || (typeof KnexLdTranspiler !== 'undefined' ? KnexLdTranspiler : null);
        xmlText = transpiler ? transpiler.ldToBlocklyXml(activeLdDiagram, { scanRateHz: 50, speed: 100 }) : '';
      } else if (editorMode === 'text') {
        const parsed = KnexTextProgramming.parse(textEditor.value);
        xmlText = KnexTextProgramming.toBlocklyXml(parsed);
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
    const topBlocks = workspace.getTopBlocks(true);
    const model = KnexSfcModel.buildSfcModel(topBlocks);
    KnexSfcView.render(model, sfcPreviewFlow, sfcPreviewStatus);
  }

  // --- IEC 61131-3 Ladder Diagram (LD) Studio Integration ---
  function updatePresetNoticeUI() {
    const badge = document.getElementById('ldPresetNoticeBadge');
    const applyBtn = document.getElementById('ldApplyToWorkspaceBtn');
    if (badge) badge.classList.toggle('hidden', !isLdPreset);
    if (applyBtn) applyBtn.classList.toggle('hidden', !isLdPreset);
  }

  function syncLdFromCurrentProgram() {
    isLdPreset = false;
    stopLdScanLoop();
    const transpiler = window.KnexLdTranspiler || (typeof KnexLdTranspiler !== 'undefined' ? KnexLdTranspiler : null);
    try {
      let source = '';
      if (editorMode === 'text' && textEditor) {
        source = textEditor.value;
      } else if (workspace) {
        source = workspaceToText();
      }
      if (transpiler && source && source.trim().length > 0) {
        const decompiled = transpiler.kinexBasicToLd(source, { name: 'Workspace Program' });
        if (decompiled && decompiled.rungs && decompiled.rungs.length > 0) {
          activeLdDiagram = decompiled;
        } else {
          activeLdDiagram = new KnexLdModel.LadderDiagram({
            title: 'Workspace Program',
            description: 'Connected to active workspace'
          });
        }
      } else {
        activeLdDiagram = new KnexLdModel.LadderDiagram({
          title: 'Workspace Program',
          description: 'Connected to active workspace'
        });
      }
    } catch (_) {
      activeLdDiagram = new KnexLdModel.LadderDiagram({
        title: 'Workspace Program',
        description: 'Connected to active workspace'
      });
    }
    ldSimState = { '%I1.1': false, '%I1.2': false, '%I1.3': false, '%I1.4': false, '%Q0.0': false, '%Q0.1': false };
    if (ldCircuitSelector) ldCircuitSelector.value = 'workspace';
    updatePresetNoticeUI();
    renderLdWorkbench();
  }

  function initLdWorkbench() {
    if (!ldDiagramContainer) return;
    if (typeof KnexLdModel === 'undefined' || typeof KnexLdView === 'undefined') return;
    if (!activeLdDiagram) {
      syncLdFromCurrentProgram();
    } else {
      updatePresetNoticeUI();
      renderLdWorkbench();
    }
  }

  function loadLdCircuitPreset(presetName) {
    if (typeof KnexLdModel === 'undefined') return;
    stopLdScanLoop();
    isLdPreset = true;
    if (presetName === 'timer-delay') {
      activeLdDiagram = KnexLdModel.createTimerDelayedStart({ delayMs: 1500 });
      ldSimState = { '%I1.1': false, '%Q0.0': false, StartPB: false, MotorA: false };
    } else if (presetName === 'counter-station') {
      activeLdDiagram = KnexLdModel.createConveyorCounter({ targetCount: 5 });
      ldSimState = { '%I1.1': false, '%I1.2': false, '%Q0.0': false, '%Q0.1': false, PartSensor: false, ResetPB: false, ConveyorM: false, GateSolenoid: false };
    } else if (presetName === 'sorting-cell') {
      activeLdDiagram = KnexLdModel.createSortingCellInterlock();
      ldSimState = { '%I1.1': false, '%I1.2': false, '%I1.3': false, '%I1.4': false, '%Q0.0': false, '%Q0.1': false, EStopPB: true, StartPB: false, PartSensor: false, DefectSensor: false, FeedMtr: false, DivertSol: false };
    } else if (presetName === 'two-hand-safety') {
      activeLdDiagram = KnexLdModel.createTwoHandSafety({ maxDiscrepancyMs: 500 });
      ldSimState = { '%I1.1': false, '%I1.2': false, '%Q0.0': false, LeftPB: false, RightPB: false, PressMtr: false };
    } else {
      activeLdDiagram = KnexLdModel.create3WireMotorStarter();
      ldSimState = { '%I1.1': false, '%I1.2': false, '%Q0.0': false, StartPB: false, StopPB: false, MotorA: false };
    }
    updatePresetNoticeUI();
    renderLdWorkbench();
  }

  function renderLdWorkbench() {
    if (!ldDiagramContainer || !activeLdDiagram || typeof KnexLdView === 'undefined') return;
    ldDiagramContainer.replaceChildren();
    KnexLdView.render(activeLdDiagram, ldDiagramContainer, {
      onToggleTag: (tag) => {
        toggleTagInState(tag);
        stepLdScanCycle(0);
      },
      onDeleteRung: (rung, index) => {
        if (!activeLdDiagram || !activeLdDiagram.rungs) return;
        activeLdDiagram.rungs.splice(index, 1);
        isLdPreset = false;
        if (ldCircuitSelector) ldCircuitSelector.value = 'custom';
        updatePresetNoticeUI();
        renderLdWorkbench();
      },
      onCycleContactType: (contact) => {
        const order = ['NO', 'NC', 'RISING', 'FALLING'];
        const currentIdx = order.indexOf(contact.type || 'NO');
        contact.type = order[(currentIdx + 1) % order.length];
        isLdPreset = false;
        if (ldCircuitSelector) ldCircuitSelector.value = 'custom';
        updatePresetNoticeUI();
        stepLdScanCycle(0);
        renderLdWorkbench();
      },
      onCycleCoilType: (coil) => {
        const order = ['NORMAL', 'NEGATED', 'SET', 'RESET'];
        const currentIdx = order.indexOf(coil.type || 'NORMAL');
        coil.type = order[(currentIdx + 1) % order.length];
        isLdPreset = false;
        if (ldCircuitSelector) ldCircuitSelector.value = 'custom';
        updatePresetNoticeUI();
        stepLdScanCycle(0);
        renderLdWorkbench();
      }
    });
    if (ldIoTableContainer) {
      KnexLdView.renderIoTable(activeLdDiagram, ldSimState, ldIoTableContainer);
    }
    updateWorkspaceResourceEstimate();
  }

  function toggleTagInState(tag) {
    const nextVal = !Boolean(ldSimState[tag]);
    ldSimState[tag] = nextVal;
    if (activeLdDiagram && activeLdDiagram.tags) {
      for (const [sym, tagDef] of activeLdDiagram.tags.entries()) {
        if (tagDef.address === tag) {
          ldSimState[sym] = nextVal;
        } else if (sym === tag && tagDef.address) {
          ldSimState[tagDef.address] = nextVal;
        }
      }
    }
  }

  function stepLdScanCycle(dtMs = 20) {
    if (!activeLdDiagram || typeof KnexLdModel === 'undefined' || typeof KnexLdView === 'undefined') return;
    const result = KnexLdModel.evaluateScanCycle(activeLdDiagram, ldSimState, { dtMs });
    ldSimState = result.state;
    if (ldDiagramContainer) {
      KnexLdView.updateTelemetry(ldDiagramContainer, result.telemetry, ldSimState);
    }
    if (ldIoTableContainer) {
      KnexLdView.renderIoTable(activeLdDiagram, ldSimState, ldIoTableContainer);
    }
  }

  function startLdScanLoop() {
    if (ldScanInterval !== null) return;
    ldScanInterval = setInterval(() => {
      stepLdScanCycle(20);
    }, 20);
    if (ldCycleRunBtn) {
      ldCycleRunBtn.classList.add('bg-emerald-600', 'text-white');
      ldCycleRunBtn.classList.remove('bg-emerald-600/30', 'text-emerald-300');
      ldCycleRunBtn.innerHTML = '<i data-lucide="pause" class="w-3.5 h-3.5 text-white"></i><span>Pause</span>';
      if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
    }
    if (ldScanRateBadge) {
      ldScanRateBadge.textContent = 'SCAN: 50 Hz (RUNNING)';
      ldScanRateBadge.classList.remove('text-emerald-400');
      ldScanRateBadge.classList.add('text-emerald-200', 'animate-pulse');
    }
  }

  function stopLdScanLoop() {
    if (ldScanInterval !== null) {
      clearInterval(ldScanInterval);
      ldScanInterval = null;
    }
    if (ldCycleRunBtn) {
      ldCycleRunBtn.classList.remove('bg-emerald-600', 'text-white');
      ldCycleRunBtn.classList.add('bg-emerald-600/30', 'text-emerald-300');
      ldCycleRunBtn.innerHTML = '<i data-lucide="play" class="w-3.5 h-3.5 text-emerald-400"></i><span>Run (50Hz)</span>';
      if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
    }
    if (ldScanRateBadge) {
      ldScanRateBadge.textContent = 'SCAN: 50 Hz';
      ldScanRateBadge.classList.remove('text-emerald-200', 'animate-pulse');
      ldScanRateBadge.classList.add('text-emerald-400');
    }
  }

  function toggleLdScanLoop() {
    if (ldScanInterval !== null) {
      stopLdScanLoop();
    } else {
      startLdScanLoop();
    }
  }

  function resetLdState() {
    stopLdScanLoop();
    if (ldCircuitSelector && ldCircuitSelector.value === 'workspace') {
      syncLdFromCurrentProgram();
    } else if (ldCircuitSelector && ldCircuitSelector.value !== 'custom') {
      loadLdCircuitPreset(ldCircuitSelector.value);
    } else {
      if (activeLdDiagram) activeLdDiagram.rungs = [];
      renderLdWorkbench();
    }
  }

  if (ldCircuitSelector) {
    ldCircuitSelector.addEventListener('change', (e) => {
      const selected = e.target.value;
      if (selected === 'workspace') {
        syncLdFromCurrentProgram();
      } else if (selected === 'custom') {
        isLdPreset = false;
        if (!activeLdDiagram) {
          activeLdDiagram = new KnexLdModel.LadderDiagram({ title: 'Custom Diagram', description: 'User editable ladder logic' });
        }
        updatePresetNoticeUI();
        renderLdWorkbench();
      } else {
        loadLdCircuitPreset(selected);
      }
    });
  }

  const ldApplyToWorkspaceBtn = document.getElementById('ldApplyToWorkspaceBtn');
  if (ldApplyToWorkspaceBtn) {
    ldApplyToWorkspaceBtn.addEventListener('click', () => {
      if (!activeLdDiagram) return;
      const confirmMsg = 'Load this preset into your active program? This will replace the current Blocks / Text code with this ladder circuit.';
      if (typeof window !== 'undefined' && window.confirm && !window.confirm(confirmMsg)) {
        return;
      }
      isLdPreset = false;
      const transpiler = window.KnexLdTranspiler || (typeof KnexLdTranspiler !== 'undefined' ? KnexLdTranspiler : null);
      if (transpiler) {
        try {
          const xml = transpiler.ldToBlocklyXml(activeLdDiagram, { scanRateHz: 50, speed: 100 });
          workspace.clear();
          const dom = Blockly.Xml.textToDom(xml);
          Blockly.Xml.domToWorkspace(dom, workspace);
        } catch (e) {
          console.warn('Could not load preset into workspace Blockly DOM:', e);
        }
        if (textEditor) {
          try {
            textEditor.value = transpiler.ldToKinexBasic(activeLdDiagram, { scanRateHz: 50, speed: 100 });
          } catch (e) {
            console.warn('Could not update textEditor with preset:', e);
          }
        }
      }
      if (ldCircuitSelector) {
        ldCircuitSelector.value = 'workspace';
      }
      updatePresetNoticeUI();
      setProgramStatus('Preset circuit loaded into active program.', 'success');
    });
  }

  const ldAddRungBtn = document.getElementById('ldAddRungBtn');
  if (ldAddRungBtn) {
    ldAddRungBtn.addEventListener('click', () => {
      if (!activeLdDiagram || typeof KnexLdModel === 'undefined') return;
      isLdPreset = false;
      const rungNum = (activeLdDiagram.rungs ? activeLdDiagram.rungs.length : 0) + 1;
      const newRung = KnexLdModel.createRung(
        `Rung ${rungNum}: User Logic`,
        [KnexLdModel.createSeriesBranch([KnexLdModel.createContact('%I1.1', 'NO', 'Input 1')])],
        [KnexLdModel.createCoil('%Q0.0', 'NORMAL', 'Output 1')]
      );
      if (!activeLdDiagram.rungs) activeLdDiagram.rungs = [];
      activeLdDiagram.rungs.push(newRung);
      if (ldCircuitSelector) ldCircuitSelector.value = 'custom';
      updatePresetNoticeUI();
      renderLdWorkbench();
    });
  }
  if (ldCycleStepBtn) {
    ldCycleStepBtn.addEventListener('click', () => {
      stopLdScanLoop();
      stepLdScanCycle(20);
    });
  }
  if (ldCycleRunBtn) {
    ldCycleRunBtn.addEventListener('click', () => toggleLdScanLoop());
  }
  if (ldResetBtn) {
    ldResetBtn.addEventListener('click', () => resetLdState());
  }
  if (ldTranspileBtn) {
    ldTranspileBtn.addEventListener('click', () => {
      const transpiler = window.KnexLdTranspiler || (typeof KnexLdTranspiler !== 'undefined' ? KnexLdTranspiler : null);
      if (!activeLdDiagram || !transpiler) return;
      stopLdScanLoop();
      const kbas = transpiler.ldToKinexBasic(activeLdDiagram, { scanRateHz: 50, speed: 100 });
      if (textEditor) {
        textEditor.value = kbas;
      }
      setEditorMode('text');
      setProgramStatus('Transpiled IEC 61131-3 Ladder Diagram to KinexBasic PLC scan code.', 'success');
    });
  }

  workspace.addChangeListener(() => {
    if (editorMode === 'sfc') renderSfcPreview();
    if (editorMode === 'blocks') updateWorkspaceResourceEstimate();
  });

  function setProgramStatus(message, tone = 'normal') {
    status.textContent = message;
    status.classList.remove('text-rose-400', 'text-amber-300', 'text-emerald-300');
    if (tone === 'error') status.classList.add('text-rose-400');
    if (tone === 'warning') status.classList.add('text-amber-300');
    if (tone === 'success') status.classList.add('text-emerald-300');
  }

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
    if (editorMode === 'ladder' && activeLdDiagram && !isLdPreset) {
      const transpiler = window.KnexLdTranspiler || (typeof KnexLdTranspiler !== 'undefined' ? KnexLdTranspiler : null);
      if (transpiler) {
        return transpiler.ldToBlocklyXml(activeLdDiagram, { scanRateHz: 50, speed: 100 });
      }
    }
    if (editorMode === 'text') {
      return KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(textEditor.value));
    }
    return Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
  }

  function validateTextProgram() {
    textDiagnostics.classList.remove('text-rose-400', 'text-emerald-300');
    try {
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
        : (editorMode === 'ladder' && activeLdDiagram && !isLdPreset && (window.KnexLdTranspiler || typeof KnexLdTranspiler !== 'undefined')
            ? (window.KnexLdTranspiler || KnexLdTranspiler).ldToKinexBasic(activeLdDiagram, { scanRateHz: 50, speed: 100 })
            : null);
      let xml;
      let draftError = null;
      if (source === null) {
        try {
          source = workspaceToText();
          xml = KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(source));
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
        const canonicalXml = KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(sourceText));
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
      const importedXml = sourceText === null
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
        if (packageDropdownMenu) packageDropdownMenu.classList.add('hidden');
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
    if (editorMode === 'text' || editorMode === 'ladder') {
      try {
        const textXml = Blockly.utils.xml.textToDom(getCurrentWorkspaceXml());
        temporaryWorkspace = new Blockly.Workspace();
        Blockly.Xml.domToWorkspace(textXml, temporaryWorkspace);
        executionWorkspace = temporaryWorkspace;
        if (editorMode === 'text') {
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
        }
      } catch (error) {
        setProgramStatus(`${editorMode === 'ladder' ? 'Ladder diagram' : 'Text program'} error: ${error.message}`, 'error');
        return;
      }
    }

    if (window.knexRobot && Array.isArray(window.knexRobot.traceHistory)) {
      window.knexRobot.traceHistory.length = 0;
    }

    const hasAudioSynthBlocks = executionWorkspace.getAllBlocks(false).some(block =>
      ['knex_play_note', 'knex_tone', 'knex_play_synth', 'knex_synth_custom', 'knex_play_melody'].includes(block.type)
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

    if (editorMode === 'ladder') {
      startLdScanLoop();
    }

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
      if (editorMode === 'ladder') {
        stopLdScanLoop();
      }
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
    if (editorMode === 'ladder') {
      stopLdScanLoop();
      isLdPreset = false;
      if (ldCircuitSelector) ldCircuitSelector.value = 'workspace';
      updatePresetNoticeUI();
      if (activeLdDiagram) {
        activeLdDiagram.rungs = [];
        renderLdWorkbench();
      }
      workspace.clear();
    } else if (editorMode === 'text') {
      textEditor.value = '';
      workspace.clear();
      validateTextProgram();
      completionList.classList.remove('hidden');
      renderCompletions();
    } else {
      workspace.clear();
    }
    status.classList.remove('text-rose-400', 'text-amber-300');
    status.textContent = 'Workspace cleared.';
    updateWorkspaceResourceEstimate();
  });

  if (typeof window !== 'undefined') {
    window.__knexWorkspace = workspace;
    window.__knexSfcPreview = renderSfcPreview;
    window.__knexLdWorkbench = {
      init: initLdWorkbench,
      step: stepLdScanCycle,
      start: startLdScanLoop,
      stop: stopLdScanLoop,
      reset: resetLdState,
      loadPreset: loadLdCircuitPreset,
      sync: syncLdFromCurrentProgram,
      isPreset: () => isLdPreset,
      transpile: (opts) => (window.KnexLdTranspiler && activeLdDiagram) ? window.KnexLdTranspiler.ldToKinexBasic(activeLdDiagram, opts) : null,
      getState: () => ldSimState,
      getDiagram: () => activeLdDiagram
    };
    window.getCurrentWorkspaceXml = getCurrentWorkspaceXml;
  }
  updateWorkspaceResourceEstimate();
});
