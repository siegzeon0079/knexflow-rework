const test = require('node:test');
const assert = require('node:assert/strict');

const irMod = require('../js/bytecode-ir.js');

test('KnexBytecodeIr.parseXmlTree parses valid XML and rejects DTD/mismatched tags', () => {
  const root = irMod.parseXmlTree('<xml><block type="knex_wait"><field name="SECONDS">2</field></block></xml>');
  assert.equal(root.tag, 'xml');
  const blocks = Array.from(irMod.iterBlocks(root));
  assert.equal(blocks.length, 1);
  assert.equal(irMod.fieldValue(blocks[0], 'SECONDS', '1'), '2');

  assert.throws(() => irMod.parseXmlTree('<!DOCTYPE xml><xml/>'), /DTD/);
  assert.throws(() => irMod.parseXmlTree('<xml><block></xml>'), /mismatched/);
});

test('KnexBytecodeIr.assembleIR resolves forward and backward labels in 2 passes', () => {
  const ir = new irMod.ProgramIR('IR Test');
  const startLbl = ir.addLabel('start');
  const endLbl = new irMod.Label('end');

  ir.addInstruction(new irMod.Instruction(irMod.Opcode.THREAD_START, 0));
  ir.addInstruction(new irMod.Instruction(irMod.Opcode.NOP, 1, [], endLbl));
  ir.addInstruction(new irMod.Instruction(irMod.Opcode.WAIT, 2, [[0x07, 0x3F, 0x80, 0x00, 0x00, 0x10]], startLbl));
  ir.addLabel(endLbl);
  ir.addInstruction(new irMod.Instruction(irMod.Opcode.STOP_THREAD, 3));

  const { code, labelAddresses } = irMod.assembleIR(ir, irMod.PROGRAM_HEADER_LENGTH);
  assert.equal(labelAddresses.get('start'), 136);
  assert.ok(labelAddresses.get('end') > 136);
  // NOP with gotoTarget sets GOTO_FLAG (0x80 | 0x07 = 0x87)
  assert.equal(code[3], 0x87);
  // Jump target address at bytes 6..7 equals labelAddresses.get('end')
  const encodedEnd = (code[6] << 8) | code[7];
  assert.equal(encodedEnd, labelAddresses.get('end'));
});

test('KnexBytecodeIr.compileExpression compiles RPN arithmetic, sensors, and constant-folded math', () => {
  const rpnConst = irMod.compileExpression('sqrt(16) + 2', 'Expr');
  assert.equal(rpnConst[rpnConst.length - 1], 0x10);

  const sensors = new Map();
  const rpnSensor = irMod.compileExpression('distance(1) * 2', 'Dist', null, null, { x: 5 }, sensors);
  assert.equal(sensors.get(1), 1);
  assert.deepEqual(rpnSensor.slice(0, 2), [0x08, 0x00]);
  assert.equal(rpnSensor[rpnSensor.length - 1], 0x10);

  const rpnVar = irMod.compileExpression('x + 1', 'VarExpr', null, null, { x: 5 }, sensors);
  assert.deepEqual(rpnVar.slice(0, 2), [0x06, 5]);
});

test('KnexBytecodeIr.parseCondition builds AST for compound and/or/not comparisons', () => {
  const ast = irMod.parseCondition('not (distance(1) < 20 and button(2) == 1)');
  assert.equal(ast.type, 'not');
  assert.equal(ast.child.type, 'and');
  assert.equal(ast.child.children.length, 2);
  assert.deepEqual(ast.child.children[0], { type: 'compare', left: 'distance(1)', op: '<', right: '20' });
});
