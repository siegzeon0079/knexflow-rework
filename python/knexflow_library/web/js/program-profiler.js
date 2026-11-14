/**
 * K'NEX Flow — Workspace Resource Profiler
 * Estimates PIC16F1527 float register pressure, thread count, bytecode Flash
 * footprint, and ISD2130 audio partition usage from Blockly XML or KinexBasic.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexProgramProfiler = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EMPTY_XML = '<xml xmlns="https://developers.google.com/blockly/xml"></xml>';

  function estimateFromXml(xmlText) {
    const xml = typeof xmlText === 'string' ? xmlText : EMPTY_XML;
    const varMatches = xml.match(/<block type="knex_variable_set">[\s\S]*?<field name="NAME">([^<]+)<\/field>/g) || [];
    const varNames = new Set();
    for (const m of varMatches) {
      const nameMatch = m.match(/<field name="NAME">([^<]+)<\/field>/);
      if (nameMatch) varNames.add(nameMatch[1].trim().toLowerCase());
    }

    const threadMatches = xml.match(/<block type="knex_thread_def"/g) || [];
    const blockMatches = xml.match(/<block type="/g) || [];
    const audioMatches = xml.match(/<block type="knex_(?:play_note|tone|play_synth|synth_custom|play_melody|play_sound|sound_output|audio_cue|voice_say)"/g) || [];

    const registersUsed = Math.min(16, varNames.size);
    const threadsUsed = Math.min(16, 1 + threadMatches.length);
    const bytecodeBytes = 136 + blockMatches.length * 10;
    const soundBytesUsed = audioMatches.length * 2048;

    const warnings = [];
    if (registersUsed >= 14) {
      warnings.push(`High register pressure: ${registersUsed}/16 float registers in use.`);
    }
    if (bytecodeBytes >= Math.floor(16384 * 0.8)) {
      warnings.push(`High Flash bytecode usage: ${bytecodeBytes}/16384 B.`);
    }

    return {
      registersUsed,
      registersMax: 16,
      threadsUsed,
      threadsMax: 16,
      bytecodeBytes,
      bytecodeMax: 16384,
      soundClipsUsed: audioMatches.length,
      soundBytesUsed,
      soundBytesMax: 131072,
      warnings,
    };
  }

  function estimateFromText(sourceText, textParser = null) {
    const parser = textParser
      || (typeof KnexTextProgramming !== 'undefined' ? KnexTextProgramming : null);
    const source = typeof sourceText === 'string' ? sourceText : '';
    const hasCode = parser && typeof parser.hasExecutableCode === 'function'
      ? parser.hasExecutableCode(source)
      : source.split('\n').some((l) => {
        const t = l.trim();
        return t && !t.startsWith('#') && !t.startsWith('//');
      });

    if (!hasCode) {
      return estimateFromXml(EMPTY_XML);
    }
    if (!parser || typeof parser.parse !== 'function' || typeof parser.toBlocklyXml !== 'function') {
      throw new Error('KnexTextProgramming parser is required to profile KinexBasic source.');
    }
    const parsed = parser.parse(source);
    const xmlText = parser.toBlocklyXml(parsed);
    return estimateFromXml(xmlText);
  }

  return {
    EMPTY_XML,
    estimateFromXml,
    estimateFromText,
  };
}));
