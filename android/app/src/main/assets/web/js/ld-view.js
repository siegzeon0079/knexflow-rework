/**
 * K'NEX Flow — IEC 61131-3 Ladder Diagram (LD) Responsive Industrial View Renderer
 *
 * Renders pure KnexLdModel diagrams into responsive, high-fidelity SVG/DOM industrial
 * electrical schematics featuring:
 *  - Dual vertical power rails (Left: +24V L1, Right: 0V L2)
 *  - Numbered rungs with symbolic tag annotations and address badges (%I, %Q, %M)
 *  - Standard IEC 61131-3 contact glyphs: NO (--[ ]--), NC (--[/]--), Rising (--[P]--), Falling (--[N]--)
 *  - Standard IEC 61131-3 coil glyphs: Normal (--( )--), Negated (--(/)--), Set (--(S)--), Reset (--(R)--)
 *  - Parallel OR branches with clean multi-tier rail routing
 *  - Function block schematic symbols (TON, TOF, CTU, CMP) with pinouts
 *  - Real-time 50 Hz power-flow animation with emerald green (#10b981) glowing continuity
 *  - Interactive click-to-toggle simulation for student classroom labs
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./ld-model.js'));
  } else {
    root.KnexLdView = factory(root.KnexLdModel);
  }
})(typeof self !== 'undefined' ? self : this, function (KnexLdModel) {
  'use strict';

  function resolveDoc(container, explicitDoc) {
    if (explicitDoc) return explicitDoc;
    if (container && container.ownerDocument) return container.ownerDocument;
    if (typeof document !== 'undefined') return document;
    if (typeof window !== 'undefined' && window.document) return window.document;
    if (typeof globalThis !== 'undefined' && globalThis.document) return globalThis.document;
    return null;
  }

  /**
   * Renders the complete Ladder Diagram into the target container.
   *
   * @param {Object} diagram - KnexLdModel.LadderDiagram instance.
   * @param {HTMLElement} container - DOM container element.
   * @param {Object} options - { onToggleTag, interactive, state, telemetry, doc }
   */
  function render(diagram, container, options = {}) {
    const doc = resolveDoc(container, options.doc);
    if (!container || !doc || !diagram) return;

    container.replaceChildren();

    const wrapper = doc.createElement('div');
    wrapper.className = 'ld-schematic-wrapper flex flex-col gap-4 w-full p-4 bg-slate-950/90 rounded-xl border border-slate-800 text-slate-100 font-sans select-none overflow-x-auto';
    wrapper.setAttribute('data-diagram-id', diagram.id || 'ld_root');

    // Header banner with title and metadata
    const header = doc.createElement('div');
    header.className = 'ld-schematic-header flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800';

    const titleGroup = doc.createElement('div');
    const titleEl = doc.createElement('h3');
    titleEl.className = 'text-sm font-bold tracking-wide uppercase text-slate-200 flex items-center gap-2';
    titleEl.innerHTML = `<span class="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981]"></span> ${escapeHtml(diagram.title || 'Ladder Diagram')}`;

    if (diagram.description) {
      const descEl = doc.createElement('p');
      descEl.className = 'text-xs text-slate-400 font-mono mt-0.5';
      descEl.textContent = diagram.description;
      titleGroup.append(titleEl, descEl);
    } else {
      titleGroup.append(titleEl);
    }

    const railLegend = doc.createElement('div');
    railLegend.className = 'flex items-center gap-4 text-xs font-mono';
    railLegend.innerHTML = `
      <span class="flex items-center gap-1.5 text-amber-300 font-bold"><span class="w-2.5 h-2.5 bg-amber-400 rounded-sm"></span> L1 (+24VDC)</span>
      <span class="flex items-center gap-1.5 text-slate-400"><span class="w-2.5 h-2.5 bg-slate-600 rounded-sm"></span> L2 (0VDC)</span>
    `;

    header.append(titleGroup, railLegend);
    wrapper.append(header);

    // Main Ladder Canvas (Dual Power Rails + Rungs)
    const ladderFrame = doc.createElement('div');
    ladderFrame.className = 'ld-ladder-frame relative flex flex-col gap-3 min-w-[38rem] px-8 py-4 bg-slate-900/50 rounded-lg border border-slate-800/80';

    // Left Power Rail
    const leftRail = doc.createElement('div');
    leftRail.className = 'ld-rail-vertical ld-rail-left absolute left-4 top-2 bottom-2 w-1.5 bg-amber-400 rounded shadow-[0_0_10px_rgba(251,191,36,0.6)]';
    leftRail.setAttribute('title', 'Left Power Rail L1 (+24V)');

    // Right Power Rail
    const rightRail = doc.createElement('div');
    rightRail.className = 'ld-rail-vertical ld-rail-right absolute right-4 top-2 bottom-2 w-1.5 bg-slate-600 rounded';
    rightRail.setAttribute('title', 'Right Power Rail L2 (0V Return)');

    ladderFrame.append(leftRail, rightRail);

    // Render each rung
    if (!diagram.rungs || diagram.rungs.length === 0) {
      const emptyNote = doc.createElement('p');
      emptyNote.className = 'text-center py-8 text-sm text-slate-500 font-mono';
      emptyNote.textContent = 'No rungs defined. Add rungs to build ladder logic.';
      ladderFrame.append(emptyNote);
    } else {
      diagram.rungs.forEach((rung, rIdx) => {
        const rungNode = renderRung(rung, rIdx, diagram, options, doc);
        ladderFrame.append(rungNode);
      });
    }

    wrapper.append(ladderFrame);
    container.append(wrapper);

    // Apply initial telemetry if provided
    if (options.telemetry) {
      updateTelemetry(container, options.telemetry, options.state);
    }
  }

  /**
   * Renders an individual Rung.
   */
  function renderRung(rung, index, diagram, options, doc) {
    const rungContainer = doc.createElement('article');
    rungContainer.className = 'ld-rung flex flex-col gap-1 w-full p-2.5 rounded bg-slate-950/70 border border-slate-800 transition-colors';
    rungContainer.id = `ld_rung_${rung.id}`;
    rungContainer.setAttribute('data-rung-id', rung.id);
    rungContainer.setAttribute('data-rung-index', String(index));

    // Rung Header: Index badge and comment
    const rungHeader = doc.createElement('div');
    rungHeader.className = 'ld-rung-header flex items-center justify-between text-xs font-mono text-slate-400 mb-1';

    const indexBadge = doc.createElement('span');
    indexBadge.className = 'ld-rung-badge font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700';
    indexBadge.textContent = `Rung ${index}`;

    const commentSpan = doc.createElement('span');
    commentSpan.className = 'ld-rung-comment text-slate-400 italic truncate max-w-[28rem]';
    commentSpan.textContent = rung.comment || '';

    rungHeader.append(indexBadge, commentSpan);

    if (typeof options.onDeleteRung === 'function') {
      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ld-rung-delete text-[10px] text-slate-500 hover:text-rose-400 hover:bg-slate-800 px-1.5 py-0.5 rounded transition font-mono ml-auto';
      delBtn.textContent = '✕ Delete Rung';
      delBtn.title = 'Delete this rung';
      delBtn.addEventListener('click', (e) => {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        options.onDeleteRung(rung, index);
      });
      rungHeader.append(delBtn);
    }

    rungContainer.append(rungHeader);

    // Conductor Line & Elements Row
    const lineRow = doc.createElement('div');
    lineRow.className = 'ld-rung-elements flex items-center justify-between gap-1 w-full px-2 py-1 relative';

    // Background Conductor Rail
    const railWire = doc.createElement('div');
    railWire.className = 'ld-conductor-wire absolute left-0 right-0 top-1/2 -translate-y-1/2 h-0.5 bg-slate-700 -z-0';
    lineRow.append(railWire);

    // Render sequence of elements (Contacts, Branches, Blocks, Coils)
    const elementsContainer = doc.createElement('div');
    elementsContainer.className = 'ld-elements-row flex items-center justify-between gap-3 w-full z-10';

    // Left logic elements (contacts, branches, blocks) vs right-rail coils
    const leftElements = doc.createElement('div');
    leftElements.className = 'ld-elements-left flex items-center flex-wrap gap-2.5';

    const rightCoils = doc.createElement('div');
    rightCoils.className = 'ld-elements-right flex items-center gap-2.5 ml-auto shrink-0';

    (rung.elements || []).forEach(elem => {
      const elemNode = renderElement(elem, diagram, options, doc);
      if (elem.type === 'coil') {
        rightCoils.append(elemNode);
      } else {
        leftElements.append(elemNode);
      }
    });

    elementsContainer.append(leftElements, rightCoils);
    lineRow.append(elementsContainer);
    rungContainer.append(lineRow);

    return rungContainer;
  }

  /**
   * Dispatches element rendering based on type.
   */
  function renderElement(elem, diagram, options, doc) {
    if (!elem) return doc.createElement('span');
    switch (elem.type) {
      case 'contact':
        return renderContact(elem, diagram, options, doc);
      case 'coil':
        return renderCoil(elem, diagram, options, doc);
      case 'branch':
        return renderBranch(elem, diagram, options, doc);
      case 'block':
        return renderFunctionBlock(elem, diagram, options, doc);
      default:
        return doc.createElement('span');
    }
  }

  /**
   * Renders IEC 61131-3 Contact Glyphs:
   *  NO:      --[   ]--
   *  NC:      --[ / ]--
   *  RISING:  --[ P ]--
   *  FALLING: --[ N ]--
   */
  function renderContact(contact, diagram, options, doc) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'ld-element ld-contact flex flex-col items-center gap-0.5 px-2 py-1 rounded bg-slate-900 border border-slate-700/80 hover:border-slate-500 transition-all text-xs cursor-pointer group shadow-sm';
    btn.id = `ld_elem_${contact.id}`;
    btn.setAttribute('data-element-id', contact.id);
    btn.setAttribute('data-tag', contact.tag);
    btn.setAttribute('data-contact-type', contact.contactType);
    btn.setAttribute('title', `${contact.label || contact.tag} (${contact.contactType}) — Click to toggle simulation · Shift-click or Right-click to change type (NO/NC/P/N)`);

    // Top: Tag name & Address badge
    const tagLabel = doc.createElement('span');
    tagLabel.className = 'ld-element-tag font-bold font-mono text-[11px] text-sky-300 group-hover:text-sky-200';
    tagLabel.textContent = contact.label || contact.tag;

    const resolvedAddr = diagram ? diagram.resolveAddress(contact.tag) : contact.tag;
    const addrBadge = doc.createElement('span');
    addrBadge.className = 'ld-element-addr text-[9px] font-mono text-slate-400';
    addrBadge.textContent = resolvedAddr;

    // Center: Visual Contact Symbol
    const symbol = doc.createElement('div');
    symbol.className = 'ld-symbol ld-contact-symbol flex items-center justify-center font-mono font-black text-sm tracking-widest text-slate-300 py-0.5 px-1';

    let glyph = '[   ]';
    if (contact.contactType === 'NC') glyph = '[ / ]';
    else if (contact.contactType === 'RISING') glyph = '[ P ]';
    else if (contact.contactType === 'FALLING') glyph = '[ N ]';
    symbol.textContent = glyph;

    btn.append(tagLabel, addrBadge, symbol);

    // Interactive toggle handler
    btn.addEventListener('click', (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (e && e.shiftKey && typeof options.onCycleContactType === 'function') {
        options.onCycleContactType(contact);
        return;
      }
      if (typeof options.onToggleTag === 'function') {
        options.onToggleTag(contact.tag, contact);
      }
    });

    btn.addEventListener('contextmenu', (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof options.onCycleContactType === 'function') {
        options.onCycleContactType(contact);
      }
    });

    return btn;
  }

  /**
   * Renders IEC 61131-3 Coil Glyphs:
   *  NORMAL:  --(   )--
   *  NEGATED: --( / )--
   *  SET:     --( S )--
   *  RESET:   --( R )--
   */
  function renderCoil(coil, diagram, options, doc) {
    const node = doc.createElement('div');
    node.className = 'ld-element ld-coil flex flex-col items-center gap-0.5 px-2 py-1 rounded bg-slate-900 border border-slate-700/80 hover:border-slate-500 transition-all text-xs shadow-sm cursor-pointer';
    node.id = `ld_elem_${coil.id}`;
    node.setAttribute('data-element-id', coil.id);
    node.setAttribute('data-tag', coil.tag);
    node.setAttribute('data-coil-type', coil.coilType);
    node.setAttribute('title', `${coil.label || coil.tag} (${coil.coilType} Coil) — Shift-click or Right-click to change type (NORMAL/NEGATED/SET/RESET)`);

    node.addEventListener('click', (e) => {
      if (e && e.shiftKey && typeof options.onCycleCoilType === 'function') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        options.onCycleCoilType(coil);
      }
    });

    node.addEventListener('contextmenu', (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof options.onCycleCoilType === 'function') {
        options.onCycleCoilType(coil);
      }
    });

    const tagLabel = doc.createElement('span');
    tagLabel.className = 'ld-element-tag font-bold font-mono text-[11px] text-amber-300';
    tagLabel.textContent = coil.label || coil.tag;

    const resolvedAddr = diagram ? diagram.resolveAddress(coil.tag) : coil.tag;
    const addrBadge = doc.createElement('span');
    addrBadge.className = 'ld-element-addr text-[9px] font-mono text-slate-400';
    addrBadge.textContent = resolvedAddr;

    const symbol = doc.createElement('div');
    symbol.className = 'ld-symbol ld-coil-symbol flex items-center justify-center font-mono font-black text-sm tracking-widest text-slate-300 py-0.5 px-1';

    let glyph = '(   )';
    if (coil.coilType === 'NEGATED') glyph = '( / )';
    else if (coil.coilType === 'SET') glyph = '( S )';
    else if (coil.coilType === 'RESET') glyph = '( R )';
    symbol.textContent = glyph;

    node.append(tagLabel, addrBadge, symbol);
    return node;
  }

  /**
   * Renders Parallel OR Branch (e.g. 3-wire seal-in start / aux latch).
   */
  function renderBranch(branch, diagram, options, doc) {
    const branchContainer = doc.createElement('div');
    branchContainer.className = 'ld-element ld-branch flex items-center relative my-1 px-2 border-l-2 border-r-2 border-slate-600 rounded-sm';
    branchContainer.id = `ld_elem_${branch.id}`;
    branchContainer.setAttribute('data-element-id', branch.id);

    const pathsCol = doc.createElement('div');
    pathsCol.className = 'ld-branch-paths flex flex-col gap-2 w-full';

    (branch.branches || []).forEach((pathElements, pIdx) => {
      const pathRow = doc.createElement('div');
      pathRow.className = 'ld-branch-path flex items-center gap-2 relative py-1';
      pathRow.setAttribute('data-path-index', String(pIdx));

      // Path horizontal conductor wire
      const pathWire = doc.createElement('div');
      pathWire.className = 'ld-conductor-wire absolute left-0 right-0 top-1/2 -translate-y-1/2 h-0.5 bg-slate-700 -z-0';
      pathRow.append(pathWire);

      const itemsWrap = doc.createElement('div');
      itemsWrap.className = 'flex items-center gap-2 z-10';

      pathElements.forEach(pElem => {
        itemsWrap.append(renderElement(pElem, diagram, options, doc));
      });

      pathRow.append(itemsWrap);
      pathsCol.append(pathRow);
    });

    branchContainer.append(pathsCol);
    return branchContainer;
  }

  /**
   * Renders IEC Function Block (TON, TOF, CTU, CMP).
   */
  function renderFunctionBlock(block, diagram, options, doc) {
    const node = doc.createElement('div');
    node.className = 'ld-element ld-function-block flex flex-col p-2 rounded bg-slate-900/90 border border-slate-700 text-xs shadow-md min-w-[7.5rem]';
    node.id = `ld_elem_${block.id}`;
    node.setAttribute('data-element-id', block.id);
    node.setAttribute('data-block-type', block.blockType);

    // Header: Type and instance name
    const blockHeader = doc.createElement('div');
    blockHeader.className = 'flex items-center justify-between pb-1 border-b border-slate-800 text-[10px] font-mono font-bold text-cyan-300';
    blockHeader.textContent = `${block.blockType} : ${block.tag}`;
    node.append(blockHeader);

    // Body: Parameters / Pins
    const body = doc.createElement('div');
    body.className = 'ld-block-body flex flex-col gap-1 py-1 text-[10px] font-mono text-slate-300';

    if (block.blockType === 'TON' || block.blockType === 'TOF') {
      const pt = block.parameters.PT || 1000;
      body.innerHTML = `
        <div class="flex justify-between"><span>IN:</span> <span class="ld-pin-in text-slate-400">0</span></div>
        <div class="flex justify-between"><span>PT:</span> <span class="text-amber-300">${pt}ms</span></div>
        <div class="flex justify-between"><span>ET:</span> <span class="ld-pin-et text-slate-400">0ms</span></div>
        <div class="flex justify-between"><span>Q:</span> <span class="ld-pin-q text-slate-400">FALSE</span></div>
      `;
    } else if (block.blockType === 'CTU') {
      const pv = block.parameters.PV || 10;
      body.innerHTML = `
        <div class="flex justify-between"><span>CU:</span> <span class="ld-pin-cu text-slate-400">0</span></div>
        <div class="flex justify-between"><span>PV:</span> <span class="text-amber-300">${pv}</span></div>
        <div class="flex justify-between"><span>CV:</span> <span class="ld-pin-cv text-slate-400">0</span></div>
        <div class="flex justify-between"><span>Q:</span> <span class="ld-pin-q text-slate-400">FALSE</span></div>
      `;
    } else if (block.blockType === 'CMP') {
      const op = block.parameters.op || '<';
      const in1 = block.parameters.in1 !== undefined ? block.parameters.in1 : '%I1';
      const in2 = block.parameters.in2 !== undefined ? block.parameters.in2 : 100;
      body.innerHTML = `
        <div class="flex justify-between"><span>IN1:</span> <span class="ld-pin-in1 text-slate-300">${in1}</span></div>
        <div class="flex justify-between"><span>OP:</span> <span class="text-amber-400 font-bold">${op}</span></div>
        <div class="flex justify-between"><span>IN2:</span> <span class="ld-pin-in2 text-slate-300">${in2}</span></div>
        <div class="flex justify-between"><span>Q:</span> <span class="ld-pin-q text-slate-400">FALSE</span></div>
      `;
    }

    node.append(body);
    return node;
  }

  /**
   * Fast real-time DOM telemetry update (50 Hz power-flow animation).
   * Applies glowing emerald green (#10b981) styling to active elements without DOM recreation.
   */
  function updateTelemetry(container, telemetry, state = {}) {
    if (!container || !telemetry) return;

    // Update elements
    if (telemetry.elements) {
      for (const [elemId, elemData] of Object.entries(telemetry.elements)) {
        const node = container.querySelector(`[data-element-id="${elemId}"]`);
        if (!node) continue;

        const conducting = Boolean(elemData.outPower || elemData.conducts);
        const energized = Boolean(elemData.energized || elemData.outPower);

        node.classList.toggle('ld-conducting', conducting);
        node.classList.toggle('ld-energized', energized);

        // Update block pin text if present
        if (elemData.ET !== undefined) {
          const etPin = node.querySelector('.ld-pin-et');
          if (etPin) etPin.textContent = `${Math.round(elemData.ET)}ms`;
        }
        if (elemData.CV !== undefined) {
          const cvPin = node.querySelector('.ld-pin-cv');
          if (cvPin) cvPin.textContent = String(elemData.CV);
        }
        if (elemData.Q !== undefined) {
          const qPin = node.querySelector('.ld-pin-q');
          if (qPin) {
            qPin.textContent = elemData.Q ? 'TRUE' : 'FALSE';
            qPin.classList.toggle('text-emerald-400', Boolean(elemData.Q));
            qPin.classList.toggle('text-slate-400', !elemData.Q);
          }
        }
      }
    }

    // Update rungs
    if (telemetry.rungs) {
      for (const [rungId, rungData] of Object.entries(telemetry.rungs)) {
        const rungNode = container.querySelector(`[data-rung-id="${rungId}"]`);
        if (!rungNode) continue;

        const active = Boolean(rungData.active);
        rungNode.classList.toggle('ld-rung-active', active);

        // Update conductor wire color in this rung
        const wires = rungNode.querySelectorAll('.ld-conductor-wire');
        wires.forEach(w => {
          w.classList.toggle('ld-wire-conducting', active);
        });
      }
    }
  }

  /**
   * Renders the process image I/O state table (%I, %Q, %M, %T, %C).
   */
  function renderIoTable(diagram, state, container, options = {}) {
    const doc = resolveDoc(container, options.doc);
    if (!container || !doc) return;

    container.replaceChildren();

    const tableWrap = doc.createElement('div');
    tableWrap.className = 'ld-io-table-wrap w-full overflow-x-auto text-xs font-mono';

    const table = doc.createElement('table');
    table.className = 'w-full text-left border-collapse';

    const thead = doc.createElement('thead');
    const headerRow = doc.createElement('tr');
    headerRow.className = 'border-b border-slate-800 text-slate-400 uppercase text-[10px]';
    ['Symbol', 'Address', 'Type', 'Value', 'Description'].forEach(title => {
      const th = doc.createElement('th');
      th.className = 'p-1.5';
      th.textContent = title;
      headerRow.append(th);
    });
    thead.append(headerRow);
    table.append(thead);

    const tbody = doc.createElement('tbody');
    table.append(tbody);

    if (diagram && diagram.tags) {
      for (const [sym, def] of Object.entries(diagram.tags)) {
        const val = KnexLdModel ? KnexLdModel.readTagValue(state, sym, diagram) : (state[sym] || 0);
        const tr = doc.createElement('tr');
        tr.className = 'border-b border-slate-900 hover:bg-slate-900/40';

        const isTrue = Boolean(val);
        const valBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${isTrue ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60' : 'bg-slate-800 text-slate-400'}">${val}</span>`;

        tr.innerHTML = `
          <td class="p-1.5 font-bold text-sky-300">${escapeHtml(sym)}</td>
          <td class="p-1.5 text-amber-300">${escapeHtml(def.address || '')}</td>
          <td class="p-1.5 text-slate-400">${escapeHtml(def.type || 'BOOL')}</td>
          <td class="p-1.5">${valBadge}</td>
          <td class="p-1.5 text-slate-500">${escapeHtml(def.description || '')}</td>
        `;
        tbody.append(tr);
      }
    }

    tableWrap.append(table);
    container.append(tableWrap);
  }

  function escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  return {
    render,
    renderRung,
    renderElement,
    renderContact,
    renderCoil,
    renderBranch,
    renderFunctionBlock,
    updateTelemetry,
    renderIoTable
  };
});
