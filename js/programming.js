const BUILTIN_KBAS_EXAMPLES = Object.freeze({
  'obstacle-nav': {
    name: 'Drivetrain Patrol',
    title: 'Ultrasonic Drivetrain Patrol',
    code: [
      '# Ultrasonic Drivetrain Patrol',
      'drivetrain left=A right=D wheel_dia=6.5 track=14.0',
      'beacon green',
      'for 4 times:',
      '    if distance(1) < 150:',
      '        beacon red',
      '        drive reverse 10 cm at 35',
      '        turn right 90 deg at 40',
      '        beacon green',
      '    else:',
      '        drive forward 20 cm at 45',
      'stop all'
    ].join('\n')
  },
  'event-threads': {
    name: 'Threads & Events',
    title: 'Concurrent Threads & Events',
    code: [
      '# Concurrent Threads & Events',
      'when started:',
      '    beacon green',
      '    motor A forward 40',
      '    wait 2',
      '    stop all',
      '',
      'thread status_flash:',
      '    for 3 times:',
      '        output 1 yellow',
      '        wait 0.4',
      '        output 1 off',
      '        wait 0.4',
      '',
      'when button(1) pressed:',
      '    stop all',
      '    beacon red',
      '',
      'every 1.0 seconds:',
      '    play cue click'
    ].join('\n')
  },
  'eyes-audio': {
    name: 'Robot Eyes & Audio',
    title: 'LCD Robot Eyes & Synth Audio',
    code: [
      '# LCD Robot Eyes & Synth Audio',
      'images robot_eyes',
      'display image neutral',
      'play cue ready',
      'say "ready"',
      'wait 0.5',
      'display image blink',
      'wait 0.2',
      'display image happy',
      'play synth powerup',
      'display line 1 "Robot Ready!"',
      'wait 1'
    ].join('\n')
  },
  'state-switch': {
    name: 'State Switch Machine',
    title: 'Switch/Case & Array State Machine',
    code: [
      '# Switch/Case & Array State Machine',
      'array modes[3]',
      'set modes[0] = 0',
      'set modes[1] = 1',
      'set modes[2] = 2',
      'set state = modes[1]',
      'Wait Until button(1) == 1 Max 20',
      'EndWaitUntil',
      'If distance(2) < 150 Then',
      '    set state = modes[0]',
      'Else',
      '    set state = modes[2]',
      'EndIf',
      'Switch state',
      '    Case 0',
      '        beacon red',
      '        motor A reverse 30',
      '    Case 1',
      '        beacon yellow',
      '        motor A forward 45',
      '    Default',
      '        beacon green',
      '        motor A forward 65',
      'EndSwitch',
      'wait 1',
      'stop all'
    ].join('\n')
  },
  'diff-line-tare': {
    name: 'Diff Optical Tare',
    title: 'Differential Optical Line & Ambient Tare',
    code: [
      '# Ambient-Immune Differential Optical Tracking',
      'drivetrain left=A right=B wheel_dia=5.4 track=13.5',
      'beacon green',
      'tare light(1) into baseline',
      'display line 1 "Base: {baseline}"',
      'follow_line_diff port 1 margin 15 speed 40 turn 15 iterations 20',
      'beacon yellow',
      'stop all'
    ].join('\n')
  },
  'button-basics': {
    name: 'Push-Button Basics',
    title: 'Push-Button Bumper Sensor Guide',
    code: [
      '# Push-Button Bumper Sensor (Port 1)',
      '# button(1) returns 1 when pressed and 0 when released.',
      'display clear',
      'display line 1 "Press Button 1"',
      'beacon yellow',
      '# Wait up to 20 checks (0.1s each) until button(1) is pressed',
      'wait until button(1) == 1 max 20:',
      '    wait 0.1',
      'beacon green',
      'display line 2 "Btn: {button(1)}"',
      'if button(1) == 1:',
      '    motor A forward 40',
      '    wait 1',
      'else:',
      '    display line 2 "Timed out!"',
      '    wait 0.5',
      'stop all'
    ].join('\n')
  },
  'ultrasonic-basics': {
    name: 'Ultrasonic Basics',
    title: 'Ultrasonic Distance Sensor Guide',
    code: [
      '# Ultrasonic Distance Sensor (Port 2)',
      '# distance(2) measures in millimeters (100 mm = 10 cm).',
      'display clear',
      'for 5 times:',
      '    display line 1 "Dist: {distance(2)}mm"',
      '    if distance(2) < 150:',
      '        # Obstacle closer than 15 cm: warn and back away',
      '        beacon red',
      '        motor A reverse 35',
      '        wait 0.5',
      '        stop all',
      '    else:',
      '        if distance(2) < 300:',
      '            # Caution zone (15-30 cm): slow down',
      '            beacon yellow',
      '            motor A forward 25',
      '        else:',
      '            # Clear path (> 30 cm): normal speed',
      '            beacon green',
      '            motor A forward 50',
      '    wait 0.4',
      'stop all'
    ].join('\n')
  },
  'color-light-basics': {
    name: 'Color & Light Basics',
    title: 'Color & Light Optical Sensor Guide',
    code: [
      '# Color & Light Optical Sensor (Port 3)',
      '# color(3) detects red, orange, yellow, green, blue, violet.',
      '# light(3) returns reflected brightness from 0 to 100%.',
      'display clear',
      'display line 1 "Light: {light(3)}%"',
      'if color(3) == red:',
      '    beacon red',
      '    display line 2 "Red: Stop!"',
      '    stop all',
      'else:',
      '    if color(3) == green:',
      '        beacon green',
      '        display line 2 "Green: Go!"',
      '        motor A forward 50',
      '    else:',
      '        if light(3) < 40:',
      '            beacon yellow',
      '            display line 2 "Dark surface"',
      '            motor A forward 25',
      '        else:',
      '            output 1 green',
      '            display line 2 "Bright surface"',
      'wait 1',
      'stop all'
    ].join('\n')
  },
  'motors-basics': {
    name: 'Motors & Encoders',
    title: 'Motors, Speed & Rotation Encoders Guide',
    code: [
      '# Motors & Encoders (Ports A-D)',
      '# Power ranges 1-100%; rotations use built-in wheel encoders.',
      'display clear',
      'display line 1 "1. Single Motor"',
      'motor A forward 40',
      'wait 1',
      'stop motor A',
      'display line 2 "2. Exact Turn"',
      '# Spin Motor A in reverse for 1.5 rotations at 50% power',
      'motor A reverse rotations 1.5 at 50',
      'display line 3 "3. Dual Sync"',
      '# Drive Motors A and D together for 2.0 synchronized rotations',
      'motors A forward 60 and D forward 60 for 2 rotations',
      'stop all'
    ].join('\n')
  },
  'leds-lcd-basics': {
    name: 'TriLEDs & LCD',
    title: 'TriLED Outputs & 4-Line LCD Display Guide',
    code: [
      '# TriLED Outputs (0-1) & 4-Line LCD Screen',
      '# output <0|1> <red|yellow|green|off>; display line 1-4.',
      'display clear',
      'set step = 1',
      'display line 1 "TriLED & LCD"',
      'display line 2 "Step: {step}"',
      'output 0 red',
      'output 1 green',
      'wait 0.5',
      'set step = step + 1',
      'display line 2 "Step: {step}"',
      'output 0 yellow',
      'output 1 red',
      'wait 0.5',
      'beacon green',
      'display line 3 "All Systems OK"',
      'wait 0.5',
      'output 0 off',
      'output 1 off'
    ].join('\n')
  },
  'sound-basics': {
    name: 'Sound & Voice',
    title: 'Speaker Notes, Tones, Synth & Voice Guide',
    code: [
      '# Control Box Speaker: Notes, Tones, Synth & Voice',
      '# Audio compiles into native ISD2130 sound memory.',
      'display clear',
      'display line 1 "Audio & Voice"',
      '# Play a quick C-major arpeggio',
      'play note C4 for 0.25',
      'play note E4 for 0.25',
      'play note G4 for 0.35',
      '# Play a raw frequency tone at 80% volume',
      'tone 880 for 0.2 at 80%',
      '# Play built-in retro synth SFX, cue, and voice prompt',
      'play synth powerup',
      'play cue ready',
      'say "go"',
      'wait 0.3'
    ].join('\n')
  }
});

if (typeof window !== 'undefined') {
  window.BUILTIN_KBAS_EXAMPLES = BUILTIN_KBAS_EXAMPLES;
}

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
  const completionPopup = document.getElementById('textCompletionPopup');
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
  let popupOpen = false;
  let currentCompletions = [];
  let caretMirrorEl = null;
  let textSourceSnapshot = null;
  let textWorkspaceSnapshot = null;
  const lcdStudioUi = typeof KnexLcdStudioUi !== 'undefined'
    ? new KnexLcdStudioUi({
      callbacks: {
        getEditorMode: () => editorMode,
        onInsertCode: (snippet, frameIndex) => {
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
        }
      }
    })
    : null;
  function initLcdStudio() { if (lcdStudioUi) lcdStudioUi.init(); }
  function renderLcdCanvas(grid) { if (lcdStudioUi) lcdStudioUi.renderCanvas(grid); }
  function mirrorToVirtualLcd(grid) { if (lcdStudioUi) lcdStudioUi.mirrorToVirtualLcd(grid); }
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
    if (soundAudition && mode !== editorMode) {
      soundAudition.stop();
    }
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
    if (mode !== 'lcd' && lcdStudioUi && typeof lcdStudioUi.stopAnimation === 'function') {
      lcdStudioUi.stopAnimation();
    }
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
      popupOpen = false;
      completionActive = false;
      if (completionPopup) completionPopup.classList.add('hidden');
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
  const textEditorUi = typeof KnexTextEditorUi !== 'undefined'
    ? KnexTextEditorUi.create({
        elements: { textEditor },
        getEditorMode: () => editorMode,
        getWorkspace: () => workspace,
        setProgramStatus: (message, tone) => setProgramStatus(message, tone)
      })
    : null;
  if (textEditorUi) {
    textEditorUi.bind();
  }
  function updateCodeGutter() {
    if (textEditorUi) textEditorUi.updateCodeGutter();
  }
  function updateCodeHighlighting() {
    if (textEditorUi) textEditorUi.updateCodeHighlighting();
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

  const soundAudition = typeof KnexSoundAudition !== 'undefined' && typeof KnexSoundAudition.getDefault === 'function'
    ? KnexSoundAudition.getDefault()
    : null;
  if (soundAudition) {
    soundAudition.registerBlocklyContextMenu(Blockly);
    soundAudition.setStateChangeListener((evt) => {
      if (!evt) return;
      if (evt.playing) {
        setProgramStatus(`Previewing ${evt.label} via Web Audio API (browser preview — not sent to controller).`, 'success');
      } else if (status && status.textContent && status.textContent.startsWith('Previewing ')) {
        setProgramStatus(evt.aborted ? 'Sound preview stopped.' : `Finished previewing ${evt.label}.`, 'normal');
      }
    });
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
        <block type="knex_follow_line_diff"></block>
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
        <block type="knex_optical_tare"></block>
        <block type="knex_output_value"></block>
        <block type="knex_beacon"></block>
      </category>
      <category name="Display &amp; LCD" colour="#9966ff">
        <block type="knex_display_text"></block>
        <block type="knex_display_clear"></block>
        <block type="knex_display_image"></block>
        <block type="knex_image_bank"></block>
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
        <block type="knex_wait_until"></block>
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
    media: 'vendor/blockly/media/',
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
    if (typeof KnexProgramProfiler === 'undefined') return;
    try {
      const profile = editorMode === 'text'
        ? KnexProgramProfiler.estimateFromText(textEditor.value, typeof KnexTextProgramming !== 'undefined' ? KnexTextProgramming : null)
        : KnexProgramProfiler.estimateFromXml(Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace)));
      window.knexRobot.updateResourceProfile(profile);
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

  function getRichSuggestions(line) {
    if (typeof KnexTextProgramming.getRichCompletions === 'function') {
      return KnexTextProgramming.getRichCompletions(line, { source: textEditor.value || '' });
    }
    return KnexTextProgramming.getCompletions(line).map(label => ({
      label,
      insertText: label,
      category: 'CMD',
      hint: '',
      replaceMode: 'line',
      replaceStart: 0,
      matchType: line && line.trim() ? 'prefix' : 'browse',
      score: 0
    }));
  }

  function shouldAutoOpenPopup(line, items) {
    if (editorMode !== 'text') return false;
    const trimmed = String(line || '').trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return false;
    if (/(?::|\bthen)\s*$/i.test(trimmed)) return false;
    if (!items || !items.length) return false;
    return items[0].matchType !== 'browse';
  }

  function getCaretPopupCoords() {
    if (!textEditor || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return { left: 48, top: 36 };
    }
    const style = window.getComputedStyle(textEditor);
    if (!caretMirrorEl) {
      caretMirrorEl = document.createElement('div');
      caretMirrorEl.setAttribute('aria-hidden', 'true');
      caretMirrorEl.style.position = 'fixed';
      caretMirrorEl.style.visibility = 'hidden';
      caretMirrorEl.style.pointerEvents = 'none';
      caretMirrorEl.style.left = '-9999px';
      caretMirrorEl.style.top = '0';
      caretMirrorEl.style.whiteSpace = 'pre-wrap';
      caretMirrorEl.style.wordWrap = 'break-word';
      document.body.appendChild(caretMirrorEl);
    }
    const props = [
      'boxSizing', 'width', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
      'letterSpacing', 'lineHeight', 'textTransform', 'paddingTop', 'paddingRight',
      'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'tabSize'
    ];
    props.forEach(p => { caretMirrorEl.style[p] = style[p]; });
    const pos = Number.isInteger(textEditor.selectionStart) ? textEditor.selectionStart : 0;
    caretMirrorEl.textContent = (textEditor.value || '').slice(0, pos);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    caretMirrorEl.appendChild(marker);

    const gutterOffset = textEditor.parentElement ? textEditor.parentElement.offsetLeft : 44;
    const rawLeft = gutterOffset + marker.offsetLeft - textEditor.scrollLeft;
    const lineHeight = parseFloat(style.lineHeight) || 24;
    let rawTop = marker.offsetTop - textEditor.scrollTop + lineHeight + 4;

    const wrapWidth = (textEditor.parentElement && textEditor.parentElement.parentElement)
      ? textEditor.parentElement.parentElement.clientWidth
      : 520;
    const wrapHeight = (textEditor.parentElement && textEditor.parentElement.parentElement)
      ? textEditor.parentElement.parentElement.clientHeight
      : 320;
    const clampedLeft = Math.max(8, Math.min(Math.max(8, wrapWidth - 280), rawLeft));
    if (rawTop + 220 > wrapHeight && marker.offsetTop - textEditor.scrollTop > 180) {
      rawTop = Math.max(4, marker.offsetTop - textEditor.scrollTop - 224);
    }
    return { left: clampedLeft, top: Math.max(4, rawTop) };
  }

  function renderFloatingPopup(items) {
    if (!completionPopup) return;
    if (!popupOpen || !items || !items.length) {
      completionPopup.classList.add('hidden');
      completionPopup.replaceChildren();
      return;
    }
    const popupItems = items.slice(0, 10);
    completionPopup.replaceChildren();
    popupItems.forEach((item, index) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.id = `text-popup-completion-${index}`;
      option.className = 'completion-popup-item';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');

      const row = document.createElement('div');
      row.className = 'completion-popup-row';
      const badge = document.createElement('span');
      badge.className = 'completion-badge';
      badge.setAttribute('data-category', item.category || 'CMD');
      badge.textContent = item.category || 'CMD';
      const labelEl = document.createElement('span');
      labelEl.className = 'completion-label';
      labelEl.textContent = item.label;
      row.append(badge, labelEl);
      option.append(row);

      if (item.hint) {
        const hintEl = document.createElement('div');
        hintEl.className = 'completion-hint';
        hintEl.textContent = item.hint;
        option.append(hintEl);
      }

      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => {
        completionActive = false;
        popupOpen = false;
        completionActivateButton.setAttribute('aria-pressed', 'false');
        applyCompletion(item);
      });
      completionPopup.append(option);
    });

    const footer = document.createElement('div');
    footer.className = 'completion-popup-footer';
    footer.textContent = 'Tab / Enter: Insert  •  ↑↓: Select  •  Esc: Close';
    completionPopup.append(footer);

    const coords = getCaretPopupCoords();
    completionPopup.style.left = `${coords.left}px`;
    completionPopup.style.top = `${coords.top}px`;
    completionPopup.classList.remove('hidden');
  }

  function renderCompletions({ autoPopup = false } = {}) {
    completionList.classList.remove('hidden');
    const { start } = getCurrentLineRange();
    const line = textEditor.value.slice(start, textEditor.selectionStart);
    let suggestions = getRichSuggestions(line);
    if (!suggestions.length && (completionActive || !line.trim())) {
      suggestions = getRichSuggestions('');
    }
    const displaySuggestions = suggestions.slice(0, 60);
    currentCompletions = displaySuggestions;
    completionList.replaceChildren();
    selectedCompletion = -1;
    textEditor.removeAttribute('aria-activedescendant');
    if (!displaySuggestions.length) {
      popupOpen = false;
      renderFloatingPopup([]);
      const emptyState = document.createElement('p');
      emptyState.className = 'px-2 py-2 text-xs text-slate-500';
      emptyState.textContent = line.trim()
        ? 'No matching command suggestions.'
        : 'No suggestions available.';
      completionList.append(emptyState);
      return;
    }
    displaySuggestions.forEach((item, index) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.id = `text-completion-${index}`;
      option.className = 'completion-option block w-full rounded px-2 py-1.5 text-left font-mono text-xs text-slate-200 hover:bg-slate-800 focus:bg-slate-800';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.setAttribute('data-category', item.category || 'CMD');
      option.setAttribute('data-hint', item.hint || '');
      option.title = item.hint || '';
      option.textContent = item.label;
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => {
        completionActive = false;
        popupOpen = false;
        completionActivateButton.setAttribute('aria-pressed', 'false');
        applyCompletion(item);
      });
      completionList.append(option);
    });

    popupOpen = Boolean(completionActive || (autoPopup && shouldAutoOpenPopup(line, displaySuggestions)));
    renderFloatingPopup(displaySuggestions);
    if (popupOpen && displaySuggestions.length > 0) {
      selectCompletion(0);
    }
  }

  function getActiveCompletionOptions() {
    if (popupOpen && completionPopup) {
      const popupOpts = Array.from(completionPopup.querySelectorAll('[role="option"]'));
      if (popupOpts.length) return popupOpts;
    }
    return Array.from(completionList.querySelectorAll('[role="option"]'));
  }

  function selectCompletion(index) {
    const options = getActiveCompletionOptions();
    if (index < 0 || index >= options.length) return;
    selectedCompletion = index;
    options.forEach((option, optionIndex) => {
      const selected = optionIndex === selectedCompletion;
      option.setAttribute('aria-selected', String(selected));
      option.classList.toggle('bg-slate-800', selected);
      option.classList.toggle('selected', selected);
    });
    textEditor.setAttribute('aria-activedescendant', options[selectedCompletion].id);
    if (typeof options[selectedCompletion].scrollIntoView === 'function') {
      options[selectedCompletion].scrollIntoView({ block: 'nearest' });
    }
  }

  function activateCompletions() {
    completionActive = true;
    popupOpen = true;
    completionActivateButton.setAttribute('aria-pressed', 'true');
    completionList.classList.remove('hidden');
    renderCompletions({ autoPopup: true });
    selectCompletion(0);
  }

  completionActivateButton.addEventListener('click', () => {
    textEditor.focus();
    activateCompletions();
  });

  function closeCompletionPopup() {
    completionActive = false;
    popupOpen = false;
    selectedCompletion = -1;
    completionActivateButton.setAttribute('aria-pressed', 'false');
    textEditor.removeAttribute('aria-activedescendant');
    if (completionPopup) {
      completionPopup.classList.add('hidden');
    }
    getActiveCompletionOptions().forEach(option => {
      option.setAttribute('aria-selected', 'false');
      option.classList.remove('bg-slate-800', 'selected');
    });
  }

  function applyCompletion(itemOrText) {
    const { start, end } = getCurrentLineRange();
    const currentLine = textEditor.value.slice(start, end);
    const lineStart = textEditor.value.slice(start, textEditor.selectionStart);
    const indent = lineStart.match(/^\s*/)[0];
    const item = typeof itemOrText === 'string'
      ? (currentCompletions.find(c => c.label === itemOrText) || { label: itemOrText, insertText: itemOrText, replaceMode: 'line', replaceStart: indent.length, matchType: 'browse' })
      : itemOrText;
    const suggestion = item.insertText || item.label;

    if (item.replaceMode === 'token') {
      const tokenStart = start + Math.max(0, item.replaceStart || 0);
      textEditor.setRangeText(suggestion, tokenStart, textEditor.selectionStart, 'end');
    } else if (
      item.matchType === 'browse' &&
      currentLine.trim() &&
      !suggestion.toLowerCase().startsWith(currentLine.trim().toLowerCase()) &&
      textEditor.selectionStart === end
    ) {
      const replacement = `\n${indent}${suggestion}`;
      textEditor.setRangeText(replacement, end, end, 'end');
    } else {
      const replacement = `${indent}${suggestion}`;
      textEditor.setRangeText(replacement, start, end, 'end');
    }

    closeCompletionPopup();
    textEditor.dispatchEvent(new Event('input', { bubbles: true }));
    closeCompletionPopup();
    textEditor.focus();
  }

  textEditor.addEventListener('input', () => {
    validateTextProgram();
    updateCodeGutter();
    updateWorkspaceResourceEstimate();
    completionActive = false;
    completionActivateButton.setAttribute('aria-pressed', 'false');
    renderCompletions({ autoPopup: true });
    scheduleTextDraftRecovery();
    scheduleSfcRefresh();
  });

  textEditor.addEventListener('blur', () => {
    closeCompletionPopup();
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
    closeCompletionPopup();
    renderCompletions({ autoPopup: false });
  });
  textEditor.addEventListener('keyup', event => {
    const navKeys = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
    if (event && navKeys.has(event.key)) {
      closeCompletionPopup();
      renderCompletions({ autoPopup: false });
    }
  });
  textEditor.addEventListener('keydown', event => {
    const options = getActiveCompletionOptions();
    const menuOpen = completionActive || popupOpen;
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
      closeCompletionPopup();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!menuOpen || !options.length) return;
      event.preventDefault();
      const nextIndex = selectedCompletion < 0
        ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
        : (selectedCompletion + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
      selectCompletion(nextIndex);
      return;
    }
    if (event.key === 'Tab' && menuOpen && options.length) {
      event.preventDefault();
      const index = selectedCompletion < 0 ? 0 : selectedCompletion;
      const picked = currentCompletions[index] || options[index].textContent;
      applyCompletion(picked);
      return;
    }
    if (event.key === 'Enter' && menuOpen && options.length) {
      event.preventDefault();
      const index = selectedCompletion < 0 ? 0 : selectedCompletion;
      const picked = currentCompletions[index] || options[index].textContent;
      applyCompletion(picked);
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

  if (typeof KnexProgramBundlerUi !== 'undefined') {
    const programBundlerUi = KnexProgramBundlerUi.create({
      elements: {
        exportProjectButton,
        importProjectButton,
        importProjectFile,
        exportProgramButton,
        importProgramButton,
        importProgramFile,
        backupProgramLibraryButton,
        restoreProgramLibraryButton,
        restoreProgramLibraryFile
      },
      getEditorState: () => {
        let blocklyXml = '';
        try {
          blocklyXml = getCurrentWorkspaceXml();
        } catch (_) {}
        return {
          name: programNameInput ? programNameInput.value.trim() : '',
          editorMode,
          text: textEditor ? textEditor.value : '',
          blocklyXml,
          slot: programUploadSlot ? Number(programUploadSlot.value) || 0 : 0
        };
      },
      setEditorState: (next) => {
        if (next.name !== undefined && programNameInput) {
          programNameInput.value = next.name;
        }
        if (next.clearText && textEditor) {
          textEditor.value = '';
        }
        if (next.text !== undefined && textEditor) {
          textEditor.value = next.text;
        }
        if (next.workspaceDom) {
          workspace.clear();
          Blockly.Xml.domToWorkspace(next.workspaceDom, workspace);
        } else if (next.blocklyXml) {
          workspace.clear();
          try {
            Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(next.blocklyXml), workspace);
          } catch (err) {
            if (next.throwOnXmlError) throw err;
          }
        }
        if (next.editorMode) {
          setEditorMode(next.editorMode, false);
        }
        if (next.dispatchTextInput && textEditor) {
          textEditor.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (next.scheduleResize) {
          scheduleWorkspaceResize();
        }
      },
      saveProgram,
      refreshSavedPrograms,
      setProgramStatus,
      validateProgramXml,
      readSavedPrograms,
      restorePrograms: (backup) => {
        if (typeof KnexProgramRepository !== 'undefined' && KnexProgramRepository.restorePrograms) {
          KnexProgramRepository.restorePrograms(backup);
        } else {
          window.localStorage.setItem(PROGRAM_STORAGE_KEY, JSON.stringify(backup));
        }
      },
      workspaceXmlToText,
      hasExecutableCode,
      getLcdStudioUi: () => lcdStudioUi,
      initLcdStudio,
      renderLcdCanvas,
      mirrorToVirtualLcd
    });
    programBundlerUi.bind();
  }

  const programUploadProgressContainer = document.getElementById('programUploadProgressContainer');
  const programUploadProgressPhase = document.getElementById('programUploadProgressPhase');
  const programUploadProgressPct = document.getElementById('programUploadProgressPct');
  const programUploadProgressBar = document.getElementById('programUploadProgressBar');
  const compileUploadProgramBtnText = document.getElementById('compileUploadProgramBtnText');
  const runDevelopmentProgramBtnText = document.getElementById('runDevelopmentProgramBtnText');
  const headerFlashProgressFill = document.getElementById('headerFlashProgressFill');
  const headerFlashBtnText = document.getElementById('headerFlashBtnText');

  function formatUploadPhaseLabel(phase, slotLabel = 'SLOT') {
    if (phase === 'compiling') return `${slotLabel}: COMPILING...`;
    if (phase === 'preflight') return `${slotLabel}: PREPARING...`;
    if (phase === 'program') return `${slotLabel}: CODE TRANSFER`;
    if (phase === 'image') return `${slotLabel}: LCD GRAPHICS`;
    if (phase === 'sound') return `${slotLabel}: ISD2130 AUDIO`;
    if (phase === 'finalize') return `${slotLabel}: VERIFYING...`;
    if (phase === 'complete') return `${slotLabel}: COMPLETE`;
    return `${slotLabel}: UPLOADING...`;
  }

  function setUploadProgress(percent, phase = 'program', slotLabel = 'SLOT', visible = true) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    if (programUploadProgressContainer) {
      programUploadProgressContainer.classList.toggle('hidden', !visible);
    }
    if (visible) {
      if (programUploadProgressPhase) {
        programUploadProgressPhase.textContent = formatUploadPhaseLabel(phase, slotLabel);
      }
      if (programUploadProgressPct) {
        programUploadProgressPct.textContent = `${pct}%`;
      }
      if (programUploadProgressBar && programUploadProgressBar.style) {
        programUploadProgressBar.style.width = `${pct}%`;
      }
      if (headerFlashProgressFill && headerFlashProgressFill.style) {
        headerFlashProgressFill.style.width = `${pct}%`;
      }
      if (headerFlashBtnText && phase !== 'complete') {
        headerFlashBtnText.textContent = `${pct}%`;
      }
    } else {
      if (programUploadProgressBar && programUploadProgressBar.style) {
        programUploadProgressBar.style.width = '0%';
      }
      if (headerFlashProgressFill && headerFlashProgressFill.style) {
        headerFlashProgressFill.style.width = '0%';
      }
      if (headerFlashBtnText) {
        headerFlashBtnText.textContent = 'FLASH';
      }
    }
  }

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
    const slotLabel = `SLOT ${slot}`;
    setUploadProgress(0, 'compiling', slotLabel, true);
    if (compileUploadProgramBtnText) compileUploadProgramBtnText.textContent = 'COMPILING...';
    setUploadStatus(`Compiling supported ${editorMode === 'text' ? 'text commands' : 'Blockly blocks'} with the local official compiler...`);
    try {
      const manifest = await window.knexRobot.compileBlocklyWorkspace(getCurrentWorkspaceXml(), name);
      const prepared = window.knexRobot.prepareCompiledProgramPackage(manifest, slot);
      setUploadStatus(`Compiler succeeded. Uploading "${prepared.name}" to slot ${prepared.slot}...`);
      const onProgress = (percent, phase) => {
        const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
        setUploadProgress(pct, phase, `SLOT ${prepared.slot}`, true);
        if (compileUploadProgramBtnText) {
          compileUploadProgramBtnText.textContent = phase === 'complete' ? 'COMPILE & FLASH' : `FLASHING ${pct}%`;
        }
      };
      const result = await window.knexRobot.storeCompiledProgram(
        prepared.slot,
        { ...prepared.compiledProgram, onProgress },
        null,
        onProgress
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
      if (compileUploadProgramBtnText) compileUploadProgramBtnText.textContent = 'COMPILE & FLASH';
      setUploadProgress(0, 'complete', slotLabel, false);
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
      const slotLabel = 'SLOT 255';
      setUploadProgress(0, 'compiling', slotLabel, true);
      if (runDevelopmentProgramBtnText) runDevelopmentProgramBtnText.textContent = 'COMPILING...';
      setUploadStatus(`Compiling "${name}" with ISD2130 audio for direct hardware execution...`);
      try {
        const manifest = await window.knexRobot.compileBlocklyWorkspace(getCurrentWorkspaceXml(), name);
        const prepared = window.knexRobot.prepareCompiledProgramPackage(manifest, -1);
        setUploadStatus(`Uploading to Development Slot 255 (${prepared.soundCount} sound asset(s))...`);
        const onProgress = (percent, phase) => {
          const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
          setUploadProgress(pct, phase, slotLabel, true);
          if (runDevelopmentProgramBtnText) {
            runDevelopmentProgramBtnText.textContent = phase === 'complete'
              ? 'RUN ON BRICK (WITH AUDIO)'
              : `UPLOADING (${pct}%)`;
          }
        };
        const result = await window.knexRobot.runDevelopmentProgram(
          { ...prepared.compiledProgram, onProgress },
          { onProgress },
          onProgress
        );
        const soundMsg = prepared.soundCount > 0 ? ` with ${prepared.soundCount} sound asset(s)` : '';
        const cacheMsg = result && result.soundSkipped ? ' (cached audio reused)' : '';
        setUploadStatus(
          `Executing "${prepared.name}" on Control Box (Slot 255)${soundMsg}${cacheMsg}! Audio playing on onboard speaker.`,
          'success'
        );
        if (packageDropdownMenu) closeDropdown(packageDropdownMenu);
      } catch (error) {
        setUploadStatus(`Hardware execution failed: ${getUploadFailureMessage(error)}`, 'error');
      } finally {
        runDevelopmentProgramButton.disabled = false;
        if (runDevelopmentProgramBtnText) runDevelopmentProgramBtnText.textContent = 'RUN ON BRICK (WITH AUDIO)';
        setUploadProgress(0, 'complete', slotLabel, false);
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

      const slotLabel = `SLOT ${prepared.slot}`;
      setUploadProgress(0, 'preflight', slotLabel, true);
      setUploadStatus(`Uploading "${prepared.name}" to slot ${prepared.slot}...`);
      const onProgress = (percent, phase) => {
        setUploadProgress(percent, phase, slotLabel, true);
      };
      const result = await window.knexRobot.storeCompiledProgram(
        prepared.slot,
        { ...prepared.compiledProgram, onProgress },
        null,
        onProgress
      );
      setUploadStatus(
        `Uploaded and verified "${prepared.name}" in slot ${result.slot} (${prepared.soundCount} sound asset(s))${result.nameVerified ? '' : ' (controller confirmed slot presence; name metadata was incomplete)'}. It is stored, not started.`,
        'success'
      );
    } catch (error) {
      setUploadStatus(`Upload failed: ${getUploadFailureMessage(error)}`, 'error');
    } finally {
      uploadProgramButton.disabled = false;
      setUploadProgress(0, 'complete', 'SLOT', false);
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

      const slotLabel = 'SLOT 255';
      setUploadProgress(0, 'preflight', slotLabel, true);
      setUploadStatus(`Staging "${prepared.name}" in the development-program area. This does not start it...`);
      const onProgress = (percent, phase) => {
        setUploadProgress(percent, phase, slotLabel, true);
      };
      const result = await window.knexRobot.stageDevelopmentProgram(
        { ...prepared.compiledProgram, onProgress },
        onProgress
      );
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
      setUploadProgress(0, 'complete', 'SLOT 255', false);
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
    if (soundAudition) soundAudition.stop();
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
    const evaluateNumericWithSensors = (expr, vars) =>
      KnexTextProgramming.evaluateRuntimeExpression(expr, vars, (port, type) =>
        type === 'light' || type === 'light2' || type === 'lightdiff'
          ? window.knexRobot.lightValue(port, signal, type)
          : type === 'button'
            ? window.knexRobot.buttonValue(port, signal)
            : window.knexRobot.distanceValue(port, signal)
      );
    runningProgram = execute(
      window.knexRobot,
      waitProgram,
      signal,
      evaluateNumericWithSensors,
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
    if (soundAudition) soundAudition.stop();
    if (activeController) activeController.abort();
  });

  window.addEventListener('knex:emergency-stop', () => {
    if (soundAudition) soundAudition.stop();
    if (activeController) activeController.abort();
  });

  clearButton.addEventListener('click', () => {
    if (soundAudition) soundAudition.stop();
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

  function loadBuiltinKbasExample(exampleId) {
    const example = BUILTIN_KBAS_EXAMPLES[exampleId];
    if (!example) return false;
    if (soundAudition) soundAudition.stop();
    if (activeController) activeController.abort();
    if (programmingPanel && programmingPanel.classList.contains('hidden')) {
      selectTab(programmingTab);
    }
    if (libraryDropdownMenu) {
      closeDropdown(libraryDropdownMenu);
    }
    textEditor.value = example.code;
    if (programNameInput) {
      programNameInput.value = example.name;
    }
    if (editorMode !== 'text') {
      setEditorMode('text', false);
    }
    if (workspace && typeof KnexTextProgramming !== 'undefined' && typeof KnexTextProgramming.compileToXml === 'function') {
      try {
        const xml = KnexTextProgramming.compileToXml(example.code);
        workspace.clear();
        Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xml), workspace);
        textSourceSnapshot = example.code;
        textWorkspaceSnapshot = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
      } catch (_) {
        textSourceSnapshot = null;
        textWorkspaceSnapshot = null;
      }
    }
    validateTextProgram();
    updateCodeGutter();
    updateCodeHighlighting();
    renderCompletions();
    renderSfcPreview();
    updateWorkspaceResourceEstimate();
    scheduleTextDraftRecovery();
    setProgramStatus(`Loaded runnable example "${example.title}".`, 'success');
    return true;
  }

  const exampleButtons = typeof document.querySelectorAll === 'function'
    ? document.querySelectorAll('[data-kbas-example]')
    : [];
  Array.from(exampleButtons).forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn.dataset && btn.dataset.kbasExample) || btn.getAttribute('data-kbas-example');
      loadBuiltinKbasExample(id);
    });
  });

  if (typeof window !== 'undefined') {
    window.__knexWorkspace = workspace;
    window.__knexSfcPreview = renderSfcPreview;
    window.__knexLoadKbasExample = loadBuiltinKbasExample;
    window.__knexSoundAudition = soundAudition;
    window.__knexLcdStudio = lcdStudioUi ? lcdStudioUi.exportBridge() : {
      getEditor: () => null,
      render: () => {},
      mirror: () => {},
      init: () => {},
      buildImageArea: () => null,
      getImageAreaBase64: () => null,
    };
    window.getCurrentWorkspaceXml = getCurrentWorkspaceXml;
  }
  updateWorkspaceResourceEstimate();
});
