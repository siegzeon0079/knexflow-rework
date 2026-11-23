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

  function getCompletions(line) {
    const prefix = String(line || '').trim().toLowerCase();
    if (!prefix) {
      return [...new Set(completions)];
    }
    const unquotedPrefix = prefix.replace(/"/g, '');
    return [...new Set(completions.filter(item => {
      const lower = item.toLowerCase();
      if (lower.startsWith(prefix)) return true;
      if (lower.replace(/"/g, '').startsWith(unquotedPrefix)) return true;
      return false;
    }))];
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
    evaluateRuntimeExpression,
    evaluateRuntimeCondition,
    AVAILABLE_MELODIES,
    AVAILABLE_SYNTHS
  };
});

