(function (root) {
  'use strict';

  function registerBlocks(Blockly) {
    if (!Blockly || !Blockly.Blocks) return;

    function getSoundAuditionApi() {
      if (typeof KnexSoundAudition !== 'undefined') return KnexSoundAudition;
      if (root && root.KnexSoundAudition) return root.KnexSoundAudition;
      if (typeof require === 'function') {
        try { return require('./sound-audition.js'); } catch (_) {}
      }
      return null;
    }

    function appendAuditionButton(input, BlocklyRef) {
      if (!input || !BlocklyRef || typeof BlocklyRef.FieldImage !== 'function') {
        return input;
      }
      const auditionApi = getSoundAuditionApi();
      const fallbackPlayIcon = 'data:image/svg+xml;utf8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">' +
        '<circle cx="8" cy="8" r="7" fill="#1e293b" stroke="#c084fc" stroke-width="1.2"/>' +
        '<polygon points="6.2,4.5 11.8,8 6.2,11.5" fill="#f8fafc"/>' +
        '</svg>'
      );
      const playIcon = (auditionApi && auditionApi.PLAY_ICON_DATA_URI) || fallbackPlayIcon;
      const fieldImage = new BlocklyRef.FieldImage(playIcon, 16, 16, 'Preview sound (Web Audio)', (clickedField) => {
        const block = clickedField && typeof clickedField.getSourceBlock === 'function'
          ? clickedField.getSourceBlock()
          : null;
        if (!block || block.isInFlyout) return;
        const api = getSoundAuditionApi();
        if (api && typeof api.getDefault === 'function') {
          api.getDefault().auditionBlock(block, clickedField);
        }
      });
      input.appendField(fieldImage, 'AUDITION_BTN');
      return input;
    }

  Blockly.Blocks['knex_start'] = {
    init() {
      this.appendDummyInput().appendField('when program starts');
      this.appendStatementInput('DO');
      this.setColour(25);
      this.setTooltip('The blocks connected below run from top to bottom.');
      this.setDeletable(false);
    }
  };

  Blockly.Blocks['knex_if_sensor_color'] = {
    init() {
      this.appendDummyInput()
        .appendField('if browser sees colour on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT')
        .appendField(new Blockly.FieldDropdown([
          ['is', '=='], ['is not', '!=']
        ]), 'OPERATOR')
        .appendField(new Blockly.FieldDropdown([
          ['red', 'red'], ['orange', 'orange'], ['yellow', 'yellow'],
          ['green', 'green'], ['blue', 'blue'], ['violet', 'violet']
        ]), 'COLOR');
      this.appendStatementInput('DO').appendField('then');
      this.appendStatementInput('ELSE').appendField('else');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Uses the browser’s calibrated hue label from fresh colour-sensor telemetry. Requires a connected controller; simulator execution and controller package uploads do not support this condition.');
    }
  };

  Blockly.Blocks['knex_if_sensor_light'] = {
    init() {
      this.appendDummyInput()
        .appendField('if')
        .appendField(new Blockly.FieldDropdown([
          ['light 1', 'light'],
          ['light 2', 'light2'],
          ['light difference', 'lightdiff']
        ]), 'CHANNEL')
        .appendField('on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT')
        .appendField(new Blockly.FieldDropdown([
          ['<', '<'], ['<=', '<='], ['==', '=='],
          ['!=', '!='], ['>=', '>='], ['>', '>']
        ]), 'OPERATOR')
        .appendField(new Blockly.FieldTextInput('50'), 'THRESHOLD')
        .appendField('%');
      this.appendStatementInput('DO').appendField('then');
      this.appendStatementInput('ELSE').appendField('else');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Compare browser-calibrated light 1, light 2, or absolute light difference (0–100%) from fresh colour/light sensor telemetry. Live execution only; controller package uploads do not support this condition.');
    }
  };

  Blockly.Blocks['knex_procedure_def'] = {
    init() {
      this.appendDummyInput()
        .appendField('procedure')
        .appendField(new Blockly.FieldTextInput('routine'), 'NAME');
      this.appendStatementInput('DO');
      this.setColour(210);
      this.setTooltip('A reusable native procedure. Calls share controller variables and have no arguments.');
    }
  };

  Blockly.Blocks['knex_procedure_call'] = {
    init() {
      this.appendDummyInput()
        .appendField('call procedure')
        .appendField(new Blockly.FieldTextInput('routine'), 'NAME')
        .appendField('times')
        .appendField(new Blockly.FieldTextInput('1'), 'TIMES');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Calls a named procedure the specified number of times (1 to 100).');
    }
  };

  Blockly.Blocks['knex_procedure_return'] = {
    init() {
      this.appendDummyInput()
        .appendField('return');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Exits from the current procedure immediately.');
    }
  };

  Blockly.Blocks['knex_motor_run'] = {
    init() {
      this.appendDummyInput()
        .appendField('run motor')
        .appendField(new Blockly.FieldDropdown([
          ['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D']
        ]), 'MOTOR')
        .appendField(new Blockly.FieldDropdown([
          ['forward', 'fwd'], ['reverse', 'rev']
        ]), 'DIRECTION')
        .appendField('at')
        .appendField(new Blockly.FieldTextInput('40'), 'SPEED')
        .appendField('% power');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(15);
      this.setTooltip('Run a motor at a chosen speed. Add a wait and stop block to control how long it runs.');
    }
  };

  Blockly.Blocks['knex_motor_rotations'] = {
    init() {
      this.appendDummyInput()
        .appendField('run motor')
        .appendField(new Blockly.FieldDropdown([
          ['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D']
        ]), 'MOTOR')
        .appendField(new Blockly.FieldDropdown([
          ['forward', 'fwd'], ['reverse', 'rev']
        ]), 'DIRECTION')
        .appendField('for')
        .appendField(new Blockly.FieldTextInput('1'), 'ROTATIONS')
        .appendField('rotations at')
        .appendField(new Blockly.FieldTextInput('40'), 'SPEED')
        .appendField('% power');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(15);
      this.setTooltip('Run a motor for a number of rotations using the controller rotation action. Compile and upload this block; live Blockly execution cannot wait for the rotation action to finish.');
    }
  };

  Blockly.Blocks['knex_motor_pair'] = {
    init() {
      const motorOptions = [['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D']];
      const directionOptions = [['forward', 'fwd'], ['reverse', 'rev']];
      this.appendDummyInput()
        .appendField('run motors')
        .appendField(new Blockly.FieldDropdown(motorOptions), 'MOTOR1')
        .appendField(new Blockly.FieldDropdown(directionOptions), 'DIRECTION1')
        .appendField('at')
        .appendField(new Blockly.FieldTextInput('80'), 'SPEED1')
        .appendField('% and')
        .appendField(new Blockly.FieldDropdown(motorOptions), 'MOTOR2')
        .appendField(new Blockly.FieldDropdown(directionOptions), 'DIRECTION2')
        .appendField('at')
        .appendField(new Blockly.FieldTextInput('80'), 'SPEED2')
        .appendField('%');
      this.appendDummyInput()
        .appendField('run')
        .appendField(new Blockly.FieldDropdown([
          ['continuously', 'indefinite'], ['for rotations', 'rotations']
        ]), 'ACTION')
        .appendField(new Blockly.FieldTextInput('1'), 'ROTATIONS');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(15);
      this.setTooltip('Start two different motors together with independent directions and speeds. Both stop after the same rotation count, or run continuously until a later stop command. Rotation actions run only in uploaded native programs.');
    }
  };

  Blockly.Blocks['knex_wait'] = {
    init() {
      this.appendDummyInput()
        .appendField('wait')
        .appendField(new Blockly.FieldTextInput('1'), 'SECONDS')
        .appendField('seconds');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
    }
  };

  Blockly.Blocks['knex_stop_motors'] = {
    init() {
      this.appendDummyInput()
        .appendField('stop')
        .appendField(new Blockly.FieldDropdown([
          ['all motors', 'all'],
          ['motor A', 'A'], ['motor B', 'B'], ['motor C', 'C'], ['motor D', 'D']
        ]), 'MOTOR');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(0);
      this.setTooltip('Stop all motors or only the selected motor port.');
    }
  };

  Blockly.Blocks['knex_repeat'] = {
    init() {
      this.appendDummyInput()
        .appendField('repeat')
        .appendField(new Blockly.FieldNumber(3, 1, 100, 1), 'TIMES')
        .appendField('times');
      this.appendStatementInput('DO');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Repeat the blocks inside this loop up to 100 times.');
    }
  };

  Blockly.Blocks['knex_while'] = {
    init() {
      this.appendDummyInput()
        .appendField('while condition')
        .appendField(new Blockly.FieldTextInput('distance(1) > 100'), 'CONDITION')
        .appendField('max iterations')
        .appendField(new Blockly.FieldNumber(10, 1, 100, 1), 'MAX_ITERATIONS');
      this.appendStatementInput('DO');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Recheck the condition before each iteration, up to 100 times. All motors are stopped when the loop exits normally; this is not a wall-clock timeout.');
    }
  };

  Blockly.Blocks['knex_variable_set'] = {
    init() {
      this.appendDummyInput()
        .appendField('set variable')
        .appendField(new Blockly.FieldTextInput('speed'), 'NAME')
        .appendField('to')
        .appendField(new Blockly.FieldTextInput('30'), 'VALUE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(260);
      this.setTooltip('Assign a runtime numeric expression to a variable. Use its name in motor speeds, waits, and distance thresholds.');
    }
  };

  Blockly.Blocks['knex_if_sensor_distance'] = {
    init() {
      this.appendDummyInput()
        .appendField('if distance on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT')
        .appendField(new Blockly.FieldDropdown([
          ['<', '<'], ['<=', '<='], ['==', '=='],
          ['!=', '!='], ['>=', '>='], ['>', '>']
        ]), 'OPERATOR')
        .appendField(new Blockly.FieldTextInput('100'), 'THRESHOLD')
        .appendField('mm');
      this.appendStatementInput('DO').appendField('then');
      this.appendStatementInput('ELSE').appendField('else');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Check the live distance sensor reading on the controller. Thresholds use millimetres; requires an ultrasonic sensor on the selected port.');
    }
  };

  Blockly.Blocks['knex_if_variable'] = {
    init() {
      this.appendDummyInput()
        .appendField('if')
        .appendField(new Blockly.FieldTextInput('value'), 'LEFT')
        .appendField(new Blockly.FieldDropdown([
          ['<', '<'], ['<=', '<='], ['==', '=='],
          ['!=', '!='], ['>=', '>='], ['>', '>']
        ]), 'OPERATOR')
        .appendField(new Blockly.FieldTextInput('10'), 'RIGHT');
      this.appendStatementInput('DO').appendField('then');
      this.appendStatementInput('ELSE').appendField('else');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Compare runtime numeric expressions, including variables, on the controller.');
    }
  };

  Blockly.Blocks['knex_if_boolean'] = {
    init() {
      this.appendDummyInput()
        .appendField('if condition')
        .appendField(new Blockly.FieldTextInput('speed > 20 and distance(1) < 100'), 'CONDITION');
      this.appendStatementInput('DO').appendField('then');
      this.appendStatementInput('ELSE').appendField('else');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Combine runtime comparisons with and, or, not, and parentheses. and binds more tightly than or; controller execution short-circuits.');
    }
  };

  Blockly.Blocks['knex_sensor_value'] = {
    init() {
      this.appendDummyInput()
        .appendField('distance (mm) on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT');
      this.setOutput(true, 'Number');
      this.setColour(195);
      this.setTooltip('Read calibrated ultrasonic distance in millimetres. Requires an ultrasonic sensor on the selected port; this live output block is not supported by the official uploader.');
    }
  };

  Blockly.Blocks['knex_button_value'] = {
    init() {
      this.appendDummyInput()
        .appendField('button pressed on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT');
      this.setOutput(true, 'Number');
      this.setColour(195);
      this.setTooltip('Check whether the push button on the selected port is currently pressed (1) or released (0).');
    }
  };

  Blockly.Blocks['knex_light_value'] = {
    init() {
      this.appendDummyInput()
        .appendField('light')
        .appendField(new Blockly.FieldDropdown([
          ['channel 1', 'light'],
          ['channel 2', 'light2'],
          ['difference', 'lightdiff']
        ]), 'CHANNEL')
        .appendField('(%) on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT');
      this.setOutput(true, 'Number');
      this.setColour(195);
      this.setTooltip('Read calibrated light reflectance percentage (0–100%) from the colour/light sensor on the selected port.');
    }
  };

  Blockly.Blocks['knex_timer_value'] = {
    init() {
      this.appendDummyInput()
        .appendField('elapsed timer (seconds)');
      this.setOutput(true, 'Number');
      this.setColour(195);
      this.setTooltip('Get elapsed controller run time in seconds.');
    }
  };

  Blockly.Blocks['knex_random_value'] = {
    init() {
      this.appendDummyInput()
        .appendField('random number (0 to 1)');
      this.setOutput(true, 'Number');
      this.setColour(195);
      this.setTooltip('Generate a pseudorandom number between 0 and 1.');
    }
  };

  Blockly.Blocks['knex_array_decl'] = {
    init() {
      this.appendDummyInput()
        .appendField('create array')
        .appendField(new Blockly.FieldTextInput('scores'), 'NAME')
        .appendField('of size')
        .appendField(new Blockly.FieldNumber(3, 1, 64, 1), 'SIZE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(330);
      this.setTooltip('Declare a fixed-size array sharing the controller’s scalar variable slots.');
    }
  };

  Blockly.Blocks['knex_array_set'] = {
    init() {
      this.appendDummyInput()
        .appendField('set array')
        .appendField(new Blockly.FieldTextInput('scores'), 'NAME')
        .appendField('at index')
        .appendField(new Blockly.FieldTextInput('0'), 'INDEX')
        .appendField('=')
        .appendField(new Blockly.FieldTextInput('10'), 'VALUE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(330);
      this.setTooltip('Assign a value to an array element at a constant index.');
    }
  };

  Blockly.Blocks['knex_array_get'] = {
    init() {
      this.appendDummyInput()
        .appendField('array')
        .appendField(new Blockly.FieldTextInput('scores'), 'NAME')
        .appendField('[')
        .appendField(new Blockly.FieldTextInput('0'), 'INDEX')
        .appendField(']');
      this.setOutput(true, 'Number');
      this.setColour(330);
      this.setTooltip('Read the value of an array element at a constant index.');
    }
  };

  Blockly.Blocks['knex_array_get_dyn'] = {
    init() {
      this.appendDummyInput()
        .appendField('array')
        .appendField(new Blockly.FieldTextInput('scores'), 'NAME')
        .appendField('[')
        .appendField(new Blockly.FieldTextInput('i'), 'INDEX')
        .appendField(']');
      this.setOutput(true, 'Number');
      this.setColour(330);
      this.setTooltip('Read the value of an array element using a variable index.');
    }
  };

  Blockly.Blocks['knex_switch_case'] = {
    init() {
      this.appendDummyInput()
        .appendField('switch')
        .appendField(new Blockly.FieldTextInput('state'), 'EXPRESSION');
      this.appendDummyInput()
        .appendField('case')
        .appendField(new Blockly.FieldTextInput('1'), 'CASE1');
      this.appendStatementInput('DO1');
      this.appendDummyInput()
        .appendField('case')
        .appendField(new Blockly.FieldTextInput('2'), 'CASE2');
      this.appendStatementInput('DO2');
      this.appendDummyInput()
        .appendField('default');
      this.appendStatementInput('DEFAULT');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Multi-way selection matching KinexBasic Switch / Case / Default.');
    }
  };

  Blockly.Blocks['knex_sensor_led'] = {
    init() {
      this.appendDummyInput()
        .appendField('set colour sensor LED on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT')
        .appendField(new Blockly.FieldDropdown([
          ['ON', 'ON'], ['OFF', 'OFF']
        ]), 'STATE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(300);
      this.setTooltip('Turn the white LED behind the colour sensor on or off for better light measurements.');
    }
  };

  Blockly.Blocks['knex_output_value'] = {
    init() {
      this.appendDummyInput()
        .appendField('set LED output port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '0'], ['2', '1']
        ]), 'OUTPUT')
        .appendField('to')
        .appendField(new Blockly.FieldDropdown([
          ['OFF', 'off'], ['RED', 'red'], ['GREEN', 'green'], ['YELLOW', 'yellow'], ['NOT SET', 'notset']
        ]), 'VALUE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Set the LED connected to output port 1 or 2 to OFF, RED, GREEN, or YELLOW. NOT SET leaves that output unchanged.');
    }
  };

  Blockly.Blocks['knex_beacon'] = {
    init() {
      this.appendDummyInput()
        .appendField('set robot beacon to')
        .appendField(new Blockly.FieldDropdown([
          ['OK / GREEN', 'green'], ['CAUTION / YELLOW', 'yellow'], ['ALERT / RED', 'red'], ['OFF', 'off']
        ]), 'VALUE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(210);
      this.setTooltip('Set both TriLED outputs (1 and 2) simultaneously as a high-visibility status beacon.');
    }
  };

  Blockly.Blocks['knex_sensor_gain'] = {
    init() {
      this.appendDummyInput()
        .appendField('set colour sensor gain on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT')
        .appendField('to')
        .appendField(new Blockly.FieldDropdown([
          ['S0 (4.19)', '0'], ['S1 (16.16)', '1'], ['S2 (60.19)', '2']
        ]), 'GAIN');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(300);
      this.setTooltip('Set the colour sensor photodiode sensitivity.');
    }
  };

  Blockly.Blocks['knex_display_text'] = {
    init() {
      this.appendDummyInput()
        .appendField('display on LCD line')
        .appendField(new Blockly.FieldDropdown([
          ['1', '0'], ['2', '1'], ['3', '2'], ['4', '3']
        ]), 'LINE')
        .appendField(new Blockly.FieldTextInput('Hello'), 'TEXT');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(195);
      this.setTooltip('Display a line of text on the controller LCD. Compile and upload to run LCD output.');
    }
  };

  Blockly.Blocks['knex_display_clear'] = {
    init() {
      this.appendDummyInput().appendField('clear controller LCD');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(195);
      this.setTooltip('Clear all text from the controller LCD. Compile and upload to run LCD output.');
    }
  };

  Blockly.Blocks['knex_play_sound'] = {
    init() {
      this.appendDummyInput()
        .appendField('play sound ID')
        .appendField(new Blockly.FieldNumber(0, 0, 255, 1), 'SOUND_ID')
        .appendField(new Blockly.FieldDropdown([
          ['once', '0'], ['once and wait', '1'], ['loop', '2']
        ]), 'ACTION')
        .appendField('at')
        .appendField(new Blockly.FieldNumber(50, 0, 100, 1), 'VOLUME')
        .appendField('% volume');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Play a sound asset by its zero-based ID. The simulator logs this action; physical playback requires a compiler-generated program with a sound asset.');
    }
  };

  Blockly.Blocks['knex_stop_sound'] = {
    init() {
      this.appendDummyInput().appendField('stop sound');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Stop sound playback. The simulator logs this action; physical playback control requires a compiler-generated program.');
    }
  };

  Blockly.Blocks['knex_play_synth'] = {
    init() {
      const input = this.appendDummyInput()
        .appendField('play sound effect')
        .appendField(new Blockly.FieldDropdown([
          ['🦁 Lion Roar', 'lion_roar'],
          ['🚀 Jump', 'jump'],
          ['⚡ Laser', 'laser'],
          ['🪙 Coin', 'coin'],
          ['🚨 Alarm', 'alarm'],
          ['📢 Siren', 'siren'],
          ['🤖 Robot Chirp', 'robot_chirp'],
          ['⭐ Power Up', 'powerup'],
          ['💥 Explosion', 'explosion']
        ]), 'EFFECT')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      appendAuditionButton(input, Blockly);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip("Synthesize and play an 8-bit retro sound effect or the lion mascot roar.");
    }
  };

  Blockly.Blocks['knex_play_note'] = {
    init() {
      const input = this.appendDummyInput()
        .appendField('play note')
        .appendField(new Blockly.FieldDropdown([
          ['C4 (261 Hz)', 'C4'],
          ['D4 (294 Hz)', 'D4'],
          ['E4 (329 Hz)', 'E4'],
          ['F4 (349 Hz)', 'F4'],
          ['G4 (392 Hz)', 'G4'],
          ['A4 (440 Hz)', 'A4'],
          ['B4 (494 Hz)', 'B4'],
          ['C5 (523 Hz)', 'C5'],
          ['D5 (587 Hz)', 'D5'],
          ['E5 (659 Hz)', 'E5'],
          ['F5 (698 Hz)', 'F5'],
          ['G5 (784 Hz)', 'G5'],
          ['Rest (Silent)', 'REST']
        ]), 'NOTE')
        .appendField('for')
        .appendField(new Blockly.FieldNumber(0.5, 0.05, 10, 0.05), 'DURATION')
        .appendField('sec')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      appendAuditionButton(input, Blockly);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Play a musical note for a given duration in seconds.');
    }
  };

  Blockly.Blocks['knex_tone'] = {
    init() {
      const input = this.appendDummyInput()
        .appendField('play tone')
        .appendField(new Blockly.FieldNumber(440, 20, 20000, 1), 'FREQ')
        .appendField('Hz for')
        .appendField(new Blockly.FieldNumber(0.5, 0.05, 10, 0.05), 'DURATION')
        .appendField('sec')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      appendAuditionButton(input, Blockly);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Generate and play an exact audio frequency tone in Hz.');
    }
  };

  Blockly.Blocks['knex_play_melody'] = {
    init() {
      const input = this.appendDummyInput()
        .appendField('play melody')
        .appendField(new Blockly.FieldDropdown([
          ['🦁 Lion Fanfare', 'lion_fanfare'],
          ['🦁 Lion Roar', 'lion_roar'],
          ['🎺 Fanfare', 'fanfare'],
          ['⚔️ Star Wars', 'star_wars'],
          ['🎖️ Imperial March', 'imperial_march'],
          ['🕹️ Tetris Theme', 'tetris'],
          ['🍄 Super Mario', 'mario'],
          ['🟡 Pacman', 'pacman'],
          ['🎼 Beethoven (Ode to Joy)', 'beethoven'],
          ['🚨 Siren', 'siren'],
          ['🎺 Charge', 'charge'],
          ['🐱 Oiia Cat', 'oiia_oiia'],
          ['🗡️ Zelda Secret', 'zelda_secret'],
          ['💀 Megalovania', 'megalovania'],
          ['🕵️ Pink Panther', 'pink_panther'],
          ['🎂 Happy Birthday', 'happy_birthday'],
          ['🐸 Axel F', 'axel_f']
        ]), 'MELODY')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      appendAuditionButton(input, Blockly);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Play a popular educational melody or celebration fanfare.');
    }
  };

  Blockly.Blocks['knex_synth_custom'] = {
    init() {
      const input = this.appendDummyInput()
        .appendField('synth wave')
        .appendField(new Blockly.FieldDropdown([
          ['square', 'square'],
          ['sawtooth', 'sawtooth'],
          ['triangle', 'triangle'],
          ['sine', 'sine'],
          ['noise', 'noise']
        ]), 'WAVEFORM')
        .appendField('from')
        .appendField(new Blockly.FieldNumber(150, 20, 10000, 1), 'START_FREQ')
        .appendField('to')
        .appendField(new Blockly.FieldNumber(600, 20, 10000, 1), 'END_FREQ')
        .appendField('Hz for')
        .appendField(new Blockly.FieldNumber(0.25, 0.05, 5, 0.05), 'DURATION')
        .appendField('sec')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      appendAuditionButton(input, Blockly);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Synthesize a custom procedural sound effect with frequency sweep.');
    }
  };

  Blockly.Blocks['knex_thread_def'] = {
    init() {
      this.appendDummyInput()
        .appendField('thread')
        .appendField(new Blockly.FieldTextInput('thread_1'), 'NAME');
      this.appendStatementInput('DO');
      this.setColour(45);
      this.setTooltip('A concurrent background thread running in parallel on the controller.');
    }
  };

  Blockly.Blocks['knex_stop_thread'] = {
    init() {
      this.appendDummyInput().appendField('stop current thread');
      this.setPreviousStatement(true);
      this.setColour(45);
      this.setTooltip('Terminate execution of this background thread.');
    }
  };

  Blockly.Blocks['knex_stop_all_threads'] = {
    init() {
      this.appendDummyInput().appendField('stop all threads');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(45);
      this.setTooltip('Halt all active threads across the entire controller.');
    }
  };

  Blockly.Blocks['knex_thread_join'] = {
    init() {
      this.appendDummyInput()
        .appendField('wait for thread')
        .appendField(new Blockly.FieldTextInput('thread_1'), 'NAME');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(45);
      this.setTooltip('Pause execution until the specified background thread completes.');
    }
  };

  Blockly.Blocks['knex_loop_forever'] = {
    init() {
      this.appendDummyInput().appendField('loop forever');
      this.appendStatementInput('DO');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
      this.setTooltip('Repeat the enclosed commands continuously.');
    }
  };

  Blockly.Blocks['knex_loop_break'] = {
    init() {
      this.appendDummyInput().appendField('break out of loop');
      this.setPreviousStatement(true);
      this.setColour(120);
      this.setTooltip('Exit the current loop immediately.');
    }
  };

  Blockly.Blocks['knex_loop_continue'] = {
    init() {
      this.appendDummyInput().appendField('continue next loop iteration');
      this.setPreviousStatement(true);
      this.setColour(120);
      this.setTooltip('Skip to the next iteration of the current loop.');
    }
  };

  Blockly.Blocks['knex_display_image'] = {
    init() {
      this.appendDummyInput()
        .appendField('display LCD image frame')
        .appendField(new Blockly.FieldNumber(0, 0, 31, 1), 'IMAGE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(195);
      this.setTooltip('Display a 128x64 bitmap graphic frame on the controller LCD.');
    }
  };

  Blockly.Blocks['knex_image_bank'] = {
    init() {
      this.appendDummyInput()
        .appendField('load LCD image bank')
        .appendField(new Blockly.FieldDropdown([
          ['robot_eyes', 'robot_eyes'],
          ['dashboard', 'dashboard'],
          ['radar', 'radar'],
          ['lion', 'lion'],
          ['cat', 'cat'],
          ['oiia', 'oiia'],
          ['timer', 'timer'],
          ['reaction', 'reaction']
        ]), 'PRESET');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(195);
      this.setTooltip('Load a named procedural sprite/animation bank into LCD memory.');
    }
  };

  Blockly.Blocks['knex_wait_until'] = {
    init() {
      this.appendDummyInput()
        .appendField('wait until')
        .appendField(new Blockly.FieldTextInput('button(1) == 1'), 'CONDITION')
        .appendField('timeout (s)')
        .appendField(new Blockly.FieldTextInput(''), 'TIMEOUT');
      this.appendStatementInput('ELSE')
        .setCheck(null)
        .appendField('on timeout do');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(120);
      this.setTooltip('Wait until a sensor or variable condition becomes true, with optional timeout.');
    }
  };

  Blockly.Blocks['knex_sound_output'] = {
    init() {
      this.appendDummyInput()
        .appendField('output sound index')
        .appendField(new Blockly.FieldNumber(0, 0, 255, 1), 'SOUND_INDEX')
        .appendField('action')
        .appendField(new Blockly.FieldDropdown([
          ['play once', '0'], ['play once & wait', '1'], ['repeat', '2'], ['stop sound', '3']
        ]), 'ACTION')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Play or stop a sound in the ISD2130 sound flash area.');
    }
  };

  Blockly.Blocks['knex_audio_cue'] = {
    init() {
      const input = this.appendDummyInput()
        .appendField('cue audio')
        .appendField(new Blockly.FieldDropdown([
          ['ready (chime)', 'ready'],
          ['obstacle (alert)', 'obstacle'],
          ['warning (alert)', 'warning'],
          ['error (stall)', 'error'],
          ['success (fanfare)', 'success'],
          ['scan (sonar)', 'scan'],
          ['click (tick)', 'click'],
          ['low battery (warning)', 'low_battery']
        ]), 'CUE')
        .appendField('mode')
        .appendField(new Blockly.FieldDropdown([
          ['wait until finished', 'TRUE'],
          ['nowait (background)', 'FALSE']
        ]), 'WAIT')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      appendAuditionButton(input, Blockly);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Play an autonomous acoustic telemetry sound cue on the controller speaker.');
    }
  };

  Blockly.Blocks['knex_voice_say'] = {
    init() {
      const input = this.appendDummyInput()
        .appendField('say voice')
        .appendField(new Blockly.FieldDropdown([
          ['ready', 'ready'],
          ['go', 'go'],
          ['obstacle', 'obstacle'],
          ['warning', 'warning'],
          ['stop', 'stop'],
          ['error', 'error'],
          ['complete', 'complete']
        ]), 'PROMPT')
        .appendField('mode')
        .appendField(new Blockly.FieldDropdown([
          ['wait until finished', 'TRUE'],
          ['nowait (background)', 'FALSE']
        ]), 'WAIT')
        .appendField('volume')
        .appendField(new Blockly.FieldNumber(100, 0, 100, 1), 'VOLUME')
        .appendField('%');
      appendAuditionButton(input, Blockly);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(285);
      this.setTooltip('Speak a procedural robotic formant voice cue on the controller speaker.');
    }
  };

  Blockly.Blocks['knex_drivetrain_config'] = {
    init() {
      this.appendDummyInput()
        .appendField('configure drivetrain left')
        .appendField(new Blockly.FieldDropdown([['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D']]), 'LEFT')
        .appendField('right')
        .appendField(new Blockly.FieldDropdown([['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D']]), 'RIGHT')
        .appendField('wheel dia (mm)')
        .appendField(new Blockly.FieldTextInput('54'), 'WHEEL_DIAMETER')
        .appendField('track width (mm)')
        .appendField(new Blockly.FieldTextInput('135'), 'TRACK_WIDTH');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(180);
      this.setTooltip('Configures robot kinematic geometry for drive and turn blocks.');
    }
  };

  Blockly.Blocks['knex_drive_distance'] = {
    init() {
      this.appendDummyInput()
        .appendField('drive')
        .appendField(new Blockly.FieldDropdown([
          ['forward', 'forward'], ['reverse', 'reverse']
        ]), 'DIRECTION')
        .appendField(new Blockly.FieldNumber(20, 0, 1000, 0.1), 'DISTANCE')
        .appendField(new Blockly.FieldDropdown([
          ['cm', 'cm'], ['mm', 'mm'], ['inches', 'inches']
        ]), 'UNIT')
        .appendField('at speed')
        .appendField(new Blockly.FieldNumber(40, 1, 100, 1), 'SPEED')
        .appendField('%');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(230);
      this.setTooltip('Drive robot forward or reverse for a calibrated distance using motors A and B.');
    }
  };

  Blockly.Blocks['knex_turn_degrees'] = {
    init() {
      this.appendDummyInput()
        .appendField('turn')
        .appendField(new Blockly.FieldDropdown([
          ['right', 'right'], ['left', 'left']
        ]), 'DIRECTION')
        .appendField(new Blockly.FieldNumber(90, 0, 3600, 1), 'DEGREES')
        .appendField('degrees at speed')
        .appendField(new Blockly.FieldNumber(35, 1, 100, 1), 'SPEED')
        .appendField('%');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(230);
      this.setTooltip('Spin turn robot in-place for a calibrated angle using differential steering.');
    }
  };

  Blockly.Blocks['knex_navigate_waypoint'] = {
    init() {
      this.appendDummyInput()
        .appendField('navigate to X')
        .appendField(new Blockly.FieldNumber(50, -10000, 10000, 1), 'X')
        .appendField('Y')
        .appendField(new Blockly.FieldNumber(30, -10000, 10000, 1), 'Y')
        .appendField('cm at speed')
        .appendField(new Blockly.FieldNumber(40, 1, 100, 1), 'SPEED')
        .appendField('%');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(230);
      this.setTooltip('Navigate to target coordinate (X, Y) in centimeters using differential drive kinematics.');
    }
  };

  Blockly.Blocks['knex_optical_tare'] = {
    init() {
      this.appendDummyInput()
        .appendField('tare')
        .appendField(new Blockly.FieldDropdown([
          ['light 1', 'light'],
          ['light 2', 'light2'],
          ['light difference', 'lightdiff']
        ]), 'CHANNEL')
        .appendField('on port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT')
        .appendField('into')
        .appendField(new Blockly.FieldTextInput('baseline'), 'VAR')
        .appendField(new Blockly.FieldDropdown([
          ['LED ON', 'ON'], ['LED OFF', 'OFF']
        ]), 'LED')
        .appendField('(100ms)');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(300);
      this.setTooltip('Stabilize the optical sensor LED for 100 ms and capture the ambient reflectance baseline into a variable.');
    }
  };

  Blockly.Blocks['knex_follow_line_diff'] = {
    init() {
      this.appendDummyInput()
        .appendField('follow line (diff) port')
        .appendField(new Blockly.FieldDropdown([
          ['1', '1'], ['2', '2'], ['3', '3'],
          ['4', '4'], ['5', '5'], ['6', '6']
        ]), 'PORT')
        .appendField('margin')
        .appendField(new Blockly.FieldNumber(15, 1, 80, 1), 'MARGIN')
        .appendField('% speed')
        .appendField(new Blockly.FieldNumber(40, 10, 100, 1), 'SPEED')
        .appendField('% turn')
        .appendField(new Blockly.FieldNumber(15, 5, 90, 1), 'TURN_SPEED')
        .appendField('% max')
        .appendField(new Blockly.FieldNumber(20, 1, 100, 1), 'MAX_ITERATIONS');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(230);
      this.setTooltip('Ambient-immune line follower: tares lightdiff() at startup and steers using dual-phototransistor difference.');
    }
  };
  }

  if (typeof root !== 'undefined' && root.Blockly) {
    registerBlocks(root.Blockly);
  }

  const api = { registerBlocks };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.KnexBlocks = api;
  }
})(typeof globalThis === 'undefined' ? window : globalThis);
