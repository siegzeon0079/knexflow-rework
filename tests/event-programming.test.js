const assert = require('node:assert/strict');
const test = require('node:test');
const TextProgramming = require('../js/text-programming.js');

test('parses when started into main command sequence', () => {
  const source = [
    'when started:',
    '    motor A forward 50',
    '    wait 0.5',
    '    stop all'
  ].join('\n');

  const xml = TextProgramming.compileToXml(source);
  assert.ok(xml.includes('<block type="knex_start"'), 'XML should contain knex_start');
  assert.ok(xml.includes('<field name="MOTOR">A</field>'), 'XML should contain motor A');
  assert.ok(xml.includes('<field name="SPEED">50</field>'), 'XML should contain speed 50');
});

test('parses when button pressed and released into background event threads', () => {
  const source = [
    'when started:',
    '    motor A forward 40',
    'when button(1) pressed:',
    '    stop all',
    'when button(2) released:',
    '    motor A forward 20'
  ].join('\n');

  const xml = TextProgramming.compileToXml(source);
  assert.ok(xml.includes('knex_thread_def'), 'XML should contain thread definitions');
  assert.ok(xml.includes('knex_loop_forever'), 'XML should contain loop forever');
  assert.ok(xml.includes('button(1) == 1'), 'XML should contain button 1 pressed condition');
  assert.ok(xml.includes('button(2) == 0'), 'XML should contain button 2 released condition');
});

test('parses when distance interrupts with threshold comparisons', () => {
  const source = [
    'when distance(2) < 150:',
    '    stop all',
    'when distance(2) > 300:',
    '    motor A forward 60'
  ].join('\n');

  const xml = TextProgramming.compileToXml(source);
  assert.ok(xml.includes('knex_thread_def'), 'XML should contain thread definitions');
  assert.ok(xml.includes('knex_if_sensor_distance'), 'XML should contain distance sensor condition');
  assert.ok(xml.includes('<field name="PORT">2</field>'), 'XML should contain distance port 2');
  assert.ok(xml.includes('<field name="THRESHOLD">150</field>'), 'XML should contain threshold 150');
});

test('parses when timer and every periodic recurring events', () => {
  const source = [
    'when timer > 4.5:',
    '    stop all',
    'every 1.0 seconds:',
    '    wait 0.2'
  ].join('\n');

  const xml = TextProgramming.compileToXml(source);
  assert.ok(xml.includes('knex_thread_def'), 'XML should contain thread definitions');
  assert.ok(xml.includes('knex_stop_thread'), 'XML should contain stop thread');
  assert.ok(xml.includes('<field name="SECONDS">4.5</field>'), 'XML should contain wait 4.5');
  assert.ok(xml.includes('<field name="SECONDS">1</field>'), 'XML should contain wait 1');
});

test('parses BASIC-style block terminators for event handlers', () => {
  const source = [
    'When Started',
    '    motor A forward 50',
    'EndWhen',
    '',
    'When Button(1) Pressed',
    '    stop all',
    'EndWhen',
    '',
    'When Distance(2) < 180',
    '    stop all',
    'EndWhen',
    '',
    'When Timer > 3.0',
    '    stop all',
    'EndWhen',
    '',
    'Every 2.0 Seconds',
    '    wait 0.1',
    'EndEvery'
  ].join('\n');

  const xml = TextProgramming.compileToXml(source);
  assert.ok(xml.includes('<block type="knex_start"'), 'XML should contain knex_start');
  assert.ok(xml.includes('knex_thread_def'), 'XML should contain thread definitions');
  assert.ok(xml.includes('button(1) == 1'), 'XML should contain button condition');
});

