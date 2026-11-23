(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexTextParserCommands = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VALID_IMAGE_BANKS = [
    'robot_eyes', 'eyes', 'dashboard', 'dash', 'radar', 'sonar',
    'mascot', 'lion', 'cat', 'oiia', 'reaction', 'timer'
  ];

  const NAMED_IMAGE_PRESETS = {
    neutral: 0, center: 0, left: 1, glance_left: 1, right: 3, glance_right: 3,
    blink_down: 5, blink: 6, closed: 6, blink_up: 7, happy: 9, smile: 9, squint: 9,
    alert: 11, surprise: 11, shock: 11, wink: 12, sleepy: 13,
    system: 0, diag: 0, diagnostics: 0, radar: 1, distance: 1, motors: 2, actuators: 2, mascot: 3, lion: 3
  };

  function tryParseCommand(text, raw, lineNum, helpers) {
    const evaluateExpression = helpers.evaluateExpression;
    const normalizeExpression = helpers.normalizeExpression;
    const fail = helpers.fail;

    let match;

    if ((match = /^motors\s+([A-D])\s+(forward|reverse)\s+(.+?)\s+and\s+([A-D])\s+(forward|reverse)\s+(.+?)(?:\s+for\s+(.+?)\s+rotations?)?$/i.exec(text))) {
      const firstMotor = match[1].toUpperCase();
      const secondMotor = match[4].toUpperCase();
      if (firstMotor === secondMotor) fail('A coordinated motor command must use two different motor ports', lineNum);
      const firstSpeed = evaluateExpression(match[3], lineNum, raw);
      const secondSpeed = evaluateExpression(match[6], lineNum, raw);
      for (const [speed, expression] of [[firstSpeed, match[3]], [secondSpeed, match[6]]]) {
        if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) {
          fail('Motor power must be a whole number from 1 to 100', lineNum, raw.indexOf(expression) + 1);
        }
      }
      const motors = [
        {
          motor: firstMotor,
          direction: match[2].toLowerCase() === 'forward' ? 'fwd' : 'rev',
          speed: firstSpeed,
          ...(/[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
        },
        {
          motor: secondMotor,
          direction: match[5].toLowerCase() === 'forward' ? 'fwd' : 'rev',
          speed: secondSpeed,
          ...(/[A-Za-z_]/.test(match[6]) ? { speedExpression: normalizeExpression(match[6]) } : {})
        }
      ];
      const rotationsExpression = match[7] ? normalizeExpression(match[7]) : null;
      const rotations = rotationsExpression
        ? evaluateExpression(rotationsExpression, lineNum, raw)
        : null;
      if (rotations !== null && (rotations < 0.1 || rotations > 1000)) {
        fail('Rotations must be from 0.1 to 1000', lineNum, raw.indexOf(match[7]) + 1);
      }
      return {
        type: 'motor-pair',
        motors: motors,
        action: rotationsExpression ? 'rotations' : 'indefinite',
        ...(rotationsExpression ? { rotations: rotations, ...(/[A-Za-z_]/.test(rotationsExpression) ? { rotationsExpression: rotationsExpression } : {}) } : {})
      };
    }

    if ((match = /^motor\s+([A-D])\s+(forward|reverse)\s+rotations?\s+(.+)\s+at\s+(.+)$/i.exec(text))) {
      const rotations = evaluateExpression(match[3], lineNum, raw);
      const speed = evaluateExpression(match[4], lineNum, raw);
      if (rotations < 0.1 || rotations > 1000) fail('Rotations must be from 0.1 to 1000', lineNum, raw.indexOf(match[3]) + 1);
      if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', lineNum, raw.lastIndexOf(match[4]) + 1);
      return {
        type: 'rotations',
        motor: match[1].toUpperCase(),
        direction: match[2].toLowerCase() === 'forward' ? 'fwd' : 'rev',
        rotations: rotations,
        speed: speed,
        ...(/[A-Za-z_]/.test(match[3]) ? { rotationsExpression: normalizeExpression(match[3]) } : {}),
        ...(/[A-Za-z_]/.test(match[4]) ? { speedExpression: normalizeExpression(match[4]) } : {})
      };
    }

    if ((match = /^drivetrain\s+(.+)$/i.exec(text))) {
      const rawArgs = match[1].trim();
      let left = 'A';
      let right = 'B';
      let wheelDiameter = 54;
      let trackWidth = 135;
      const tokens = rawArgs.match(/[A-Za-z_]+=[^\s,]+|[^\s,]+/g) || [];
      const hasKw = tokens.some(t => t.includes('='));
      if (hasKw) {
        for (const tok of tokens) {
          if (tok.includes('=')) {
            const eqIdx = tok.indexOf('=');
            const k = tok.substring(0, eqIdx).trim().toLowerCase();
            const v = tok.substring(eqIdx + 1).trim();
            if (k === 'left' || k === 'l') left = v.toUpperCase();
            else if (k === 'right' || k === 'r') right = v.toUpperCase();
            else if (k === 'wheel_diameter' || k === 'wheel_dia' || k === 'wheel' || k === 'dia') wheelDiameter = parseFloat(v);
            else if (k === 'track_width' || k === 'track' || k === 'width') trackWidth = parseFloat(v);
          }
        }
      } else if (tokens.length > 0) {
        if (tokens.length >= 2) {
          left = tokens[0].trim().toUpperCase();
          right = tokens[1].trim().toUpperCase();
        }
        if (tokens.length >= 3) wheelDiameter = parseFloat(tokens[2].trim());
        if (tokens.length >= 4) trackWidth = parseFloat(tokens[3].trim());
      }
      return {
        type: 'drivetrain-config',
        left: left,
        right: right,
        wheelDiameter: wheelDiameter,
        trackWidth: trackWidth
      };
    }

    if ((match = /^drive\s+(forward|reverse|fwd|rev)\s+(.+?)(?:\s*(cm|mm|inches|in))?(?:\s+at\s+(.+?))?$/i.exec(text))) {
      const dir = match[1].toLowerCase().startsWith('f') ? 'forward' : 'reverse';
      const distance = evaluateExpression(match[2], lineNum, raw);
      if (distance !== null && (distance < 0.1 || distance > 10000)) fail('Drive distance must be from 0.1 to 10000', lineNum, raw.indexOf(match[2]) + 1);
      let unit = (match[3] || 'cm').toLowerCase();
      if (unit === 'in') unit = 'inches';
      const speed = match[4] ? evaluateExpression(match[4], lineNum, raw) : 40;
      if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', lineNum, raw.indexOf(match[4]) + 1);
      return {
        type: 'drive-distance',
        direction: dir,
        distance: distance !== null ? distance : 20,
        unit: unit,
        speed: speed !== null ? speed : 40,
        ...(/[A-Za-z_]/.test(match[2]) ? { distanceExpression: normalizeExpression(match[2]) } : {}),
        ...(match[4] && /[A-Za-z_]/.test(match[4]) ? { speedExpression: normalizeExpression(match[4]) } : {})
      };
    }

    if ((match = /^turn\s+(left|right)\s+(.+?)(?:\s*(?:deg|degrees?))?(?:\s+at\s+(.+?))?$/i.exec(text))) {
      const dir = match[1].toLowerCase();
      const degrees = evaluateExpression(match[2], lineNum, raw);
      if (degrees !== null && (degrees < 0.1 || degrees > 3600)) fail('Turn degrees must be from 0.1 to 3600', lineNum, raw.indexOf(match[2]) + 1);
      const speed = match[3] ? evaluateExpression(match[3], lineNum, raw) : 35;
      if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', lineNum, raw.indexOf(match[3]) + 1);
      return {
        type: 'turn-degrees',
        direction: dir,
        degrees: degrees !== null ? degrees : 90,
        speed: speed !== null ? speed : 35,
        ...(/[A-Za-z_]/.test(match[2]) ? { degreesExpression: normalizeExpression(match[2]) } : {}),
        ...(match[3] && /[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
      };
    }

    if ((match = /^navigate(?:\s+to)?\s+x\s+(.+?)\s+y\s+(.+?)(?:\s*(?:cm)?)?(?:\s+at\s+(.+?))?$/i.exec(text))) {
      const x = evaluateExpression(match[1], lineNum, raw);
      if (x !== null && (x < -10000 || x > 10000)) fail('X coordinate must be from -10000 to 10000', lineNum, raw.indexOf(match[1]) + 1);
      const y = evaluateExpression(match[2], lineNum, raw);
      if (y !== null && (y < -10000 || y > 10000)) fail('Y coordinate must be from -10000 to 10000', lineNum, raw.indexOf(match[2]) + 1);
      const speed = match[3] ? evaluateExpression(match[3], lineNum, raw) : 40;
      if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', lineNum, raw.lastIndexOf(match[3]) + 1);
      return {
        type: 'navigate-waypoint',
        x: x !== null ? x : 50,
        y: y !== null ? y : 30,
        speed: speed !== null ? speed : 40,
        ...(/[A-Za-z_]/.test(match[1]) ? { xExpression: normalizeExpression(match[1]) } : {}),
        ...(/[A-Za-z_]/.test(match[2]) ? { yExpression: normalizeExpression(match[2]) } : {}),
        ...(match[3] && /[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
      };
    }

    if ((match = /^motor\s+([A-D])\s+(forward|reverse)\s+(.+)$/i.exec(text))) {
      const speed = evaluateExpression(match[3], lineNum, raw);
      if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', lineNum, raw.indexOf(match[3]) + 1);
      return {
        type: 'motor',
        motor: match[1].toUpperCase(),
        direction: match[2].toLowerCase() === 'forward' ? 'fwd' : 'rev',
        speed: speed,
        ...(/[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
      };
    }

    if ((match = /^(?:wait\s+for\s+thread|wait\s+for|join\s+thread|join)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+timeout\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?$/i.exec(text)) && !/^(?:seconds?|secs?|ms)$/i.test(match[1])) {
      return { type: 'thread-join', name: match[1], timeout: match[2] ? parseFloat(match[2]) : null };
    }

    if ((match = /^wait\s+(.+)$/i.exec(text))) {
      const seconds = evaluateExpression(match[1], lineNum, raw);
      if (seconds !== null && seconds > 60) fail('Wait duration must be from 0 to 60 seconds', lineNum, raw.indexOf(match[1]) + 1);
      if (seconds !== null && seconds < 0) fail('Wait duration cannot be negative', lineNum, raw.indexOf(match[1]) + 1);
      return {
        type: 'wait',
        seconds: seconds,
        ...(/[A-Za-z_]/.test(match[1]) ? { secondsExpression: normalizeExpression(match[1]) } : {})
      };
    }

    if (/^stop\s+all\s+threads$/i.test(text)) {
      return { type: 'stop-all-threads' };
    }

    if (/^stop\s+thread$/i.test(text)) {
      return { type: 'stop-thread' };
    }

    if (/^stop\s+sound$/i.test(text)) {
      return { type: 'sound-stop' };
    }

    if ((match = /^(?:play\s+)?sound\s+(\d+)(?:\s+(wait|once|loop))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const soundId = Number(match[1]);
      if (soundId < 0 || soundId > 255) fail('Sound ID must be from 0 to 255', lineNum);
      const mode = (match[2] || 'wait').toLowerCase();
      const action = mode === 'once' ? 0 : mode === 'loop' ? 2 : 1;
      const volume = match[3] !== undefined ? Number(match[3]) : 100;
      if (volume < 0 || volume > 100) fail('Sound volume must be from 0 to 100 percent', lineNum);
      return { type: 'sound-output', soundId: soundId, action: action, volume: volume };
    }

    if ((match = /^(?:play\s+)?note\s+([A-G][b#]?[0-8])(?:\s*\([^)]*\))?(?:\s+(?:for\s+(.+?)|(?!at\b)(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*))(?:\s*(?:s|sec|seconds?))?)?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const note = match[1].toUpperCase();
      const durationRaw = match[2] !== undefined ? match[2] : match[3];
      const duration = durationRaw ? evaluateExpression(durationRaw, lineNum, raw) : 0.5;
      if (duration !== null && (duration < 0.05 || duration > 60)) fail('Note duration must be from 0.05 to 60 seconds', lineNum, raw.indexOf(durationRaw) + 1);
      const volume = match[4] !== undefined ? Number(match[4]) : 100;
      if (volume < 0 || volume > 100) fail('Note volume must be from 0 to 100 percent', lineNum);
      return {
        type: 'play-note',
        note: note,
        duration: duration !== null ? duration : 0.5,
        volume: volume
      };
    }

    if ((match = /^(?:play\s+)?synth\s+(square|sawtooth|triangle|sine|noise)\s+from\s+(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)(?:\s*Hz)?\s+for\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const waveform = match[1].toLowerCase();
      const startFreq = Number(match[2]);
      const endFreq = Number(match[3]);
      const duration = Number(match[4]);
      const volume = match[5] !== undefined ? Number(match[5]) : 100;
      if (startFreq < 20 || startFreq > 10000 || endFreq < 20 || endFreq > 10000) {
        fail('Synth frequencies must be from 20 to 10000 Hz', lineNum);
      }
      if (duration < 0.05 || duration > 5) fail('Synth duration must be from 0.05 to 5 seconds', lineNum);
      if (volume < 0 || volume > 100) fail('Synth volume must be from 0 to 100 percent', lineNum);
      return {
        type: 'synth-custom',
        waveform,
        startFreq,
        endFreq,
        duration,
        volume
      };
    }

    if ((match = /^(?:play\s+)?(?:synth|effect)\s+([A-Za-z0-9_]+)(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const effect = match[1].toLowerCase();
      const volume = match[2] !== undefined ? Number(match[2]) : 100;
      if (volume < 0 || volume > 100) fail('Synth volume must be from 0 to 100 percent', lineNum);
      return {
        type: 'play-synth',
        effect: effect,
        volume: volume
      };
    }

    if ((match = /^(?:play\s+)?tone\s+(?:(.+?)(?:\s*Hz)?\s+for\s+(.+?)|(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*)(?:\s*Hz)?\s+(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*))(?:\s*(?:s|sec|seconds?))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const freqRaw = match[1] !== undefined ? match[1] : match[3];
      const durRaw = match[2] !== undefined ? match[2] : match[4];
      const freq = evaluateExpression(freqRaw, lineNum, raw);
      if (freq !== null && (freq < 20 || freq > 20000)) fail('Tone frequency must be from 20 to 20000 Hz', lineNum, raw.indexOf(freqRaw) + 1);
      const dur = evaluateExpression(durRaw, lineNum, raw);
      if (dur !== null && (dur < 0.05 || dur > 60)) fail('Tone duration must be from 0.05 to 60 seconds', lineNum, raw.indexOf(durRaw) + 1);
      const volume = match[5] !== undefined ? Number(match[5]) : 100;
      if (volume < 0 || volume > 100) fail('Tone volume must be from 0 to 100 percent', lineNum);
      return {
        type: 'tone',
        frequency: freq !== null ? freq : 440,
        duration: dur !== null ? dur : 0.5,
        volume: volume
      };
    }

    if ((match = /^(?:play\s+)?melody\s+(?:"(.*?)"|([A-Za-z0-9_]+))(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const melody = match[1] !== undefined ? match[1] : match[2];
      const volume = match[3] !== undefined ? Number(match[3]) : 100;
      if (volume < 0 || volume > 100) fail('Melody volume must be from 0 to 100 percent', lineNum);
      return {
        type: 'play-melody',
        melody: melody,
        volume: volume
      };
    }

    if ((match = /^(?:play\s+)?cue(?:\s+([A-Za-z0-9_]+)|\s*\(\s*["']?([A-Za-z0-9_]+)["']?\s*\))(?:\s+(nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const cue = (match[1] || match[2]).toLowerCase();
      const mode = (match[3] || 'wait').toLowerCase();
      const wait = mode !== 'nowait' && mode !== 'once';
      const volume = match[4] !== undefined ? Number(match[4]) : 100;
      if (volume < 0 || volume > 100) fail('Cue volume must be from 0 to 100 percent', lineNum);
      return {
        type: 'audio-cue',
        cue: cue,
        wait: wait,
        volume: volume
      };
    }

    if ((match = /^(?:say|speak)(?:\s+(?:"(.*?)"|([A-Za-z0-9_]+))|\s*\(\s*["'](.*?)["']\s*\))(?:\s+(nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
      const prompt = (match[1] || match[2] || match[3]).toLowerCase();
      const mode = (match[4] || 'wait').toLowerCase();
      const wait = mode !== 'nowait' && mode !== 'once';
      const volume = match[5] !== undefined ? Number(match[5]) : 100;
      if (volume < 0 || volume > 100) fail('Voice volume must be from 0 to 100 percent', lineNum);
      return {
        type: 'voice-say',
        prompt: prompt,
        wait: wait,
        volume: volume
      };
    }

    if (/^stop(?:\s+all)?(?:\s+motors?)?$/i.test(text)) {
      return { type: 'stop', motor: 'all' };
    }

    if ((match = /^stop\s+motors?\s+([A-D])$/i.exec(text))) {
      return { type: 'stop', motor: match[1].toUpperCase() };
    }

    if ((match = /^(?:set\s+)?(?:led\s+output|led|output)(?:\s+(?:port|channel))?\s+(\d+)(?:\s+to|\s*=)?\s+(.+)$/i.exec(text))) {
      const portNum = Number(match[1]);
      if (portNum !== 0 && portNum !== 1 && portNum !== 2) {
        fail('Output port must be 1 or 2', lineNum, raw.indexOf(match[1]) + 1);
      }
      const outIdx = (portNum === 2 || (portNum === 1 && !/\bchannel\b/i.test(text))) ? portNum - 1 : portNum;
      const colorClean = match[2].trim().toLowerCase().replace(/\s+/g, '');
      if (!['off', 'red', 'green', 'yellow', 'notset'].includes(colorClean)) {
        fail('Output color must be off, red, green, yellow, or not set', lineNum, raw.indexOf(match[2]) + 1);
      }
      return { type: 'output', output: outIdx, value: colorClean };
    }

    if ((match = /^(?:set\s+)?(?:robot\s+)?beacon(?:\s+status)?(?:\s+to|\s*=)?\s+(.+)$/i.exec(text))) {
      const rawBeacon = match[1].trim().toLowerCase().replace(/\s+/g, '');
      const beaconMap = { ok: 'green', caution: 'yellow', alert: 'red', off: 'off', green: 'green', yellow: 'yellow', red: 'red' };
      const normalizedColor = beaconMap[rawBeacon];
      if (!normalizedColor) {
        fail('Beacon color/status must be green, yellow, red, off, ok, caution, or alert', lineNum, raw.indexOf(match[1]) + 1);
      }
      return { type: 'beacon', value: normalizedColor };
    }

    if ((match = /^(?:set\s+)?sensor[-_\s]led\s+(?:port\s+)?([1-6])(?:\s+to|\s*=)?\s+(on|off)$/i.exec(text))) {
      return { type: 'sensor-led', port: Number(match[1]), state: match[2].toUpperCase() };
    }

    if ((match = /^tare\s+(?:(light|light1|light2|lightdiff|light_diff)\s*\(\s*([1-6])\s*\)|(optical|light|light1|light2|lightdiff|light_diff)(?:\s+port)?\s+([1-6]))(?:\s+(?:into|as|to)\s+([A-Za-z_][A-Za-z0-9_]*))?(?:\s+led\s+(on|off))?$/i.exec(text))) {
      const rawChannel = (match[1] || match[3] || 'light').toLowerCase();
      const channel = (rawChannel === 'optical' || rawChannel === 'light1')
        ? 'light'
        : rawChannel === 'light_diff'
          ? 'lightdiff'
          : rawChannel;
      const port = Number(match[2] || match[4]);
      const varName = (match[5] || 'baseline').toLowerCase();
      const led = (match[6] || 'on').toUpperCase();
      return { type: 'optical-tare', port, channel, varName, led };
    }

    if ((match = /^(?:follow[_\s]+line[_\s]+diff|differential[_\s]+line[_\s]+follow(?:er)?)(?:\s+(.*))?$/i.exec(text))) {
      const argsText = (match[1] || '').trim();
      let port = 1;
      let margin = 15;
      let speed = 40;
      let turnSpeed = 15;
      let maxIterations = 20;
      if (argsText) {
        const portMatch = /(?:^|\s)(?:port\s+)?([1-6])(?=\s|$)/i.exec(argsText);
        if (portMatch) port = Number(portMatch[1]);
        const marginMatch = /(?:^|\s)margin\s+(\d+)(?=\s|$)/i.exec(argsText);
        if (marginMatch) margin = Number(marginMatch[1]);
        const speedMatch = /(?:^|\s)speed\s+(\d+)(?=\s|$)/i.exec(argsText);
        if (speedMatch) speed = Number(speedMatch[1]);
        const turnMatch = /(?:^|\s)turn\s+(\d+)(?=\s|$)/i.exec(argsText);
        if (turnMatch) turnSpeed = Number(turnMatch[1]);
        const iterMatch = /(?:^|\s)(?:iterations|max)\s+(\d+)(?=\s|$)/i.exec(argsText);
        if (iterMatch) maxIterations = Number(iterMatch[1]);
      }
      if (port < 1 || port > 6) fail('Line follower optical port must be from 1 to 6', lineNum);
      if (margin < 1 || margin > 80) fail('Differential margin must be from 1 to 80 percent', lineNum);
      if (speed < 10 || speed > 100) fail('Line follower speed must be from 10 to 100 percent', lineNum);
      if (turnSpeed < 5 || turnSpeed > 90) fail('Line follower turn speed must be from 5 to 90 percent', lineNum);
      if (maxIterations < 1 || maxIterations > 100) fail('Line follower iterations must be from 1 to 100', lineNum);
      return { type: 'follow-line-diff', port, margin, speed, turnSpeed, maxIterations };
    }

    if ((match = /^(?:set\s+)?sensor[-_\s]gain\s+(?:port\s+)?([1-6])(?:\s+to|\s*=)?\s+(?:S([0-2])|([0-2]))$/i.exec(text))) {
      const gainVal = match[2] !== undefined ? Number(match[2]) : Number(match[3]);
      return { type: 'sensor-gain', port: Number(match[1]), gain: gainVal };
    }

    if ((match = /^images?\s+([a-z0-9_]+)$/i.exec(text))) {
      const preset = match[1].toLowerCase();
      if (!VALID_IMAGE_BANKS.includes(preset)) {
        fail('Unknown image bank preset: ' + preset + '. Valid presets: robot_eyes, dashboard, radar, lion, cat, timer', lineNum, raw.indexOf(match[1]) + 1);
      }
      return { type: 'image-bank', preset: preset };
    }

    if (/^display\s+clear$/i.test(text)) {
      return { type: 'display-clear' };
    }

    if ((match = /^display\s+image\s+([a-z0-9_]+)$/i.exec(text))) {
      const target = match[1].toLowerCase();
      let finalTarget = target;
      if (target === 'clear') {
        finalTarget = 'clear';
      } else if (Object.prototype.hasOwnProperty.call(NAMED_IMAGE_PRESETS, target)) {
        finalTarget = String(NAMED_IMAGE_PRESETS[target]);
      } else {
        const imageIndex = Number(target);
        if (isNaN(imageIndex) || imageIndex < 0 || imageIndex > 31) {
          fail('Image index must be from 0 to 31, a named expression (e.g. neutral, happy, blink, alert), or clear', lineNum);
        }
        finalTarget = String(imageIndex);
      }
      return { type: 'display-image', imageIndex: finalTarget };
    }

    if ((match = /^display(?:\s+line\s+([1-4]))?\s+("(?:[^"\\]|\\.)*")$/i.exec(text))) {
      let displayText;
      try {
        displayText = JSON.parse(match[2]);
      } catch {
        fail('Display text must be a quoted string with valid escapes', lineNum, raw.indexOf(match[2]) + 1);
      }
      if (/[\u0000-\u001f]/.test(displayText)) {
        fail('Display text cannot contain control characters', lineNum, raw.indexOf(match[2]) + 1);
      }
      if (/[{}]/.test(displayText.replace(/\{[^{}]+\}/g, ''))) {
        fail('Use {expression} for display values; unmatched braces are not allowed', lineNum, raw.indexOf(match[2]) + 1);
      }
      displayText = displayText.replace(/\{([^{}]+)\}/g, (_placeholder, expression) => {
        const value = evaluateExpression(expression, lineNum, raw);
        if (value !== null) {
          return String(value);
        }
        return `{${normalizeExpression(expression)}}`;
      });
      if (displayText.length > 120) {
        fail('Display text is limited to 120 characters per line', lineNum, raw.indexOf(match[2]) + 1);
      }
      return { type: 'display-text', line: Number(match[1] || 1) - 1, text: displayText };
    }

    return null;
  }

  return {
    tryParseCommand: tryParseCommand
  };
});
