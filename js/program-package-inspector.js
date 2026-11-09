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

  const api = { inspectPackage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KnexProgramPackageInspector = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
