/**
 * K'NEX Flow - KinexBasic Live Browser AST Runtime & Evaluator
 * Autocomplete completions, runtime expression evaluation, condition evaluation,
 * and live browser execution hooks.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['./text-lexer'], factory);
  } else if (typeof module === 'object' && module.exports) {
    let lexer;
    try {
      lexer = require('./text-lexer');
    } catch {
      lexer = null;
    }
    module.exports = factory(lexer);
  } else {
    root.KnexTextRuntime = factory(root.KnexTextLexer);
  }
})(typeof self !== 'undefined' ? self : this, function (KnexTextLexer) {

  function getLexer() {
    if (KnexTextLexer) return KnexTextLexer;
    if (typeof globalThis !== 'undefined' && globalThis.KnexTextLexer) return globalThis.KnexTextLexer;
    if (typeof window !== 'undefined' && window.KnexTextLexer) return window.KnexTextLexer;
    return null;
  }

  const completions = [
    // Curated representative snippets across all KinexBasic categories (shown first in Quick Reference)
    'motor A forward 30',
    'motors A forward 80 and D reverse 80',
    'motors A forward 80 and D reverse 80 for 1.5 rotations',
    'stop all',
    'drivetrain left=A right=D wheel_dia=6.5 track=14.0',
    'drive forward 20 cm',
    'turn right 90 deg',
    'navigate to x 50 y 30 at 40',
    'wait 1',
    'Wait Until button(1) == 1 Max 20',
    'display line 1 "Speed: {speed}"',
    'display clear',
    'images robot_eyes',
    'display image happy',
    'play note C4 for 0.5',
    'play synth laser',
    'play melody "star_wars"',
    'play cue ready',
    'say "ready"',
    'tone 440 for 0.5',
    'beacon green',
    'output 1 red',
    'sensor-led 1 on',
    'sensor-gain 1 S1',
    'tare light(1) into baseline',
    'tare lightdiff(1) into baseline',
    'follow_line_diff port 1 margin 15 speed 40 iterations 20',
    'set speed = 30',
    'array values[4]',
    'const LIMIT = 80',
    'if distance(1) < 100:',
    'Switch state',
    'for 3 times:',
    'while distance(1) > 100 max 10:',
    'loop:',
    'procedure routine:',
    'call routine',
    'thread beacon:',
    'wait for thread beacon',
    'when started:',
    'when button(1) pressed:',
    'every 1.0 seconds:',
    // Additional variables, arrays & math
    'set values[0] = 10',
    'set count = 3',
    'set dist = distance(1)',
    'set btn = button(1)',
    'set speed = abs(-30)',
    'set min_dist = min(distance(1), distance(2))',
    'set max_speed = max(speed, 50)',
    'set target = clamp(raw_val, 0, 100)',
    'set remainder = count % 4',
    'set y = sin(30)',
    'set x = cos(60)',
    'set root = sqrt(dist)',
    'set lg = log2(dist)',
    'set p = pow(speed, 2)',
    // Additional motor, wait & navigation variants
    'motor A forward speed * 2',
    'motor A reverse 30',
    'wait speed / 10',
    'Wait Until distance(1) < 100 Timeout 3.0',
    'EndWaitUntil',
    'stop',
    'stop motor A',
    'drive reverse 150 mm at 50',
    'turn left 45 deg at 35',
    // Additional control flow & procedures
    'Case 1, 3, 5',
    'Case 1 To 5',
    'Default',
    'EndSwitch',
    'repeat 3:',
    'For index = 1 To 5 Step 2',
    'For 3 Times',
    'EndFor',
    'for count times:',
    'While distance(1) > 100 Max 10',
    'EndWhile',
    'EndRepeat',
    'Repeat Until button(1) == 1 Max 10',
    'if speed > 50:',
    'If speed > 50 Then',
    'if button(1) == 1:',
    'if button(1) == 0:',
    'ElseIf distance(1) < 100 Then',
    'Else',
    'EndIf',
    'if color(1) == red:',
    'if light(1) > 50:',
    'if light2(1) < 20:',
    'if lightdiff(1) > 30:',
    'if speed > 20 and distance(1) < 100:',
    'if not (speed > 50 or distance(1) < 100):',
    'else:',
    'Procedure routine',
    'EndProcedure',
    'call routine times 2',
    'return',
    'procedure startup:',
    'call startup',
    'call startup times 2',
    'break',
    'continue',
    // Additional audio, display, threads & events
    'play synth square from 440 to 880 for 0.3',
    'speak "warning"',
    'sound 0 wait',
    'stop sound',
    'display image 0',
    'display image neutral',
    'display image blink',
    'display image alert',
    'display image clear',
    'images dashboard',
    'images radar',
    'images lion',
    'images cat',
    'images oiia',
    'images timer',
    'images reaction',
    'join beacon',
    'stop thread',
    'stop all threads',
    'when distance(2) < 150:',
    'when sound > 60:',
    'when timer > 5.0:'
  ];

  for (const motor of ['A', 'B', 'C', 'D']) {
    for (const direction of ['forward', 'reverse']) {
      completions.push(`motor ${motor} ${direction} 30`);
      completions.push(`motor ${motor} ${direction} rotations 1 at 30`);
    }
  }
  for (const output of [1, 2]) {
    for (const color of ['off', 'red', 'green', 'yellow', 'notset']) {
      completions.push(`output ${output} ${color}`);
      completions.push(`set LED output ${output} to ${color}`);
    }
  }
  for (const b of ['green', 'yellow', 'red', 'off']) {
    completions.push(`beacon ${b}`);
  }
  for (const s of ['ok', 'caution', 'alert', 'off']) {
    completions.push(`beacon status ${s}`);
  }
  for (let port = 1; port <= 6; port++) {
    for (const state of ['on', 'off']) completions.push(`sensor-led ${port} ${state}`);
    for (const gain of ['S0', 'S1', 'S2']) completions.push(`sensor-gain ${port} ${gain}`);
  }

  const AVAILABLE_MELODIES = [
    'lion_fanfare',
    'lion_roar',
    'fanfare',
    'star_wars',
    'imperial_march',
    'tetris',
    'mario',
    'pacman',
    'beethoven',
    'siren',
    'charge',
    'oiia_oiia',
    'zelda_secret',
    'megalovania',
    'pink_panther',
    'happy_birthday',
    'axel_f'
  ];

  const AVAILABLE_SYNTHS = [
    'lion_roar',
    'jump',
    'laser',
    'coin',
    'alarm',
    'siren',
    'robot_chirp',
    'powerup',
    'explosion',
    'hit',
    'beep',
    'chirp',
    'alert',
    'click'
  ];

  for (const m of AVAILABLE_MELODIES) {
    completions.push(`play melody "${m}"`);
    completions.push(`melody "${m}"`);
  }
  for (const s of AVAILABLE_SYNTHS) {
    completions.push(`play synth ${s}`);
    completions.push(`synth ${s}`);
  }
  for (const note of ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']) {
    completions.push(`play note ${note} for 0.5`);
  }
  for (const cue of ['ready', 'obstacle', 'warning', 'error', 'success', 'scan', 'click', 'low_battery']) {
    completions.push(`play cue ${cue}`);
  }
  for (const prompt of ['ready', 'go', 'obstacle', 'warning', 'stop', 'error', 'complete']) {
    completions.push(`say "${prompt}"`);
  }

  function extractProgramSymbols(source) {
    const variables = new Set();
    const constants = new Set();
    const arrays = new Map();
    const procedures = new Map();
    const threads = new Set();

    const lines = String(source || '').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;

      let m = line.match(/^(?:set|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/i);
      if (m) variables.add(m[1]);

      m = line.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/i);
      if (m) variables.add(m[1]);

      m = line.match(/^tare\s+.*?\s+into\s+([A-Za-z_][A-Za-z0-9_]*)$/i);
      if (m) variables.add(m[1]);

      m = line.match(/^const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/i);
      if (m) constants.add(m[1]);

      m = line.match(/^array\s+([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*(\d+)\s*\]/i);
      if (m) arrays.set(m[1], Number(m[2]));

      m = line.match(/^(?:procedure|def)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?/i);
      if (m) {
        const params = m[2]
          ? m[2].split(',').map(p => p.trim()).filter(Boolean)
          : [];
        procedures.set(m[1], params);
      }

      m = line.match(/^thread\s+([A-Za-z_][A-Za-z0-9_]*)\s*:?/i);
      if (m) threads.add(m[1]);
    }

    return {
      variables: [...variables],
      constants: [...constants],
      arrays: Array.from(arrays.entries()).map(([name, size]) => ({ name, size })),
      procedures: Array.from(procedures.entries()).map(([name, params]) => ({ name, params })),
      threads: [...threads]
    };
  }

  function classifyCompletion(cmd) {
    const text = String(cmd || '').trim();
    const lower = text.toLowerCase();

    if (/^(?:motor|motors|stop(?:\s+motor)?|drive|turn|drivetrain|navigate)\b/.test(lower)) {
      let hint = 'Control robot motors or drivetrain';
      if (lower.startsWith('drivetrain')) hint = 'Configure wheel diameter and track width for drive/turn';
      else if (lower.startsWith('drive ')) hint = 'Drive robot straight by distance (cm or mm)';
      else if (lower.startsWith('turn ')) hint = 'Turn robot in place by degrees';
      else if (lower.startsWith('navigate')) hint = 'Drive to planar (x, y) coordinates';
      else if (lower.startsWith('stop')) hint = 'Stop motors immediately';
      else if (lower.includes('rotations')) hint = 'Spin motor for exact wheel rotations';
      return { category: 'MOTOR', hint, tags: ['motor', 'wheel', 'move', 'drive', 'spin', 'robot'] };
    }
    if (/^(?:sensor-|tare\b|follow_line_diff\b)/.test(lower) || /\b(?:distance|button|light|light2|lightdiff|color)\(/.test(lower)) {
      let hint = 'Read or configure robot sensors';
      if (lower.includes('button(')) hint = 'Push-button sensor (1 = pressed, 0 = released)';
      else if (lower.includes('distance(')) hint = 'Ultrasonic distance reading in millimeters';
      else if (lower.includes('light')) hint = 'Optical reflectance / line sensor reading';
      else if (lower.includes('color(')) hint = 'Color sensor comparison (red, blue, green, yellow)';
      else if (lower.startsWith('follow_line_diff')) hint = 'Autonomous differential line follower';
      return { category: 'SENSOR', hint, tags: ['sensor', 'button', 'push', 'press', 'distance', 'obstacle', 'sonar', 'ultrasonic', 'light', 'line', 'color'] };
    }
    if (/^(?:play|melody|synth|tone|say|speak|sound|stop\s+sound)\b/.test(lower)) {
      let hint = 'Play sound, melody, or voice cue on brick speaker';
      if (lower.includes('melody')) hint = 'Play built-in RTTTL melody on ISD2130 speaker';
      else if (lower.includes('synth')) hint = 'Play 8-bit retro synth sound effect';
      else if (lower.includes('note')) hint = 'Play musical note (e.g. C4, E5) for duration';
      else if (lower.includes('cue')) hint = 'Play telemetry audio cue (ready, obstacle, error...)';
      else if (lower.startsWith('say') || lower.startsWith('speak')) hint = 'Speak 3-formant robotic voice prompt';
      return { category: 'AUDIO', hint, tags: ['audio', 'sound', 'music', 'song', 'melody', 'beep', 'voice', 'speak', 'speaker', 'sfx'] };
    }
    if (/^(?:display|images)\b/.test(lower)) {
      let hint = 'Update the 128×64 graphic LCD screen';
      if (lower.includes('line')) hint = 'Show text (and {var} values) on LCD line 1..4';
      else if (lower.includes('image') || lower.startsWith('images')) hint = 'Show sprite or animation bank on the 128×64 LCD';
      else if (lower.includes('clear')) hint = 'Clear the 128×64 LCD display';
      return { category: 'LCD', hint, tags: ['lcd', 'screen', 'display', 'text', 'print', 'image', 'sprite', 'animation'] };
    }
    if (/^(?:beacon|output|set\s+led)\b/.test(lower)) {
      return { category: 'LED', hint: 'Control TriLED status beacon or output channel', tags: ['led', 'light', 'beacon', 'output', 'color', 'lamp'] };
    }
    if (/^(?:procedure|def|call|return|endprocedure)\b/.test(lower)) {
      return { category: 'PROC', hint: 'Define or call a reusable procedure', tags: ['procedure', 'function', 'subroutine', 'call', 'def'] };
    }
    if (/^(?:thread|join|wait\s+for\s+thread|stop\s+(?:all\s+)?threads|endthread)\b/.test(lower)) {
      return { category: 'THREAD', hint: 'Run or synchronize parallel background threads', tags: ['thread', 'parallel', 'task', 'background', 'join'] };
    }
    if (/\b(?:abs|min|max|clamp|sqrt|pow|log2|sin|cos)\(/.test(lower) || lower.includes(' % ')) {
      return { category: 'MATH', hint: 'Smart-lowered math expression', tags: ['math', 'calc', 'trig', 'formula'] };
    }
    if (/^(?:set|let|array|const)\b/.test(lower)) {
      return { category: 'VAR', hint: 'Store a variable, constant, or bounded array', tags: ['variable', 'var', 'array', 'const', 'store', 'memory'] };
    }
    if (/^(?:if|elseif|else|endif|switch|case|default|endswitch|for|endfor|while|endwhile|repeat|endrepeat|loop|wait|endwaituntil|when|every|break|continue)\b/.test(lower)) {
      let hint = 'Control program flow, loops, or timing';
      if (lower.startsWith('wait ')) hint = 'Pause execution for seconds or until condition';
      else if (lower.startsWith('if ') || lower.startsWith('elseif')) hint = 'Branch based on sensor or variable condition';
      else if (lower.startsWith('while') || lower.startsWith('for') || lower.startsWith('loop') || lower.startsWith('repeat')) hint = 'Repeat actions in a loop';
      else if (lower.startsWith('when') || lower.startsWith('every')) hint = 'Event-driven or periodic trigger block';
      return { category: 'FLOW', hint, tags: ['flow', 'loop', 'if', 'condition', 'wait', 'timer', 'when', 'every'] };
    }
    return { category: 'CMD', hint: 'KinexBasic command', tags: [] };
  }

  function scoreCandidate(label, query, tags = []) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { score: 100, matchType: 'browse' };
    const lower = label.toLowerCase();
    const unquotedQuery = q.replace(/"/g, '');
    const unquotedLower = lower.replace(/"/g, '');

    if (lower.startsWith(q) || unquotedLower.startsWith(unquotedQuery)) {
      return { score: 1000 - Math.min(200, lower.length), matchType: 'prefix' };
    }

    const words = unquotedLower.split(/[^a-z0-9_]+/).filter(Boolean);
    if (words.some(w => w.startsWith(unquotedQuery))) {
      return { score: 700 - Math.min(200, lower.length), matchType: 'word' };
    }

    const queryTokens = unquotedQuery.split(/\s+/).filter(Boolean);
    if (queryTokens.length > 1 && queryTokens.every(tok => unquotedLower.includes(tok))) {
      return { score: 500 - Math.min(150, lower.length), matchType: 'tokens' };
    }

    if (unquotedQuery.length >= 2 && unquotedLower.includes(unquotedQuery)) {
      return { score: 350 - Math.min(150, lower.length), matchType: 'substring' };
    }

    if (unquotedQuery.length >= 3 && tags.some(tag => tag.startsWith(unquotedQuery) || tag.includes(unquotedQuery))) {
      return { score: 200 - Math.min(100, lower.length), matchType: 'tag' };
    }

    return null;
  }

  function makeRichItem(label, meta = {}) {
    const info = classifyCompletion(label);
    return {
      label,
      insertText: meta.insertText !== undefined ? meta.insertText : label,
      category: meta.category || info.category,
      hint: meta.hint || info.hint,
      replaceMode: meta.replaceMode || 'line',
      replaceStart: meta.replaceStart || 0,
      matchType: meta.matchType || 'browse',
      score: meta.score || 0
    };
  }

  function getRichCompletions(line, options = {}) {
    const rawLine = String(line || '');
    const indentLen = rawLine.match(/^\s*/)[0].length;
    const trimmedLeft = rawLine.slice(indentLen);
    const symbols = extractProgramSymbols(options && options.source ? options.source : '');

    // Empty line: curated Quick Reference ordering + user symbols
    if (!trimmedLeft.trim()) {
      const seen = new Set();
      const out = [];
      for (const item of completions) {
        if (seen.has(item)) continue;
        seen.add(item);
        out.push(makeRichItem(item, { replaceMode: 'line', replaceStart: indentLen, matchType: 'browse', score: 100 }));
      }
      return out;
    }

    // 1. Mid-line context detection (before trailing colon/then closes the header)
    const condMatch = !/(?::|\bthen)\s*$/i.test(trimmedLeft)
      && trimmedLeft.match(/^(?:if|elseif|while|when|wait\s+until|repeat\s+until)\s+(?:.*?\b(?:and|or|not)\s+|)([A-Za-z0-9_]*)$/i);
    if (condMatch) {
      const token = condMatch[1] || '';
      const replaceStart = rawLine.length - token.length;
      const condCandidates = [
        { label: 'button(1) == 1', category: 'SENSOR', hint: 'True when push button on Port 1 is pressed', tags: ['button', 'push', 'press'] },
        { label: 'button(1) == 0', category: 'SENSOR', hint: 'True when push button on Port 1 is released', tags: ['button', 'released'] },
        { label: 'button(2) == 1', category: 'SENSOR', hint: 'True when push button on Port 2 is pressed', tags: ['button', 'push'] },
        { label: 'distance(1) < 100', category: 'SENSOR', hint: 'True when ultrasonic on Port 1 < 100 mm', tags: ['distance', 'obstacle', 'sonar'] },
        { label: 'distance(2) < 150', category: 'SENSOR', hint: 'True when ultrasonic on Port 2 < 150 mm', tags: ['distance', 'obstacle', 'sonar'] },
        { label: 'distance(1) > 200', category: 'SENSOR', hint: 'True when ultrasonic on Port 1 > 200 mm', tags: ['distance', 'clear'] },
        { label: 'light(1) > 50', category: 'SENSOR', hint: 'True when light sensor Port 1 > 50%', tags: ['light', 'line'] },
        { label: 'light2(1) < 20', category: 'SENSOR', hint: 'True when secondary light reading < 20%', tags: ['light', 'line'] },
        { label: 'lightdiff(1) > 30', category: 'SENSOR', hint: 'True when differential light > 30', tags: ['light', 'line'] },
        { label: 'color(1) == red', category: 'SENSOR', hint: 'True when color sensor Port 1 sees red', tags: ['color', 'red'] },
        { label: 'color(1) == blue', category: 'SENSOR', hint: 'True when color sensor Port 1 sees blue', tags: ['color', 'blue'] },
        { label: 'timer > 5.0', category: 'FLOW', hint: 'True after 5.0 seconds elapsed', tags: ['timer', 'time'] },
        { label: 'sound > 60', category: 'SENSOR', hint: 'True when sound level exceeds 60', tags: ['sound', 'mic'] },
        ...symbols.variables.map(v => ({ label: `${v} > 0`, category: 'VAR', hint: `Compare program variable "${v}"`, tags: ['variable', v.toLowerCase()] })),
        ...symbols.constants.map(c => ({ label: c, category: 'VAR', hint: `Program constant "${c}"`, tags: ['const', c.toLowerCase()] }))
      ];
      const ranked = [];
      for (const c of condCandidates) {
        const res = token ? scoreCandidate(c.label, token, c.tags) : { score: 800, matchType: 'context' };
        if (res) {
          ranked.push(makeRichItem(c.label, {
            category: c.category,
            hint: c.hint,
            replaceMode: 'token',
            replaceStart,
            matchType: res.matchType,
            score: res.score + 300
          }));
        }
      }
      const lineQuery = trimmedLeft.trim().toLowerCase();
      for (const c of completions) {
        if (c.toLowerCase().startsWith(lineQuery)) {
          ranked.push(makeRichItem(c, {
            replaceMode: 'line',
            replaceStart: indentLen,
            matchType: 'prefix',
            score: 700 - Math.min(100, c.length)
          }));
        }
      }
      if (ranked.length) {
        ranked.sort((a, b) => b.score - a.score);
        return ranked;
      }
    }

    const exprMatch = trimmedLeft.match(/^(?:set|let)\s+[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\s*=\s*(?:.*[+\-*/%(,\s]|)([A-Za-z0-9_]*)$/i);
    if (exprMatch) {
      const token = exprMatch[1] || '';
      const replaceStart = rawLine.length - token.length;
      const exprCandidates = [
        { label: 'distance(1)', category: 'SENSOR', hint: 'Ultrasonic distance on Port 1 (mm)', tags: ['distance', 'sonar', 'obstacle'] },
        { label: 'button(1)', category: 'SENSOR', hint: 'Push button state on Port 1 (0 or 1)', tags: ['button', 'push'] },
        { label: 'light(1)', category: 'SENSOR', hint: 'Light reflectance on Port 1 (0..100)', tags: ['light', 'line'] },
        { label: 'light2(1)', category: 'SENSOR', hint: 'Secondary light channel on Port 1', tags: ['light'] },
        { label: 'lightdiff(1)', category: 'SENSOR', hint: 'Differential light reading on Port 1', tags: ['light', 'line'] },
        { label: 'color(1)', category: 'SENSOR', hint: 'Detected color on Port 1', tags: ['color'] },
        { label: 'abs(-30)', category: 'MATH', hint: 'Absolute value', tags: ['math', 'abs'] },
        { label: 'min(a, b)', category: 'MATH', hint: 'Smaller of two values', tags: ['math', 'min'] },
        { label: 'max(a, b)', category: 'MATH', hint: 'Larger of two values', tags: ['math', 'max'] },
        { label: 'clamp(val, 0, 100)', category: 'MATH', hint: 'Clamp value to [min, max]', tags: ['math', 'clamp'] },
        { label: 'sqrt(val)', category: 'MATH', hint: 'Square root (Heron approximation)', tags: ['math', 'sqrt'] },
        { label: 'pow(val, 2)', category: 'MATH', hint: 'Integer power', tags: ['math', 'pow'] },
        { label: 'log2(val)', category: 'MATH', hint: 'Base-2 logarithm', tags: ['math', 'log2'] },
        { label: 'sin(30)', category: 'MATH', hint: 'Sine of angle in degrees', tags: ['math', 'sin', 'trig'] },
        { label: 'cos(60)', category: 'MATH', hint: 'Cosine of angle in degrees', tags: ['math', 'cos', 'trig'] },
        ...symbols.variables.map(v => ({ label: v, category: 'VAR', hint: `Program variable "${v}"`, tags: ['var', v.toLowerCase()] })),
        ...symbols.constants.map(c => ({ label: c, category: 'VAR', hint: `Program constant "${c}"`, tags: ['const', c.toLowerCase()] })),
        ...symbols.arrays.map(a => ({ label: `${a.name}[0]`, category: 'VAR', hint: `Element of array ${a.name}[${a.size}]`, tags: ['array', a.name.toLowerCase()] }))
      ];
      const ranked = [];
      for (const c of exprCandidates) {
        const res = token ? scoreCandidate(c.label, token, c.tags) : { score: 800, matchType: 'context' };
        if (res) {
          ranked.push(makeRichItem(c.label, {
            category: c.category,
            hint: c.hint,
            replaceMode: 'token',
            replaceStart,
            matchType: res.matchType,
            score: res.score
          }));
        }
      }
      if (ranked.length) {
        ranked.sort((a, b) => b.score - a.score);
        return ranked;
      }
    }

    const callMatch = trimmedLeft.match(/^call\s+([A-Za-z0-9_]*)$/i);
    if (callMatch) {
      const token = callMatch[1] || '';
      const replaceStart = rawLine.length - token.length;
      const procCandidates = [
        ...symbols.procedures.map(p => ({
          label: p.params.length ? `${p.name}(${p.params.join(', ')})` : p.name,
          category: 'PROC',
          hint: `Call procedure "${p.name}" defined in this program`,
          tags: ['procedure', 'call', p.name.toLowerCase()]
        })),
        { label: 'routine', category: 'PROC', hint: 'Example procedure name', tags: ['procedure'] },
        { label: 'startup', category: 'PROC', hint: 'Example procedure name', tags: ['procedure'] }
      ];
      const seenProc = new Set();
      const ranked = [];
      for (const p of procCandidates) {
        if (seenProc.has(p.label)) continue;
        seenProc.add(p.label);
        const res = token ? scoreCandidate(p.label, token, p.tags) : { score: 850, matchType: 'context' };
        if (res) {
          ranked.push(makeRichItem(p.label, {
            category: p.category,
            hint: p.hint,
            replaceMode: 'token',
            replaceStart,
            matchType: res.matchType,
            score: res.score + (symbols.procedures.some(sp => sp.name === p.label.split('(')[0]) ? 100 : 0)
          }));
        }
      }
      if (ranked.length) {
        ranked.sort((a, b) => b.score - a.score);
        return ranked;
      }
    }

    const threadMatch = trimmedLeft.match(/^(?:wait\s+for\s+thread|join)\s+([A-Za-z0-9_]*)$/i);
    if (threadMatch) {
      const token = threadMatch[1] || '';
      const replaceStart = rawLine.length - token.length;
      const threadCandidates = [
        ...symbols.threads.map(t => ({ label: t, category: 'THREAD', hint: `Wait for thread "${t}" in this program`, tags: ['thread', t.toLowerCase()] })),
        { label: 'beacon', category: 'THREAD', hint: 'Example background thread name', tags: ['thread'] }
      ];
      const seenThread = new Set();
      const ranked = [];
      for (const t of threadCandidates) {
        if (seenThread.has(t.label)) continue;
        seenThread.add(t.label);
        const res = token ? scoreCandidate(t.label, token, t.tags) : { score: 850, matchType: 'context' };
        if (res) {
          ranked.push(makeRichItem(t.label, {
            category: t.category,
            hint: t.hint,
            replaceMode: 'token',
            replaceStart,
            matchType: res.matchType,
            score: res.score + (symbols.threads.includes(t.label) ? 100 : 0)
          }));
        }
      }
      if (ranked.length) {
        ranked.sort((a, b) => b.score - a.score);
        return ranked;
      }
    }

    // 2. Full-line ranked multi-mode matching (Prefix -> Word -> Multi-token -> Substring -> Tags)
    const query = trimmedLeft.trim();
    const dynamicEntries = [
      ...symbols.procedures.map(p => ({
        label: p.params.length ? `call ${p.name}(${p.params.join(', ')})` : `call ${p.name}`,
        category: 'PROC',
        hint: `Call user procedure "${p.name}"`,
        tags: ['procedure', 'call', p.name.toLowerCase()]
      })),
      ...symbols.threads.map(t => ({
        label: `wait for thread ${t}`,
        category: 'THREAD',
        hint: `Wait for user thread "${t}"`,
        tags: ['thread', 'join', t.toLowerCase()]
      })),
      ...symbols.variables.map(v => ({
        label: `set ${v} = ${v} + 1`,
        category: 'VAR',
        hint: `Update program variable "${v}"`,
        tags: ['variable', 'set', v.toLowerCase()]
      }))
    ];

    const seen = new Set();
    const matches = [];
    const consider = (label, extra = {}) => {
      if (seen.has(label)) return;
      seen.add(label);
      const info = classifyCompletion(label);
      const res = scoreCandidate(label, query, extra.tags || info.tags);
      if (res) {
        matches.push(makeRichItem(label, {
          category: extra.category || info.category,
          hint: extra.hint || info.hint,
          replaceMode: 'line',
          replaceStart: indentLen,
          matchType: res.matchType,
          score: res.score + (extra.bonus || 0)
        }));
      }
    };

    for (const d of dynamicEntries) consider(d.label, { category: d.category, hint: d.hint, tags: d.tags, bonus: 50 });
    for (const c of completions) consider(c);

    matches.sort((a, b) => b.score - a.score);
    return matches;
  }

  function getCompletions(line, options = {}) {
    return [...new Set(getRichCompletions(line, options).map(item => item.label))];
  }

  function evaluateRuntimeExpression(expression, variables = {}, sensorValue = null) {
    const lexer = getLexer();
    if (!lexer || typeof lexer.evaluateExpression !== 'function') {
      throw new Error('KnexTextLexer is required to evaluate expressions.');
    }
    const values = variables instanceof Map ? variables : new Map(Object.entries(variables));
    return lexer.evaluateExpression(String(expression), 1, values, String(expression), sensorValue);
  }

  function evaluateRuntimeCondition(expression, variables = {}, sensorValue = () => {
    throw new Error('Sensor readings are unavailable.');
  }) {
    const lexer = getLexer();
    if (!lexer || typeof lexer.parseCondition !== 'function') {
      throw new Error('KnexTextLexer is required to evaluate conditions.');
    }
    const colorNames = lexer.colorNames || new Set(['red', 'orange', 'yellow', 'green', 'blue', 'violet']);
    const values = variables instanceof Map ? variables : new Map(Object.entries(variables));
    const tree = lexer.parseCondition(String(expression), 1, values, String(expression));

    function evaluate(node) {
      if (node.type === 'and') {
        for (const child of node.children) if (!evaluate(child)) return false;
        return true;
      }
      if (node.type === 'or') {
        for (const child of node.children) if (evaluate(child)) return true;
        return false;
      }
      if (node.type === 'not') return !evaluate(node.child);
      const lightReading = node.type === 'light' ? sensorValue(node.port, node.channel) : null;
      if (node.type === 'light' &&
          (typeof lightReading !== 'number' || !Number.isFinite(lightReading) || lightReading < 0 || lightReading > 100)) {
        throw new Error(`Light sensor reading on port ${node.port} is unavailable or invalid.`);
      }
      const colorReading = node.type === 'color' ? sensorValue(node.port, 'color') : null;
      if (node.type === 'color' &&
          (typeof colorReading !== 'string' || !colorNames.has(colorReading.toLowerCase()))) {
        throw new Error(`Colour sensor reading on port ${node.port} is unavailable or invalid.`);
      }
      const left = node.type === 'color'
        ? colorReading.toLowerCase()
        : node.type === 'light'
          ? Number(lightReading)
          : node.type === 'distance' || node.type === 'button'
          ? Number(sensorValue(node.port, node.type))
        : lexer.evaluateExpression(node.left, 1, values, String(expression));
      const right = node.type === 'color'
        ? node.color
        : lexer.evaluateExpression(node.right, 1, values, String(expression));
      if (node.type === 'light' &&
          (right === null || !Number.isFinite(right) || right < 0 || right > 100)) {
        throw new RangeError('Light thresholds must be from 0 to 100 percent.');
      }
      if (left === null || right === null) throw new Error('Runtime condition uses a variable without a current value.');
      return node.operator === '==' ? left === right
        : node.operator === '!=' ? left !== right
          : node.operator === '<' ? left < right
            : node.operator === '<=' ? left <= right
              : node.operator === '>' ? left > right
                : left >= right;
    }
    return evaluate(tree);
  }

  return {
    completions,
    getCompletions,
    getRichCompletions,
    extractProgramSymbols,
    classifyCompletion,
    evaluateRuntimeExpression,
    evaluateRuntimeCondition,
    AVAILABLE_MELODIES,
    AVAILABLE_SYNTHS
  };
});

