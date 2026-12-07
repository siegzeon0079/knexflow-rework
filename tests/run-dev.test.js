const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Load studio-client, hid-uploader, and hid-engine
const studioClientSrc = fs.readFileSync(path.join(__dirname, '../js/studio-client.js'), 'utf8');
const hidUploaderSrc = fs.readFileSync(path.join(__dirname, '../js/hid-uploader.js'), 'utf8');
const hidEngineSrc = fs.readFileSync(path.join(__dirname, '../js/hid-engine.js'), 'utf8');

// Evaluate in minimal context
const vm = require('node:vm');
const context = {
  console,
  setTimeout,
  clearTimeout,
  Buffer,
  Uint8Array,
  Array,
  Object,
  Number,
  Math,
  Error,
  TypeError,
  RangeError,
  EventSource: class {},
  fetch: null
};
context.window = context;
vm.createContext(context);
vm.runInContext(studioClientSrc, context);
vm.runInContext(hidUploaderSrc, context);
vm.runInContext(hidEngineSrc, context);

test('KnexStudioClient.runDev posts to /api/run-dev with package payload', async () => {
  const client = new context.KnexStudioClient('http://localhost:8080');
  let capturedUrl = null;
  let capturedBody = null;

  context.fetch = async (url, options) => {
    capturedUrl = url;
    capturedBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        success: true,
        slot: 255,
        programName: 'Audio Dev Test',
        message: 'Running on slot 255'
      })
    };
  };

  const fakePackage = { controlProgram: 'ABCD', soundLength: 512 };
  const result = await client.runDev({ package: fakePackage });

  assert.equal(capturedUrl, 'http://localhost:8080/api/run-dev');
  assert.deepEqual(capturedBody.package, fakePackage);
  assert.equal(result.success, true);
  assert.equal(result.slot, 255);
});

test('KnexHidEngine.runDevelopmentProgram stages and starts with force: true', async () => {
  const engine = Object.create(context.KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {};

  const calls = [];
  engine.stageDevelopmentProgram = async (prog) => {
    calls.push(['stage', prog]);
    return { slot: 255, name: 'Chime Test', staged: true };
  };
  engine.startControlProgram = async (opts) => {
    calls.push(['start', opts]);
  };
  engine.log = () => {};

  const fakeProg = { controlProgram: new Uint8Array(32768) };
  const res = await engine.runDevelopmentProgram(fakeProg, { singleStep: false });

  assert.equal(res.started, true);
  assert.equal(res.slot, 255);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], 'stage');
  assert.equal(calls[1][0], 'start');
  assert.equal(calls[1][1].force, true);
  assert.equal(calls[1][1].singleStep, false);
});

test('KnexStudioClient.runDev serializes binary Uint8Array compiledProgram fields to base64 JSON', async () => {
  const client = new context.KnexStudioClient('http://localhost:8080');
  let capturedBody = null;

  context.fetch = async (_url, options) => {
    capturedBody = JSON.parse(options.body);
    return { ok: true, json: async () => ({ success: true, slot: 255 }) };
  };

  const cp = new Uint8Array(32768);
  cp[0] = 0x00;
  cp[1] = 0x88;
  const snd = new Uint8Array(131072);
  snd[0] = 0xCF;
  snd[1] = 0xFF;

  await client.runDev({
    programName: 'BinaryPkg',
    controlProgram: cp,
    controlProgramLength: 148,
    imageArea: new Uint8Array(32768),
    imageLength: 0,
    soundArea: snd,
    soundLength: 1024,
    soundChecksum: 0x1234,
    soundSampleRate: 8000,
    soundDescriptors: [{ type: 'note', freq: 261.63, durationMs: 500, offloadable: true }]
  }, { forceSoundReload: true });

  assert.equal(typeof capturedBody.package.controlProgram, 'string');
  assert.equal(Buffer.from(capturedBody.package.controlProgram, 'base64').length, 32768);
  assert.equal(typeof capturedBody.package.soundArea, 'string');
  assert.equal(Buffer.from(capturedBody.package.soundArea, 'base64').length, 131072);
  assert.equal(capturedBody.package.soundLength, 1024);
  assert.equal(capturedBody.package.soundChecksum, 0x1234);
  assert.equal(capturedBody.package.soundSampleRate, 8000);
  assert.equal(capturedBody.forceSoundReload, true);
});
