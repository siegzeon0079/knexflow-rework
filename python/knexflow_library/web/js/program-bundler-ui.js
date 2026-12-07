(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexProgramBundlerUi = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EMPTY_BLOCKLY_XML = '<xml xmlns="https://developers.google.com/blockly/xml"></xml>';
  const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

  function sanitizeFilename(rawName, fallback) {
    return (String(rawName || '').trim() || fallback)
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
  }

  async function defaultSaveFile(fileName, content, mimeType) {
    if (typeof KnexPlatformBridge !== 'undefined' && typeof KnexPlatformBridge.saveExportFile === 'function') {
      return KnexPlatformBridge.saveExportFile(fileName, content, mimeType);
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href = url;
    download.download = fileName;
    download.click();
    if (typeof setTimeout === 'function') {
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
    } else {
      URL.revokeObjectURL(url);
    }
    return { saved: true, method: 'blob', fileName: fileName };
  }

  function extractLcdFrames(getLcdStudioUi) {
    const lcdFrames = [];
    const lcdStudioUi = typeof getLcdStudioUi === 'function' ? getLcdStudioUi() : null;
    const lcdEditor = lcdStudioUi && typeof lcdStudioUi.getEditor === 'function'
      ? lcdStudioUi.getEditor()
      : null;
    if (lcdEditor && Array.isArray(lcdEditor.frames) && typeof KnexImageEditor !== 'undefined') {
      for (let i = 0; i < lcdEditor.frames.length; i++) {
        const grid = lcdEditor.frames[i];
        if (grid && grid.some(row => row && row.some(p => p !== 0))) {
          const hex = Array.from(KnexImageEditor.encodeBitmapFrame(grid))
            .map(b => b.toString(16).padStart(2, '0')).join('');
          lcdFrames.push({ frame: i, hex: hex });
        }
      }
    }
    return lcdFrames;
  }

  function extractArenaConfig(win) {
    const arenaApi = win && win.knexVirtualArena;
    if (!arenaApi) return undefined;
    try {
      const arenaConfig = typeof arenaApi.getConfig === 'function'
        ? arenaApi.getConfig()
        : {};
      return {
        preset: arenaConfig.preset || 'slalom',
        drivetrain: arenaConfig.drivetrain,
        robotPose: arenaConfig.robotPose,
        obstacles: arenaConfig.obstacles
      };
    } catch (_) {
      return undefined;
    }
  }

  function create(options) {
    const opts = options || {};
    const elements = opts.elements || {};
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const win = opts.window || (typeof window !== 'undefined' ? window : null);

    const exportProjectButton = elements.exportProjectButton || (doc && doc.getElementById('exportProjectBtn'));
    const importProjectButton = elements.importProjectButton || (doc && doc.getElementById('importProjectBtn'));
    const importProjectFile = elements.importProjectFile || (doc && doc.getElementById('importProjectFile'));
    const exportProgramButton = elements.exportProgramButton || (doc && doc.getElementById('exportProgramBtn'));
    const importProgramButton = elements.importProgramButton || (doc && doc.getElementById('importProgramBtn'));
    const importProgramFile = elements.importProgramFile || (doc && doc.getElementById('importProgramFile'));
    const backupProgramLibraryButton = elements.backupProgramLibraryButton || (doc && doc.getElementById('backupProgramLibraryBtn'));
    const restoreProgramLibraryButton = elements.restoreProgramLibraryButton || (doc && doc.getElementById('restoreProgramLibraryBtn'));
    const restoreProgramLibraryFile = elements.restoreProgramLibraryFile || (doc && doc.getElementById('restoreProgramLibraryFile'));

    const getEditorState = opts.getEditorState;
    const setEditorState = opts.setEditorState;
    const saveProgram = opts.saveProgram;
    const refreshSavedPrograms = opts.refreshSavedPrograms;
    const setProgramStatus = opts.setProgramStatus || function () {};
    const validateProgramXml = opts.validateProgramXml;
    const readSavedPrograms = opts.readSavedPrograms;
    const restorePrograms = opts.restorePrograms;
    const workspaceXmlToText = opts.workspaceXmlToText;
    const hasExecutableCode = opts.hasExecutableCode;
    const getLcdStudioUi = opts.getLcdStudioUi;
    const initLcdStudio = opts.initLcdStudio;
    const renderLcdCanvas = opts.renderLcdCanvas;
    const mirrorToVirtualLcd = opts.mirrorToVirtualLcd;
    const saveFile = opts.saveFile || defaultSaveFile;
    const confirmFn = opts.confirm || (win && typeof win.confirm === 'function' ? win.confirm.bind(win) : function () { return true; });
    const getBundler = opts.getBundler || function () {
      return typeof KnexProjectBundler !== 'undefined' ? KnexProjectBundler : null;
    };
    const getLibraryBackup = opts.getLibraryBackup || function () {
      return typeof KnexProgramLibraryBackup !== 'undefined' ? KnexProgramLibraryBackup : null;
    };
    const getTextProgramming = opts.getTextProgramming || function () {
      return (win && win.KnexTextProgramming) || (typeof KnexTextProgramming !== 'undefined' ? KnexTextProgramming : null);
    };
    const getBlockly = opts.getBlockly || function () {
      return typeof Blockly !== 'undefined' ? Blockly : null;
    };

    async function exportProject() {
      try {
        const bundler = getBundler();
        if (!bundler) {
          throw new Error('KnexProjectBundler is not loaded.');
        }
        const state = getEditorState();
        const fileBaseName = sanitizeFilename(state.name, 'knex-project');
        let kinexbasic = state.text || '';
        const blocklyXml = state.blocklyXml || '';

        const blockly = getBlockly();
        if (state.editorMode === 'blocks' && !kinexbasic.trim() && blocklyXml && blockly && typeof workspaceXmlToText === 'function') {
          try {
            const dom = blockly.utils.xml.textToDom(blocklyXml);
            kinexbasic = workspaceXmlToText(dom);
          } catch (_) {}
        }

        const bundle = bundler.createProjectBundle({
          metadata: {
            name: (state.name || '').trim() || 'Untitled Project',
            targetSlot: Number(state.slot) || 0,
            targetDevice: 'KNEX-ControlBox-PIC16F1527'
          },
          program: {
            editorMode: state.editorMode === 'blocks' ? 'blocks' : 'text',
            kinexbasic: kinexbasic,
            blocklyXml: blocklyXml
          },
          assets: {
            lcdFrames: extractLcdFrames(getLcdStudioUi),
            audioTracks: []
          },
          arena: extractArenaConfig(win)
        });

        const json = JSON.stringify(bundle, null, 2);
        const saveRes = await saveFile(`${fileBaseName}.knexproj`, json, 'application/json');
        const statusMsg = saveRes && saveRes.path
          ? `Exported project to ${saveRes.path}.`
          : `Exported project "${fileBaseName}.knexproj".`;
        setProgramStatus(statusMsg, 'success');
        return bundle;
      } catch (error) {
        setProgramStatus(`Could not export project: ${error.message}`, 'error');
        return null;
      }
    }

    async function importProjectFromFile(file) {
      if (!file) return false;
      try {
        const bundler = getBundler();
        if (!bundler) {
          throw new Error('KnexProjectBundler is not loaded.');
        }
        const text = await file.text();
        const bundle = bundler.parseProjectBundle(text);

        const name = bundle.metadata && bundle.metadata.name
          ? bundle.metadata.name
          : file.name.replace(/\.knexproj$/i, '').slice(0, 60);

        const pMode = bundle.program.editorMode || 'text';
        const kinexbasic = bundle.program.kinexbasic || '';
        const blocklyXml = bundle.program.blocklyXml || '';

        let xmlToSave = blocklyXml;
        let textToSave = kinexbasic;

        const textProg = getTextProgramming();
        const blockly = getBlockly();

        if (textToSave && !xmlToSave && textProg) {
          try {
            xmlToSave = (typeof hasExecutableCode === 'function' && hasExecutableCode(textToSave))
              ? textProg.toBlocklyXml(textProg.parse(textToSave))
              : EMPTY_BLOCKLY_XML;
          } catch (_) {}
        } else if (xmlToSave && !textToSave && blockly && typeof workspaceXmlToText === 'function') {
          try {
            const dom = blockly.utils.xml.textToDom(xmlToSave);
            textToSave = workspaceXmlToText(dom);
          } catch (_) {}
        }

        saveProgram(name, xmlToSave || EMPTY_BLOCKLY_XML, false, textToSave);

        if (pMode === 'text' && textToSave) {
          setEditorState({
            name: name,
            text: textToSave,
            blocklyXml: xmlToSave,
            editorMode: 'text',
            dispatchTextInput: true,
            scheduleResize: true
          });
        } else if (xmlToSave) {
          setEditorState({
            name: name,
            text: textToSave || undefined,
            blocklyXml: xmlToSave,
            throwOnXmlError: true,
            editorMode: 'blocks',
            scheduleResize: true
          });
        } else {
          setEditorState({ name: name, scheduleResize: true });
        }

        if (bundle.assets && Array.isArray(bundle.assets.lcdFrames) && bundle.assets.lcdFrames.length > 0) {
          const currentLcdUi = typeof getLcdStudioUi === 'function' ? getLcdStudioUi() : null;
          if (currentLcdUi && !currentLcdUi.getEditor() && typeof KnexImageEditor !== 'undefined' && typeof initLcdStudio === 'function') {
            initLcdStudio();
          }
          const activeLcdUi = typeof getLcdStudioUi === 'function' ? getLcdStudioUi() : null;
          const lcdEditor = activeLcdUi ? activeLcdUi.getEditor() : null;
          if (lcdEditor && typeof KnexImageEditor !== 'undefined') {
            for (const item of bundle.assets.lcdFrames) {
              if (item.hex && Number.isInteger(item.frame) && item.frame >= 0 && item.frame < 32) {
                const hexMatches = item.hex.match(/.{1,2}/g);
                if (hexMatches) {
                  const bytes = new Uint8Array(hexMatches.map(b => parseInt(b, 16)));
                  lcdEditor.frames[item.frame] = KnexImageEditor.decodeBitmapFrame(bytes);
                }
              }
            }
            if (typeof renderLcdCanvas === 'function') renderLcdCanvas();
            if (typeof mirrorToVirtualLcd === 'function') mirrorToVirtualLcd();
          }
        }

        if (bundle.arena && win && win.knexVirtualArena && typeof win.knexVirtualArena.loadConfig === 'function') {
          try {
            win.knexVirtualArena.loadConfig(bundle.arena);
          } catch (_) {}
        }

        setProgramStatus(`Opened project "${name}.knexproj" successfully.`, 'success');
        return true;
      } catch (error) {
        setProgramStatus(`Could not open project: ${error.message}`, 'error');
        return false;
      }
    }

    async function exportProgramXml() {
      try {
        const state = getEditorState();
        const fileBaseName = sanitizeFilename(state.name, 'knex-program');
        await saveFile(`${fileBaseName}.xml`, state.blocklyXml || '', 'application/xml');
        setProgramStatus(`Exported "${fileBaseName}.xml".`, 'success');
        return true;
      } catch (error) {
        setProgramStatus(`Could not export program: ${error.message}`, 'error');
        return false;
      }
    }

    async function importProgramFromFile(file) {
      if (!file) return false;
      try {
        const xmlText = await file.text();
        const xmlDom = validateProgramXml(xmlText);
        const state = getEditorState();
        const fallbackName = file.name.replace(/\.xml$/i, '').slice(0, 60);
        const name = ((state.name || '').trim() || fallbackName).trim();
        if (!name) throw new Error('Enter a name for the imported program.');

        let sourceText = null;
        let conversionError = null;
        try {
          sourceText = workspaceXmlToText(xmlDom);
        } catch (error) {
          conversionError = error;
        }

        const blockly = getBlockly();
        const textProg = getTextProgramming();
        const importedXml = (sourceText === null || !hasExecutableCode(sourceText))
          ? blockly.Xml.domToText(xmlDom)
          : textProg.toBlocklyXml(textProg.parse(sourceText));

        if (!saveProgram(name, importedXml, false, sourceText)) return false;

        if (sourceText !== null) {
          setEditorState({
            name: name,
            text: sourceText,
            blocklyXml: importedXml,
            throwOnXmlError: true,
            editorMode: 'text',
            dispatchTextInput: true,
            scheduleResize: true
          });
        } else {
          setEditorState({
            name: name,
            clearText: true,
            editorMode: 'blocks',
            workspaceDom: xmlDom,
            scheduleResize: true
          });
        }

        setProgramStatus(
          sourceText !== null
            ? `Imported "${name}" into Text mode. Its Blocks view is generated from the text source.`
            : `Imported "${name}" in Blocks mode; text conversion is not yet supported: ${conversionError.message}`,
          sourceText !== null ? 'success' : 'warning'
        );
        return true;
      } catch (error) {
        setProgramStatus(`Could not import program: ${error.message}`, 'error');
        return false;
      }
    }

    async function backupLibrary() {
      try {
        const libraryBackup = getLibraryBackup();
        const backup = libraryBackup.createBackup(readSavedPrograms());
        const date = new Date().toISOString().slice(0, 10);
        await saveFile(`knexflow-library-${date}.json`, JSON.stringify(backup, null, 2), 'application/json');
        setProgramStatus(`Backed up ${backup.programs.length} saved program${backup.programs.length === 1 ? '' : 's'}.`, 'success');
        return backup;
      } catch (error) {
        setProgramStatus(`Could not back up program library: ${error.message}`, 'error');
        return null;
      }
    }

    async function restoreLibraryFromFile(file) {
      if (!file) return false;
      try {
        if (file.size > MAX_BACKUP_BYTES) {
          throw new Error('Library backup must be smaller than 10 MB.');
        }
        const libraryBackup = getLibraryBackup();
        const backup = libraryBackup.parseBackup(JSON.parse(await file.text()));
        backup.forEach(program => {
          if (program.xml) validateProgramXml(program.xml);
        });

        const currentPrograms = readSavedPrograms();
        if (!confirmFn(
          `Restore ${backup.length} saved program${backup.length === 1 ? '' : 's'}? ` +
          `This will replace the current library of ${currentPrograms.length}.`
        )) {
          return false;
        }

        restorePrograms(backup);
        if (typeof refreshSavedPrograms === 'function') {
          refreshSavedPrograms('');
        }
        setProgramStatus(`Restored ${backup.length} saved program${backup.length === 1 ? '' : 's'} from "${file.name}".`, 'success');
        return true;
      } catch (error) {
        setProgramStatus(`Could not restore program library: ${error.message}`, 'error');
        return false;
      }
    }

    function bind() {
      if (exportProjectButton) {
        exportProjectButton.addEventListener('click', exportProject);
      }
      if (importProjectButton && importProjectFile) {
        importProjectButton.addEventListener('click', () => importProjectFile.click());
        importProjectFile.addEventListener('change', async () => {
          const file = importProjectFile.files[0];
          importProjectFile.value = '';
          await importProjectFromFile(file);
        });
      }
      if (exportProgramButton) {
        exportProgramButton.addEventListener('click', exportProgramXml);
      }
      if (importProgramButton && importProgramFile) {
        importProgramButton.addEventListener('click', () => importProgramFile.click());
        importProgramFile.addEventListener('change', async () => {
          const file = importProgramFile.files[0];
          importProgramFile.value = '';
          await importProgramFromFile(file);
        });
      }
      if (backupProgramLibraryButton) {
        backupProgramLibraryButton.addEventListener('click', backupLibrary);
      }
      if (restoreProgramLibraryButton && restoreProgramLibraryFile) {
        restoreProgramLibraryButton.addEventListener('click', () => restoreProgramLibraryFile.click());
        restoreProgramLibraryFile.addEventListener('change', async () => {
          const file = restoreProgramLibraryFile.files[0];
          restoreProgramLibraryFile.value = '';
          await restoreLibraryFromFile(file);
        });
      }
    }

    return {
      bind: bind,
      exportProject: exportProject,
      importProjectFromFile: importProjectFromFile,
      exportProgramXml: exportProgramXml,
      importProgramFromFile: importProgramFromFile,
      backupLibrary: backupLibrary,
      restoreLibraryFromFile: restoreLibraryFromFile
    };
  }

  return {
    create: create
  };
});
