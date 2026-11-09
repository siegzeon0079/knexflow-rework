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

  function resolveDoc(container, explicitDoc) {
    if (explicitDoc) return explicitDoc;
    if (container && container.ownerDocument) return container.ownerDocument;
    if (typeof document !== 'undefined') return document;
    if (typeof window !== 'undefined' && window.document) return window.document;
    if (typeof globalThis !== 'undefined' && globalThis.document) return globalThis.document;
    return null;
  }

  function addStep(container, id, title, description, initial, category, icon, badge, doc) {
    const step = doc.createElement('article');
    const categoryClass = category ? `sfc-step-${category}` : '';
    step.className = `sfc-preview-step rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-3 text-slate-100 ${categoryClass}`;
    if (initial) step.classList.add('sfc-step-initial');
    if (id === 'END' || id === 'STOP') step.classList.add('sfc-step-terminal');
    if (badge === 'BREAK') step.classList.add('sfc-step-break');
    if (badge === 'CONTINUE') step.classList.add('sfc-step-continue');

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
    transition.className = 'sfc-preview-transition flex flex-col items-center text-center text-xs text-amber-200 my-1';
    const arrow = doc.createElement('span');
    arrow.className = 'text-lg leading-4 text-amber-400';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↓';
    const bar = doc.createElement('span');
    bar.className = 'my-1 h-1 w-20 rounded bg-amber-400 shadow-sm shadow-amber-400/50';
    const condition = doc.createElement('span');
    condition.className = 'px-2 py-0.5 rounded bg-slate-900/80 border border-amber-500/30 font-mono text-[11px] text-amber-200';
    condition.textContent = label;
    transition.append(arrow, bar, condition);
    container.append(transition);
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
        addStep(container, item.id, item.title, item.detail || item.description, item.initial, item.category, item.icon, item.badge, doc);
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
  }

  return {
    render,
    addStep,
    addTransition,
    renderDecision,
    renderLoop,
    renderSequenceItems
  };
});
