(function (root) {
  async function inspectPackage(manifest, prepared, cryptoProvider = globalThis.crypto) {
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      throw new TypeError('Compiler package must be a JSON object.');
    }
    const compiledProgram = prepared && prepared.compiledProgram;
    if (!compiledProgram || !(compiledProgram.controlProgram instanceof Uint8Array) ||
        !Number.isInteger(compiledProgram.controlProgramLength) ||
        compiledProgram.controlProgramLength < 1 ||
        compiledProgram.controlProgramLength > compiledProgram.controlProgram.length) {
      throw new TypeError('A validated compiled program is required for inspection.');
    }
    if (!cryptoProvider || !cryptoProvider.subtle) {
      throw new Error('Web Crypto is required to calculate the package hash.');
    }

    const digest = await cryptoProvider.subtle.digest(
      'SHA-256',
      compiledProgram.controlProgram.subarray(0, compiledProgram.controlProgramLength)
    );
    const controlProgramSha256 = Array.from(
      new Uint8Array(digest),
      byte => byte.toString(16).padStart(2, '0')
    ).join('');
    const motorPorts = Array.isArray(manifest.motorPorts)
      ? manifest.motorPorts.map(String).join(', ')
      : 'Not specified';
    const compiler = typeof manifest.compiler === 'string'
      ? manifest.compiler
      : manifest.compiler && typeof manifest.compiler === 'object'
        ? JSON.stringify(manifest.compiler)
        : 'Not specified';

    return {
      name: prepared.name,
      motorPorts,
      compiler,
      controlProgramLength: compiledProgram.controlProgramLength,
      controlProgramSha256,
      imageLength: compiledProgram.imageLength,
      soundLength: compiledProgram.soundLength,
      soundCount: prepared.soundCount
    };
  }

  function profilePackage(manifest, prepared) {
    if (manifest && manifest.resourceProfile && typeof manifest.resourceProfile === 'object') {
      return manifest.resourceProfile;
    }
    const compiledProgram = (prepared && prepared.compiledProgram) || {};
    const cp = compiledProgram.controlProgram instanceof Uint8Array ? compiledProgram.controlProgram : new Uint8Array();
    const cpLen = Number(compiledProgram.controlProgramLength || manifest?.controlProgramLength || 136);
    const soundBytesUsed = Number(compiledProgram.soundLength ?? manifest?.soundLength ?? 0);
    const imageBytesUsed = Number(compiledProgram.imageLength ?? manifest?.imageLength ?? 0);
    const soundClipsUsed = Number(prepared?.soundCount ?? manifest?.soundCount ?? 0);
    const imageFramesUsed = Math.floor(imageBytesUsed / 1024);

    let threadsUsed = 0;
    if (cp.length >= 32) {
      for (let t = 0; t < 16; t++) {
        const ptr = cp[t * 2] | (cp[t * 2 + 1] << 8);
        if (ptr !== 0) threadsUsed++;
      }
    }
    if (threadsUsed === 0) threadsUsed = 1;

    const regs = new Set();
    if (manifest && manifest.variables && typeof manifest.variables === 'object') {
      Object.values(manifest.variables).forEach(idx => {
        if (Number.isInteger(idx) && idx >= 0 && idx < 16) regs.add(idx);
      });
    } else if (cp.length >= 136 && cpLen > 136) {
      // Scan VAR_ASSIGN (0x0D) destination registers in bytecode
      for (let i = 136; i < Math.min(cpLen, cp.length) - 1; i++) {
        if (cp[i] === 0x0D && cp[i + 1] < 16) {
          regs.add(cp[i + 1]);
        }
      }
    }

    const registersUsed = regs.size;
    const warnings = [];
    if (registersUsed >= 14) {
      warnings.push(`High register pressure: ${registersUsed}/16 float registers in use.`);
    }
    if (cpLen >= Math.floor(16384 * 0.8)) {
      warnings.push(`High Flash bytecode usage: ${cpLen}/16384 bytes (${((cpLen / 16384) * 100).toFixed(1)}%).`);
    }
    if (soundBytesUsed >= Math.floor(131072 * 0.85)) {
      warnings.push(`High ISD2130 audio usage: ${soundBytesUsed}/131072 bytes (${((soundBytesUsed / 131072) * 100).toFixed(1)}%).`);
    }

    return {
      registersUsed,
      registersMax: 16,
      registersUtilizationPct: Number(((registersUsed / 16) * 100).toFixed(1)),
      threadsUsed,
      threadsMax: 16,
      bytecodeBytes: cpLen,
      bytecodeMax: 16384,
      bytecodeUtilizationPct: Number(((cpLen / 16384) * 100).toFixed(2)),
      soundClipsUsed,
      soundBytesUsed,
      soundBytesMax: 131072,
      soundUtilizationPct: Number(((soundBytesUsed / 131072) * 100).toFixed(2)),
      imageFramesUsed,
      imageBytesUsed,
      imageBytesMax: 32768,
      warnings
    };
  }

  const api = { inspectPackage, profilePackage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KnexProgramPackageInspector = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
