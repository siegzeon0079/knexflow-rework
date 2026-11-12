/**
 * K'NEX Flow Sequential Function Chart (SFC) View Renderer
 *
 * Renders a pure KnexSfcModel into IEC 61131-3 compliant DOM elements:
 * - Concurrent execution (AND-divergence / convergence)
 * - Cyclic loops with feedback tracks
 * - Conditional decision branches (OR-divergence / convergence)
 * - Category telemetry badges and terminal steps
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexSfcView = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let activeStepper = null;

  function resolveDoc(container, explicitDoc) {
    if (explicitDoc) return explicitDoc;
    if (container && container.ownerDocument) return container.ownerDocument;
    if (typeof document !== 'undefined') return document;
    if (typeof window !== 'undefined' && window.document) return window.document;
    if (typeof globalThis !== 'undefined' && globalThis.document) return globalThis.document;
    return null;
  }

  function setStepActive(step, active, doc) {
    if (!step) return;
    if (active) {
      step.classList.add('sfc-step-active');
      let badge = step.querySelector('.sfc-token-badge');
      if (!badge && doc) {
        badge = doc.createElement('span');
        badge.className = 'sfc-token-badge';
        badge.textContent = '● ACTIVE';
        if (step.children && step.children.length > 0) {
          step.children[0].append(badge);
        } else {
          step.append(badge);
        }
      }
    } else {
      step.classList.remove('sfc-step-active');
      const badge = step.querySelector('.sfc-token-badge');
      if (badge) {
        if (typeof badge.remove === 'function') {
          badge.remove();
        } else {
          const parent = (step.children && step.children[0]) || step;
          if (parent && Array.isArray(parent.children)) {
            const idx = parent.children.indexOf(badge);
            if (idx !== -1) parent.children.splice(idx, 1);
          }
        }
      }
    }
  }

  function parseActuatorsFromStep(stepEl, currentActuators) {
    const next = { ...currentActuators };
    if (!stepEl) return next;

    const title = (stepEl.getAttribute('data-step-title') || '').toLowerCase();
    const detail = (stepEl.getAttribute('data-step-detail') || '').toLowerCase();
    const category = stepEl.getAttribute('data-step-category') || '';
    const text = `${title} ${detail}`;

    if (stepEl.classList.contains('sfc-step-terminal') || text.includes('end of sequence') || text.includes('stop all')) {
      next.motorA = 'STOP';
      next.motorB = 'STOP';
      next.motorC = 'STOP';
      next.motorD = 'STOP';
      next.sound = 'Silent';
      return next;
    }

    if (category === 'motor' || text.includes('motor') || text.includes('drive') || text.includes('turn') || text.includes('spin')) {
      if (text.includes('stop all') || text.includes('stop motors') || text.includes('coast motors')) {
        next.motorA = 'STOP';
        next.motorB = 'STOP';
        next.motorC = 'STOP';
        next.motorD = 'STOP';
      } else if (text.includes('stop motor a')) {
        next.motorA = 'STOP';
      } else if (text.includes('stop motor b')) {
        next.motorB = 'STOP';
      } else if (text.includes('stop motor c')) {
        next.motorC = 'STOP';
      } else if (text.includes('stop motor d')) {
        next.motorD = 'STOP';
      } else if (text.includes('drive forward') || text.includes('forward')) {
        const speedMatch = text.match(/speed\s*(\d+)/i) || text.match(/(\d+)%/i);
        const spd = speedMatch ? speedMatch[1] : '100';
        if (text.includes('motor a')) next.motorA = `FWD ${spd}`;
        else if (text.includes('motor b')) next.motorB = `FWD ${spd}`;
        else if (text.includes('motor c')) next.motorC = `FWD ${spd}`;
        else if (text.includes('motor d')) next.motorD = `FWD ${spd}`;
        else {
          next.motorA = `FWD ${spd}`;
          next.motorB = `FWD ${spd}`;
        }
      } else if (text.includes('drive backward') || text.includes('backward') || text.includes('reverse')) {
        const speedMatch = text.match(/speed\s*(\d+)/i) || text.match(/(\d+)%/i);
        const spd = speedMatch ? speedMatch[1] : '100';
        if (text.includes('motor a')) next.motorA = `REV ${spd}`;
        else if (text.includes('motor b')) next.motorB = `REV ${spd}`;
        else if (text.includes('motor c')) next.motorC = `REV ${spd}`;
        else if (text.includes('motor d')) next.motorD = `REV ${spd}`;
        else {
          next.motorA = `REV ${spd}`;
          next.motorB = `REV ${spd}`;
        }
      } else if (text.includes('turn left')) {
        const speedMatch = text.match(/speed\s*(\d+)/i) || text.match(/(\d+)%/i);
        const spd = speedMatch ? speedMatch[1] : '50';
        next.motorA = `REV ${spd}`;
        next.motorB = `FWD ${spd}`;
      } else if (text.includes('turn right')) {
        const speedMatch = text.match(/speed\s*(\d+)/i) || text.match(/(\d+)%/i);
        const spd = speedMatch ? speedMatch[1] : '50';
        next.motorA = `FWD ${spd}`;
        next.motorB = `REV ${spd}`;
      }
    }

    if (category === 'display' || text.includes('display') || text.includes('lcd') || text.includes('print') || text.includes('screen')) {
      if (text.includes('clear')) {
        next.lcd = '—';
      } else if (text.includes('image')) {
        const imgMatch = text.match(/image\s*(?:frame\s*)?#?(\d+)/i) || text.match(/image:\s*([^\s]+)/i);
        next.lcd = imgMatch ? `Bitmap Frame #${imgMatch[1]}` : 'Bitmap Frame';
      } else if (text.includes('print') || text.includes('text')) {
        const rawTitle = stepEl.getAttribute('data-step-title') || '';
        next.lcd = rawTitle.replace(/^Display\s*/i, '').replace(/^Print\s*/i, '') || 'Text message';
      }
    }

    if (category === 'sound' || text.includes('sound') || text.includes('synth') || text.includes('melody') || text.includes('note') || text.includes('tone')) {
      if (text.includes('synth') || text.includes('lion') || text.includes('laser') || text.includes('alarm')) {
        let name = '';
        if (text.includes('lion')) name = 'lion_roar';
        else if (text.includes('laser')) name = 'laser_beam';
        else if (text.includes('alarm')) name = 'alarm_chirp';
        else {
          const match = text.match(/synth(?:\s*sfx)?[:\s]+(?:[^\w\s]+\s*)?([a-z0-9_ ]+)/i);
          name = match ? match[1].trim().replace(/\s+/g, '_').toLowerCase() : 'custom';
        }
        next.sound = `Synth (${name})`;
      } else if (text.includes('melody')) {
        const melMatch = text.match(/melody:\s*([a-z0-9_]+)/i) || text.match(/melody\s*([a-z0-9_]+)/i);
        next.sound = melMatch ? `Melody (${melMatch[1]})` : 'Melody';
      } else if (text.includes('note')) {
        const noteMatch = text.match(/note\s*([a-g][#b]?[0-8])/i);
        const durMatch = text.match(/(\d+(?:\.\d+)?)\s*s/i);
        next.sound = noteMatch ? `Note ${noteMatch[1].toUpperCase()}${durMatch ? ` (${durMatch[1]}s)` : ''}` : 'Tone / Note';
      } else if (text.includes('tone')) {
        const freqMatch = text.match(/(\d+)\s*hz/i);
        next.sound = freqMatch ? `Tone ${freqMatch[1]} Hz` : 'Tone';
      }
    }

    return next;
  }

  function addStep(container, id, title, description, initial, category, icon, badge, doc, blockId) {
    const step = doc.createElement('article');
    const categoryClass = category ? `sfc-step-${category}` : '';
    step.className = `sfc-preview-step rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-3 text-slate-100 ${categoryClass}`;
    if (initial) step.classList.add('sfc-step-initial');
    if (id === 'END' || id === 'STOP') step.classList.add('sfc-step-terminal');
    if (badge === 'BREAK') step.classList.add('sfc-step-break');
    if (badge === 'CONTINUE') step.classList.add('sfc-step-continue');

    step.setAttribute('data-step-id', id);
    if (blockId) step.setAttribute('data-block-id', blockId);
    step.setAttribute('data-step-title', title || '');
    if (category) step.setAttribute('data-step-category', category);
    if (description) step.setAttribute('data-step-detail', description);

    step.addEventListener('click', () => {
      if (activeStepper) {
        activeStepper.activateSingleStep(step);
      }
    });

    step.setAttribute('aria-label', `${initial ? 'Initial ' : ''}step ${id}: ${title}`);

    const headerRow = doc.createElement('div');
    headerRow.className = 'flex items-center justify-between gap-2';

    const heading = doc.createElement('p');
    heading.className = `text-xs font-bold uppercase tracking-wide ${initial ? 'text-sky-300' : 'text-slate-400'}`;
    heading.textContent = `${initial ? 'Initial step' : 'Step'} ${id}`;
    headerRow.append(heading);

    if (badge) {
      const badgeSpan = doc.createElement('span');
      badgeSpan.className = 'rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-slate-800 text-slate-200 border border-slate-700';
      badgeSpan.textContent = badge;
      headerRow.append(badgeSpan);
    } else if (category && category !== 'default') {
      const categoryLabels = {
        motor: 'Drivetrain',
        sound: 'Sound',
        hardware: 'Hardware',
        display: 'Display',
        variable: 'Data',
        procedure: 'Procedure',
        thread: 'Thread',
        flow: 'Control'
      };
      const catBadge = doc.createElement('span');
      catBadge.className = 'text-[10px] font-semibold text-slate-400 opacity-90';
      catBadge.textContent = `${icon ? `${icon} ` : ''}${categoryLabels[category] || category}`;
      headerRow.append(catBadge);
    }

    const label = doc.createElement('p');
    label.className = 'mt-1 font-semibold flex items-center gap-1.5';
    if (icon && !badge) {
      const iconSpan = doc.createElement('span');
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.textContent = icon;
      label.append(iconSpan);
    }
    const labelText = doc.createElement('span');
    labelText.textContent = title;
    label.append(labelText);

    step.append(headerRow, label);

    const desc = description || '';
    if (desc) {
      const detail = doc.createElement('p');
      detail.className = 'mt-1 break-words font-mono text-xs text-slate-400';
      detail.textContent = desc;
      step.append(detail);
    }
    container.append(step);
  }

  function addTransition(container, label, doc) {
    const transition = doc.createElement('div');
    transition.className = 'sfc-preview-transition sfc-transition-enabled flex flex-col items-center text-center text-xs text-amber-200 my-1';
    const arrow = doc.createElement('span');
    arrow.className = 'text-lg leading-4 text-amber-400';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↓';
    const bar = doc.createElement('span');
    bar.className = 'my-1 h-1 w-20 rounded bg-amber-400 shadow-sm shadow-amber-400/50';
    const condition = doc.createElement('span');
    condition.className = 'sfc-transition-condition px-2 py-0.5 rounded bg-slate-900/80 border border-amber-500/30 font-mono text-[11px] text-amber-200';
    condition.textContent = label;
    condition.setAttribute('data-original-label', label);

    condition.addEventListener('click', () => {
      if (activeStepper) {
        activeStepper.toggleForceTransition(transition);
      }
    });

    transition.append(arrow, bar, condition);
    container.append(transition);
    return transition;
  }

  function renderDecision(container, decisionItem, doc) {
    const decision = doc.createElement('section');
    decision.className = 'w-full';

    const decisionCard = doc.createElement('article');
    decisionCard.className = 'mx-auto w-full max-w-xl rounded-lg border-2 border-amber-500 bg-slate-900/95 px-4 py-3 text-center text-slate-100 shadow-md shadow-amber-950/40';
    decisionCard.setAttribute('aria-label', `Decision ${decisionItem.decisionStep}${decisionItem.condition ? `: ${decisionItem.condition}` : ''}`);

    const decisionHeading = doc.createElement('p');
    decisionHeading.className = 'text-xs font-bold uppercase tracking-wide text-amber-300 flex items-center justify-center gap-1.5';
    decisionHeading.innerHTML = `<span>🔀 Decision ${decisionItem.decisionStep}</span><span class="rounded bg-amber-900/60 px-1.5 py-0.2 text-[10px] text-amber-200">OR-Branch</span>`;

    const decisionText = doc.createElement('p');
    decisionText.className = 'mt-1 break-words font-mono text-sm text-amber-100';
    decisionText.textContent = decisionItem.condition || 'Choose a connected condition.';
    decisionCard.append(decisionHeading, decisionText);

    const branches = doc.createElement('div');
    branches.className = 'sfc-preview-branches mt-3';
    if (decisionItem.branches && decisionItem.branches.length > 2) {
      branches.classList.add('sfc-preview-branches-many');
    }

    (decisionItem.branches || []).forEach(branch => {
      const branchCol = doc.createElement('div');
      branchCol.className = 'sfc-preview-branch';

      const branchCard = doc.createElement('article');
      branchCard.className = 'w-full rounded-md border border-slate-700 bg-slate-950/80 p-3 text-slate-200';
      const branchTitle = doc.createElement('p');
      branchTitle.className = 'text-xs font-bold uppercase tracking-wide text-slate-400';
      branchTitle.textContent = branch.label;
      branchCard.append(branchTitle);

      const branchFlow = doc.createElement('div');
      branchFlow.className = 'sfc-preview-chart-flow mt-2';
      branchCard.append(branchFlow);

      addTransition(branchFlow, branch.label || 'branch condition', doc);
      renderSequenceItems(branchFlow, branch.items || [], doc);

      if (branch.trailingWait) {
        addTransition(branchFlow, branch.trailingWait, doc);
      }
      if (branch.stoppedAtUnsupported) {
        const stopped = doc.createElement('p');
        stopped.className = 'text-center text-xs text-amber-300';
        stopped.textContent = 'Preview stops at an unsupported block.';
        branchFlow.append(stopped);
      }

      branchCol.append(branchCard);
      branches.append(branchCol);
    });

    const join = doc.createElement('div');
    join.className = 'sfc-branch-join mt-3 flex flex-col items-center';
    const joinBar = doc.createElement('div');
    joinBar.className = 'h-1 w-24 rounded bg-slate-600 mb-1';
    const joinText = doc.createElement('p');
    joinText.className = 'text-center text-xs font-bold uppercase tracking-wide text-slate-400';
    joinText.textContent = decisionItem.joinLabel || 'Branches Rejoin';
    join.append(joinBar, joinText);

    decision.append(decisionCard, branches, join);
    container.append(decision);
  }

  function renderLoop(container, loopItem, doc) {
    const loop = doc.createElement('section');
    loop.className = 'sfc-preview-loop';
    const loopTitle = loopItem.title || loopItem.description || 'Loop';
    loop.setAttribute('aria-label', `Loop ${loopItem.loopId}: ${loopTitle}`);

    // Loop header step (Evaluation step in SFC)
    const loopHeader = doc.createElement('div');
    loopHeader.className = 'sfc-loop-header mb-2';
    const loopBadge = loopItem.badge || loopItem.loopBadge || 'LOOP';
    addStep(loopHeader, loopItem.loopId, loopTitle, loopItem.detail || '', false, 'flow', '🔁', loopBadge, doc);
    loop.append(loopHeader);

    // Transition entering loop body
    addTransition(loop, loopItem.enterCondition, doc);

    // Loop body container with visible left loop track
    const bodyWrapper = doc.createElement('div');
    bodyWrapper.className = 'sfc-loop-track';
    loop.append(bodyWrapper);

    const bodyItems = loopItem.bodyItems || (loopItem.body && loopItem.body.items) || [];
    if (bodyItems.length) {
      renderSequenceItems(bodyWrapper, bodyItems, doc);
      const trailingWait = loopItem.bodyTrailingWait || (loopItem.body && loopItem.body.trailingWait);
      if (trailingWait) {
        addTransition(bodyWrapper, trailingWait, doc);
      }
      const stoppedAtUnsupported = loopItem.bodyStoppedAtUnsupported || (loopItem.body && loopItem.body.stoppedAtUnsupported);
      if (stoppedAtUnsupported) {
        const stopped = doc.createElement('p');
        stopped.className = 'text-center text-xs text-amber-300';
        stopped.textContent = 'Preview stops at an unsupported block.';
        bodyWrapper.append(stopped);
      }
    } else {
      const empty = doc.createElement('p');
      empty.className = 'text-xs text-slate-400 py-2';
      empty.textContent = 'Empty loop body; immediately evaluates next iteration.';
      bodyWrapper.append(empty);
    }

    // Loopback indicator inside loop body pointing back to loop header
    const loopback = doc.createElement('div');
    loopback.className = 'sfc-loopback-indicator';
    const loopIcon = doc.createElement('span');
    loopIcon.className = 'text-base text-violet-400 font-bold';
    loopIcon.setAttribute('aria-hidden', 'true');
    loopIcon.textContent = '⮌';
    const loopText = doc.createElement('span');
    const loopbackLabel = loopItem.loopbackText || loopItem.loopBackText || 'loop cycle';
    loopText.textContent = `Loop back to ${loopItem.loopId} (${loopbackLabel})`;
    loopback.append(loopIcon, loopText);
    bodyWrapper.append(loopback);

    container.append(loop);

    // Loop exit transition leading outside
    addTransition(container, loopItem.exitCondition, doc);
  }

  function renderSequenceItems(container, items, doc) {
    (items || []).forEach(item => {
      if (item.type === 'transition') {
        addTransition(container, item.label, doc);
      } else if (item.type === 'step') {
        addStep(container, item.id, item.title, item.detail || item.description, item.initial, item.category, item.icon, item.badge, doc, item.blockId);
      } else if (item.type === 'decision') {
        renderDecision(container, item, doc);
      } else if (item.type === 'loop') {
        renderLoop(container, item, doc);
      }
    });
  }

  function renderConcurrentChart(chart, sfcPreviewFlow, doc) {
    const chartSection = doc.createElement('section');
    chartSection.className = 'sfc-preview-chart';

    const heading = doc.createElement('h3');
    heading.className = 'mb-2 text-sm font-bold uppercase tracking-wide text-slate-200 flex items-center gap-2';
    heading.textContent = chart.title || '⚡ Concurrent System Execution (IEC 61131-3 AND-Divergence)';

    const flow = doc.createElement('div');
    flow.className = 'sfc-preview-chart-flow';
    chartSection.append(heading, flow);
    sfcPreviewFlow.append(chartSection);

    if (chart.initialStep) {
      addStep(flow, chart.initialStep.id, chart.initialStep.title, chart.initialStep.detail, true, chart.initialStep.category || 'thread', chart.initialStep.icon || '⚡', '', doc);
    }
    if (chart.initialTransition) {
      addTransition(flow, chart.initialTransition, doc);
    }

    // IEC 61131-3 Simultaneous Divergence (double bar)
    const divergence = doc.createElement('div');
    divergence.className = 'sfc-parallel-divergence';
    const bar1 = doc.createElement('div');
    bar1.className = 'sfc-parallel-bar';
    const bar2 = doc.createElement('div');
    bar2.className = 'sfc-parallel-bar';
    const dLabel = doc.createElement('div');
    dLabel.className = 'sfc-parallel-label';
    dLabel.textContent = `⚡ Simultaneous Execution (AND-Divergence): Main Sequence + ${chart.threadCount || 0} Concurrent Thread(s)`;
    divergence.append(bar1, bar2, dLabel);
    flow.append(divergence);

    // Concurrent threads grid
    const grid = doc.createElement('div');
    grid.className = 'sfc-parallel-threads-grid';

    // 1. Main Thread Column
    if (chart.mainThread) {
      const mainCol = doc.createElement('div');
      mainCol.className = 'sfc-thread-column';
      const mainHeading = doc.createElement('h4');
      mainHeading.className = 'text-xs font-bold uppercase tracking-wide text-sky-300 mb-2 border-b border-sky-800 pb-1 w-full text-center';
      mainHeading.textContent = chart.mainThread.title || '🧵 Main Sequence (when program starts)';
      const mainFlow = doc.createElement('div');
      mainFlow.className = 'sfc-preview-chart-flow w-full';
      mainCol.append(mainHeading, mainFlow);
      grid.append(mainCol);

      renderSequenceItems(mainFlow, chart.mainThread.items, doc);
      addTransition(mainFlow, chart.mainThread.stoppedAtUnsupported
        ? 'preview ends here'
        : chart.mainThread.trailingWait || 'end of sequence', doc);
      addStep(mainFlow, 'END', 'End of Main Sequence', '', false, 'terminal', '', '', doc);
    }

    // 2. Background Thread Columns
    (chart.backgroundThreads || []).forEach(tCol => {
      const threadCol = doc.createElement('div');
      threadCol.className = 'sfc-thread-column';
      const tHeading = doc.createElement('h4');
      tHeading.className = 'text-xs font-bold uppercase tracking-wide text-amber-300 mb-2 border-b border-amber-800 pb-1 w-full text-center';
      tHeading.textContent = tCol.title || `🧵 Thread: ${tCol.name}`;
      const tFlow = doc.createElement('div');
      tFlow.className = 'sfc-preview-chart-flow w-full';
      threadCol.append(tHeading, tFlow);
      grid.append(threadCol);

      renderSequenceItems(tFlow, tCol.items, doc);
      addTransition(tFlow, tCol.stoppedAtUnsupported
        ? 'preview ends here'
        : tCol.trailingWait || 'end of thread', doc);
      addStep(tFlow, 'END', `End of Thread ${tCol.name}`, '', false, 'terminal', '', '', doc);
    });

    flow.append(grid);

    // Convergence indicator
    const convergence = doc.createElement('div');
    convergence.className = 'sfc-parallel-convergence';
    const cLabel = doc.createElement('div');
    cLabel.className = 'sfc-parallel-label';
    cLabel.textContent = '⚡ Concurrent Threads Active / Coordinated Execution';
    const cBar1 = doc.createElement('div');
    cBar1.className = 'sfc-parallel-bar';
    const cBar2 = doc.createElement('div');
    cBar2.className = 'sfc-parallel-bar';
    convergence.append(cLabel, cBar1, cBar2);
    flow.append(convergence);
  }

  function renderStandardChart(chart, sfcPreviewFlow, doc) {
    const chartSection = doc.createElement('section');
    chartSection.className = 'sfc-preview-chart';

    const heading = doc.createElement('h3');
    heading.className = 'mb-2 text-sm font-bold uppercase tracking-wide text-slate-200';
    heading.textContent = chart.title;

    const flow = doc.createElement('div');
    flow.className = 'sfc-preview-chart-flow';
    chartSection.append(heading, flow);
    sfcPreviewFlow.append(chartSection);

    if (chart.initialStep) {
      addStep(flow, chart.initialStep.id, chart.initialStep.title, chart.initialStep.detail, true, 'default', '', '', doc);
    }

    renderSequenceItems(flow, chart.items || [], doc);

    if (chart.returnValue) {
      addTransition(flow, `return ${chart.returnValue}`, doc);
      addStep(flow, chart.returnStepId || 'P_RET', 'Return value', chart.returnValue, false, 'variable', '🔢', '', doc);
    }

    addTransition(flow, chart.stoppedAtUnsupported
      ? 'preview ends here'
      : chart.trailingWait || 'end of chart', doc);

    addStep(flow, chart.type === 'thread' ? 'STOP' : 'END', `${chart.title} end`, '', false, 'terminal', '', '', doc);
  }

  class KnexSfcStepper {
    constructor(container, doc) {
      this.container = container;
      this.doc = doc;
      this.stepCount = 0;
      this.activeSteps = new Set();
      this.isRunning = false;
      this.intervalId = null;
      this.speed = 1000;
      this.actuators = {
        motorA: 'STOP',
        motorB: 'STOP',
        motorC: 'STOP',
        motorD: 'STOP',
        lcd: '—',
        sound: 'Silent'
      };

      this.playBtn = null;
      this.stepBtn = null;
      this.resetBtn = null;
      this.speedSelect = null;
      this.stateBadge = null;
      this.stepCountEl = null;
      this.motorsAbEl = null;
      this.motorsCdEl = null;
      this.lcdEl = null;
      this.soundEl = null;
    }

    bindUi() {
      if (!this.doc) return;
      this.playBtn = this.doc.getElementById('sfcSimPlayBtn');
      this.stepBtn = this.doc.getElementById('sfcSimStepBtn');
      this.resetBtn = this.doc.getElementById('sfcSimResetBtn');
      this.speedSelect = this.doc.getElementById('sfcSimSpeedSelect');
      this.stateBadge = this.doc.getElementById('sfcSimStateBadge');
      this.stepCountEl = this.doc.getElementById('sfcSimStepCount');
      this.motorsAbEl = this.doc.getElementById('sfcActuatorMotorsAB');
      this.motorsCdEl = this.doc.getElementById('sfcActuatorMotorsCD');
      this.lcdEl = this.doc.getElementById('sfcActuatorLcd');
      this.soundEl = this.doc.getElementById('sfcActuatorSound');

      if (this.playBtn) {
        this.playBtn.addEventListener('click', () => this.toggleRun());
      }
      if (this.stepBtn) {
        this.stepBtn.addEventListener('click', () => {
          this.pause();
          this.stepNext();
        });
      }
      if (this.resetBtn) {
        this.resetBtn.addEventListener('click', () => this.reset());
      }
      if (this.speedSelect) {
        this.speedSelect.addEventListener('change', (e) => {
          const val = e && e.target ? e.target.value : this.speedSelect.value;
          this.setSpeed(val);
        });
      }
    }

    setSpeed(speedVal) {
      this.speed = speedVal;
      if (this.isRunning) {
        this.pause();
        this.start();
      }
    }

    reset() {
      this.pause();
      this.stepCount = 0;

      const allSteps = Array.from(this.container.querySelectorAll('.sfc-preview-step'));
      allSteps.forEach(s => setStepActive(s, false, this.doc));
      this.activeSteps.clear();

      this.actuators = {
        motorA: 'STOP',
        motorB: 'STOP',
        motorC: 'STOP',
        motorD: 'STOP',
        lcd: '—',
        sound: 'Silent'
      };

      const initials = Array.from(this.container.querySelectorAll('.sfc-step-initial'));
      const toActivate = initials.length > 0 ? initials : (allSteps[0] ? [allSteps[0]] : []);

      toActivate.forEach(s => {
        setStepActive(s, true, this.doc);
        this.activeSteps.add(s);
        this.actuators = parseActuatorsFromStep(s, this.actuators);
      });

      this.updateControlsUi('● READY');
      this.updateActuatorCard();
    }

    activateSingleStep(stepEl) {
      if (!stepEl) return;
      const allSteps = Array.from(this.container.querySelectorAll('.sfc-preview-step'));
      allSteps.forEach(s => setStepActive(s, false, this.doc));
      this.activeSteps.clear();

      setStepActive(stepEl, true, this.doc);
      this.activeSteps.add(stepEl);

      this.actuators = parseActuatorsFromStep(stepEl, this.actuators);
      this.updateControlsUi(stepEl.classList.contains('sfc-step-terminal') ? '● COMPLETED' : '● ACTIVE');
      this.updateActuatorCard();

      // Synchronize with active block in workspace if blockId is present
      const blockId = stepEl.getAttribute('data-block-id');
      if (blockId && typeof window !== 'undefined' && window.__knexWorkspace && typeof window.__knexWorkspace.highlightBlock === 'function') {
        window.__knexWorkspace.highlightBlock(blockId);
      }
    }

    toggleForceTransition(transitionEl) {
      if (!transitionEl) return;
      const condition = transitionEl.querySelector('.sfc-transition-condition') || transitionEl.querySelector('span:last-child');
      if (!condition) return;

      const isForced = transitionEl.classList.contains('sfc-transition-forced');
      if (isForced) {
        transitionEl.classList.remove('sfc-transition-forced');
        const orig = condition.getAttribute('data-original-label') || condition.textContent.replace(/^\[FORCED\]\s*/, '');
        condition.textContent = orig;
      } else {
        transitionEl.classList.add('sfc-transition-forced');
        const orig = condition.getAttribute('data-original-label') || condition.textContent;
        condition.setAttribute('data-original-label', orig);
        condition.textContent = `[FORCED] ${orig}`;

        this.stepNext();
      }
    }

    stepNext() {
      if (!this.container) return;
      const allSteps = Array.from(this.container.querySelectorAll('.sfc-preview-step'));
      if (allSteps.length === 0) return;

      if (this.activeSteps.size === 0) {
        this.reset();
        return;
      }

      const activeArr = Array.from(this.activeSteps);
      const allTerminal = activeArr.every(s =>
        s.classList.contains('sfc-step-terminal') ||
        s.getAttribute('data-step-id') === 'END' ||
        s.getAttribute('data-step-id') === 'STOP'
      );
      if (allTerminal) {
        this.pause();
        this.updateControlsUi('● COMPLETED');
        return;
      }

      const nextStepsSet = new Set();
      const threadColumns = Array.from(this.container.querySelectorAll('.sfc-thread-column'));

      if (threadColumns.length > 0) {
        const initials = Array.from(this.container.querySelectorAll('.sfc-step-initial'));
        const mainInitial = initials[0];
        if (mainInitial && this.activeSteps.has(mainInitial)) {
          threadColumns.forEach(col => {
            const firstStep = col.querySelector('.sfc-preview-step');
            if (firstStep) nextStepsSet.add(firstStep);
          });
        } else {
          threadColumns.forEach(col => {
            const colSteps = Array.from(col.querySelectorAll('.sfc-preview-step'));
            let activeColStep = null;
            let activeIdx = -1;
            colSteps.forEach((s, idx) => {
              if (this.activeSteps.has(s)) {
                activeColStep = s;
                activeIdx = idx;
              }
            });

            if (activeColStep) {
              if (activeIdx < colSteps.length - 1) {
                nextStepsSet.add(colSteps[activeIdx + 1]);
              } else {
                nextStepsSet.add(activeColStep);
              }
            }
          });
        }
      } else {
        activeArr.forEach(currStep => {
          const nexts = this.resolveNextStepsForSingle(currStep, allSteps);
          nexts.forEach(s => nextStepsSet.add(s));
        });
      }

      if (nextStepsSet.size === 0) {
        this.pause();
        this.updateControlsUi('● COMPLETED');
        return;
      }

      activeArr.forEach(s => setStepActive(s, false, this.doc));
      this.activeSteps.clear();

      nextStepsSet.forEach(s => {
        setStepActive(s, true, this.doc);
        this.activeSteps.add(s);
        this.actuators = parseActuatorsFromStep(s, this.actuators);
      });

      this.stepCount++;

      const isCompleted = Array.from(this.activeSteps).every(s =>
        s.classList.contains('sfc-step-terminal') ||
        s.getAttribute('data-step-id') === 'END' ||
        s.getAttribute('data-step-id') === 'STOP'
      );

      if (isCompleted) {
        if (this.isRunning) this.pause();
        this.updateControlsUi('● COMPLETED');
      } else {
        this.updateControlsUi(this.isRunning ? '▶ RUNNING' : '● STEPPING');
      }

      this.updateActuatorCard();
    }

    resolveNextStepsForSingle(currentStep, allSteps) {
      // 1. Loop check
      const loops = Array.from(this.container.querySelectorAll('.sfc-preview-loop'));
      for (const loopEl of loops) {
        const header = loopEl.querySelector('.sfc-loop-header');
        const headerStep = header ? header.querySelector('.sfc-preview-step') : null;
        const track = loopEl.querySelector('.sfc-loop-track');
        const bodySteps = track ? Array.from(track.querySelectorAll('.sfc-preview-step')) : [];
        const loopSteps = [headerStep, ...bodySteps].filter(Boolean);
        const maxIdx = Math.max(...loopSteps.map(s => allSteps.indexOf(s)));
        const stepAfterLoop = maxIdx !== -1 && maxIdx < allSteps.length - 1 ? allSteps[maxIdx + 1] : null;

        const forcedTransitions = this.container.querySelectorAll('.sfc-transition-forced');
        const exitForced = forcedTransitions && forcedTransitions.length > 0;

        if (currentStep === headerStep) {
          if (exitForced && stepAfterLoop) {
            return [stepAfterLoop];
          }
          if (bodySteps.length > 0) {
            return [bodySteps[0]];
          }
          return stepAfterLoop ? [stepAfterLoop] : [];
        }

        const bodyIdx = bodySteps.indexOf(currentStep);
        if (bodyIdx !== -1) {
          if (bodyIdx < bodySteps.length - 1) {
            return [bodySteps[bodyIdx + 1]];
          }
          if (exitForced && stepAfterLoop) {
            return [stepAfterLoop];
          }
          return headerStep ? [headerStep] : [];
        }
      }

      // 2. Decision check
      const decisions = Array.from(this.container.querySelectorAll('.sfc-preview-branches'));
      for (const branchesEl of decisions) {
        const branches = Array.from(branchesEl.querySelectorAll('.sfc-preview-branch'));
        const allDecisionSteps = Array.from(branchesEl.querySelectorAll('.sfc-preview-step'));
        const maxIdx = Math.max(...allDecisionSteps.map(s => allSteps.indexOf(s)));
        const stepAfterDecision = maxIdx !== -1 && maxIdx < allSteps.length - 1 ? allSteps[maxIdx + 1] : null;

        for (const branch of branches) {
          const branchSteps = Array.from(branch.querySelectorAll('.sfc-preview-step'));
          const bIdx = branchSteps.indexOf(currentStep);
          if (bIdx !== -1) {
            if (bIdx < branchSteps.length - 1) {
              return [branchSteps[bIdx + 1]];
            }
            return stepAfterDecision ? [stepAfterDecision] : [];
          }
        }

        // Check if currentStep immediately precedes this decision
        const firstDecisionStep = allDecisionSteps[0];
        if (firstDecisionStep && allSteps.indexOf(firstDecisionStep) === allSteps.indexOf(currentStep) + 1) {
          for (const branch of branches) {
            const forcedInBranch = branch.querySelector('.sfc-transition-forced');
            if (forcedInBranch) {
              const bStep = branch.querySelector('.sfc-preview-step');
              if (bStep) return [bStep];
            }
          }
          if (firstDecisionStep) return [firstDecisionStep];
        }
      }

      // 3. Fallback: linear sequence in allSteps
      const idx = allSteps.indexOf(currentStep);
      if (idx !== -1 && idx < allSteps.length - 1) {
        return [allSteps[idx + 1]];
      }

      return [];
    }

    start() {
      if (this.speed === 'manual') return;
      const allTerminal = Array.from(this.activeSteps).every(s =>
        s.classList.contains('sfc-step-terminal') ||
        s.getAttribute('data-step-id') === 'END' ||
        s.getAttribute('data-step-id') === 'STOP'
      );
      if (allTerminal) {
        this.reset();
      }

      this.isRunning = true;
      if (this.intervalId) {
        clearInterval(this.intervalId);
      }
      const delay = Math.max(100, Number(this.speed) || 1000);
      this.intervalId = setInterval(() => {
        this.stepNext();
      }, delay);

      this.updateControlsUi('▶ RUNNING');
    }

    pause() {
      this.isRunning = false;
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
      this.updateControlsUi(this.stepCount === 0 ? '● READY' : '⏸ PAUSED');
    }

    toggleRun() {
      if (this.isRunning) {
        this.pause();
      } else {
        this.start();
      }
    }

    updateControlsUi(statusText) {
      if (this.stateBadge) {
        const text = statusText || (this.isRunning ? '▶ RUNNING' : (this.stepCount === 0 ? '● READY' : '⏸ PAUSED'));
        this.stateBadge.textContent = text;
        if (text.includes('RUNNING')) {
          this.stateBadge.className = 'rounded px-2 py-0.5 text-xs font-mono font-bold bg-emerald-950 text-emerald-300 border border-emerald-700';
        } else if (text.includes('COMPLETED')) {
          this.stateBadge.className = 'rounded px-2 py-0.5 text-xs font-mono font-bold bg-indigo-950 text-indigo-300 border border-indigo-700';
        } else if (text.includes('PAUSED')) {
          this.stateBadge.className = 'rounded px-2 py-0.5 text-xs font-mono font-bold bg-amber-950 text-amber-300 border border-amber-700';
        } else {
          this.stateBadge.className = 'rounded px-2 py-0.5 text-xs font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700';
        }
      }

      if (this.stepCountEl) {
        this.stepCountEl.textContent = `Step #${this.stepCount}`;
      }

      if (this.playBtn) {
        this.playBtn.textContent = this.isRunning ? '⏸ Pause' : '▶ Run Sim';
      }
    }

    updateActuatorCard() {
      if (this.motorsAbEl) {
        this.motorsAbEl.textContent = `A: ${this.actuators.motorA} | B: ${this.actuators.motorB}`;
      }
      if (this.motorsCdEl) {
        this.motorsCdEl.textContent = `C: ${this.actuators.motorC} | D: ${this.actuators.motorD}`;
      }
      if (this.lcdEl) {
        this.lcdEl.textContent = this.actuators.lcd;
      }
      if (this.soundEl) {
        this.soundEl.textContent = this.actuators.sound;
      }
    }
  }

  function render(model, sfcPreviewFlow, sfcPreviewStatus, explicitDoc) {
    if (!model || !sfcPreviewFlow) return;

    const doc = resolveDoc(sfcPreviewFlow, explicitDoc);
    if (!doc) {
      throw new Error('KnexSfcView.render: unable to resolve document for DOM element creation.');
    }

    sfcPreviewFlow.replaceChildren();

    (model.charts || []).forEach(chart => {
      if (chart.type === 'concurrent' || chart.type === 'concurrent_system') {
        renderConcurrentChart(chart, sfcPreviewFlow, doc);
      } else {
        renderStandardChart(chart, sfcPreviewFlow, doc);
      }
    });

    if (model.detachedValues && model.detachedValues.length) {
      const valuesChart = doc.createElement('section');
      valuesChart.className = 'sfc-preview-chart';
      const heading = doc.createElement('h3');
      heading.className = 'mb-2 text-sm font-bold uppercase tracking-wide text-slate-200';
      heading.textContent = 'Unconnected value expressions';
      valuesChart.append(heading);

      model.detachedValues.forEach(dv => {
        const expression = doc.createElement('p');
        expression.className = 'rounded border border-cyan-800 bg-slate-900 px-3 py-2 font-mono text-sm text-cyan-100';
        expression.textContent = `Value ${dv.index}: ${dv.expression}`;
        valuesChart.append(expression);
      });
      sfcPreviewFlow.append(valuesChart);
    }

    if (sfcPreviewStatus && model.statusText) {
      sfcPreviewStatus.textContent = model.statusText;
    }

    if (activeStepper) {
      activeStepper.pause();
    }
    activeStepper = new KnexSfcStepper(sfcPreviewFlow, doc);
    activeStepper.bindUi();
    activeStepper.reset();
  }

  const viewObj = {
    render,
    addStep,
    addTransition,
    renderDecision,
    renderLoop,
    renderSequenceItems,
    KnexSfcStepper,
    getStepper: () => activeStepper,
    highlightStepByBlockId: (blockId) => {
      if (!activeStepper || !activeStepper.container) return false;
      if (!blockId) {
        return false;
      }
      const matchingStep = activeStepper.container.querySelector(`.sfc-preview-step[data-block-id="${blockId}"]`);
      if (matchingStep) {
        activeStepper.activateSingleStep(matchingStep);
        return true;
      }
      return false;
    }
  };

  Object.defineProperty(viewObj, 'stepper', {
    get: () => activeStepper,
    enumerable: true
  });

  return viewObj;
});
