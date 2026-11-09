const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'browser-tone.js'), 'utf8');

function loadBrowserTone(window) {
  vm.runInNewContext(source, { window });
  return window.playBrowserTestTone;
}

test('plays a short 440 Hz sine tone using browser audio only', async () => {
  const calls = [];
  let oscillator;
  const audioContext = {
    state: 'suspended',
    currentTime: 3,
    destination: {},
    resume: async () => calls.push('resume'),
    close: async () => {
      calls.push('close');
      audioContext.state = 'closed';
    },
    createOscillator: () => {
      oscillator = {
        type: null,
        onended: null,
        frequency: { setValueAtTime: (value, time) => calls.push(['frequency', value, time]) },
        connect: target => calls.push(['oscillator-connect', target]),
        disconnect: () => calls.push('oscillator-disconnect'),
        start: () => calls.push('start'),
        stop: time => {
          calls.push(['stop', time]);
          oscillator.onended();
        }
      };
      return oscillator;
    },
    createGain: () => ({
      gain: {
        setValueAtTime: (value, time) => calls.push(['gain-set', value, time]),
        linearRampToValueAtTime: (value, time) => calls.push(['gain-ramp', value, time])
      },
      connect: target => calls.push(['gain-connect', target]),
      disconnect: () => calls.push('gain-disconnect')
    })
  };
  class MockAudioContext {
    constructor() {
      return audioContext;
    }
  }
  const playTone = loadBrowserTone({ AudioContext: MockAudioContext });

  await playTone();
  assert.equal(oscillator.type, 'sine');
  assert.deepEqual(calls.map(call => Array.isArray(call) ? call[0] : call), [
    'resume',
    'frequency',
    'gain-set',
    'gain-ramp',
    'gain-ramp',
    'oscillator-connect',
    'gain-connect',
    'start',
    'stop',
    'oscillator-disconnect',
    'gain-disconnect',
    'close'
  ]);
  assert.deepEqual(calls.slice(1, 5), [
    ['frequency', 440, 3],
    ['gain-set', 0, 3],
    ['gain-ramp', 0.18, 3.02],
    ['gain-ramp', 0, 3.5]
  ]);
  assert.ok(calls[5][1].gain);
  assert.equal(calls[6][1], audioContext.destination);
});

test('reports unsupported browser audio explicitly', async () => {
  const playTone = loadBrowserTone({});
  await assert.rejects(playTone(), /Browser audio playback is not supported/);
});
