'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const KnexTextProgramming = require('../js/text-programming.js');

const corpusPath = path.join(__dirname, 'fixtures', 'dsl_corpus', 'conformance.json');
const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));

for (const testCase of corpus.cases) {
  test(`DSL Conformance [JS]: ${testCase.id} — ${testCase.description}`, () => {
    const ast = KnexTextProgramming.parse(testCase.source);
    const xml = KnexTextProgramming.toBlocklyXml(ast);
    for (const expectedSub of testCase.expected_xml_substrings) {
      assert.ok(
        xml.includes(expectedSub),
        `Expected XML for "${testCase.id}" to include ${JSON.stringify(expectedSub)}, got:\n${xml}`
      );
    }
  });
}

