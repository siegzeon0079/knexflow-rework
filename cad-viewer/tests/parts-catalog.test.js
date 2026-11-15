import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KNEX_PARTS_CATALOG,
  KNEX_PARTS_BY_NUMBER,
  KNEX_PARTS_BY_GROUP,
  getPartByNumber,
  searchParts,
} from '../src/knex-parts-data.js';

test('K\'NEX parts catalog loads full database of non-micro parts', () => {
  assert.ok(Array.isArray(KNEX_PARTS_CATALOG));
  assert.ok(KNEX_PARTS_CATALOG.length >= 800, `Expected at least 800 parts, got ${KNEX_PARTS_CATALOG.length}`);
  assert.ok(KNEX_PARTS_BY_NUMBER.size >= 800, `Expected at least 800 indexed part numbers, got ${KNEX_PARTS_BY_NUMBER.size}`);
});

test('getPartByNumber retrieves official parts case-insensitively', () => {
  const clip = getPartByNumber('91440');
  assert.ok(clip, 'Expected part 91440 (Blue clip) to exist');
  assert.match(clip.name, /clip/i);
  assert.equal(clip.colorName, 'Blue');

  const connectorWhite = getPartByNumber('90908');
  assert.ok(connectorWhite, 'Expected part 90908 (White 8-way) to exist');
  assert.match(connectorWhite.name, /connector/i);
  assert.equal(connectorWhite.baseMold, 'c-white');

  const rodYellow = getPartByNumber('90953');
  assert.ok(rodYellow, 'Expected part 90953 to exist');
  assert.equal(rodYellow.group, 'rods');
  assert.equal(rodYellow.baseMold, 'r-yellow');
});

test('searchParts filters by text query and group', () => {
  const blueParts = searchParts('blue');
  assert.ok(blueParts.length > 20, `Expected many blue parts, found ${blueParts.length}`);

  const gearParts = searchParts('', 'gears');
  assert.ok(gearParts.length >= 15, `Expected at least 15 gears, found ${gearParts.length}`);
  for (const g of gearParts) {
    assert.equal(g.group, 'gears');
  }

  const redConnectors = searchParts('red', 'connectors');
  assert.ok(redConnectors.length > 0);
  for (const c of redConnectors) {
    assert.equal(c.group, 'connectors');
  }
});

test('official robotics 79100 part numbers and aliases resolve cleanly', () => {
  const cb = getPartByNumber('791001');
  assert.ok(cb, 'Expected Control Box 791001 to resolve');
  assert.equal(cb.group, 'computer');
  assert.match(cb.name, /Control Box/i);

  const mtr = getPartByNumber('92845');
  assert.ok(mtr, 'Expected Control Motor 92845 to resolve');
  assert.equal(mtr.group, 'motors');

  const skd = getPartByNumber('21841');
  assert.ok(skd, 'Expected Skid plate 21841 to resolve');

  // Test aliases
  assert.equal(getPartByNumber('79100-CB')?.partNumber, '791001');
  assert.equal(getPartByNumber('79100-MTR')?.partNumber, '92845');
  assert.equal(getPartByNumber('79100-CLR')?.partNumber, '791002');
  assert.equal(getPartByNumber('79100-BTN')?.partNumber, '791003');
  assert.equal(getPartByNumber('79100-DST')?.partNumber, '791004');
  assert.equal(getPartByNumber('79100-LED')?.partNumber, '791005');
  assert.equal(getPartByNumber('79100-SKD')?.partNumber, '21841');
  assert.equal(getPartByNumber('79100-AXL')?.partNumber, '91282D');
  assert.equal(getPartByNumber('m-robotics-79100')?.partNumber, '92845');
  assert.equal(getPartByNumber('p-control-box-79100')?.partNumber, '791001');
});
