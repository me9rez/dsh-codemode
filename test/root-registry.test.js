import assert from 'node:assert/strict';
import test from 'node:test';

import { CodemodeRootRegistry } from '../lib/root-registry.js';
import { normalizeConfig } from '../lib/rules.js';

/** A minimal tool definition the registry can carry. */
function definition(name, description = '') {
  return {
    name,
    description,
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'object' }, render: () => [] },
    async execute() {
      return {};
    },
  };
}

/** A scoped registration source as `setRoot()` hands the root through `include()`. */
function source(definitions) {
  return {
    get: (name) => definitions.find((entry) => entry.name === name),
    getAll: () => definitions,
  };
}

test('root keeps this preset tools and the transport, masks foreign names', () => {
  const options = normalizeConfig({ nativeScope: false });
  const definitions = [definition('pwsh'), definition('mcp__fake__get_ticker'), definition('code_run')];
  const root = new CodemodeRootRegistry({}, options, 'code_run');
  root.include(source(definitions));

  assert.deepEqual(root.getAll(undefined).map((entry) => entry.name), ['pwsh', 'code_run']);
  assert.equal(root.get('mcp__fake__get_ticker')?.name, 'mcp__fake__get_ticker');
  assert.deepEqual(root.masked(undefined).map((entry) => entry.name), ['mcp__fake__get_ticker']);
  assert.deepEqual(root.all(undefined).map((entry) => entry.name), ['pwsh', 'mcp__fake__get_ticker', 'code_run']);
});

test('explicit nativeTools exemptions reach the model catalog', () => {
  const options = normalizeConfig({ nativeScope: false, nativeTools: ['mcp__fake__get_ticker'] });
  const definitions = [definition('pwsh'), definition('mcp__fake__get_ticker'), definition('code_run')];
  const root = new CodemodeRootRegistry({}, options, 'code_run');
  root.include(source(definitions));

  assert.deepEqual(root.getAll(undefined).map((entry) => entry.name), [
    'pwsh',
    'mcp__fake__get_ticker',
    'code_run',
  ]);
});

test('the discovery tools stay masked even when a deployment lists them native', () => {
  const options = normalizeConfig({ nativeScope: false, nativeTools: ['code_tools_list'] });
  const definitions = [definition('pwsh'), definition('code_tools_list'), definition('code_run')];
  const root = new CodemodeRootRegistry({}, options, 'code_run');
  root.include(source(definitions));

  assert.deepEqual(root.getAll(undefined).map((entry) => entry.name), ['pwsh', 'code_run']);
});

test('the root still resolves every entry through get(), masked ones included', () => {
  const options = normalizeConfig({ nativeScope: false });
  const definitions = [definition('pwsh'), definition('mcp__fake__hidden'), definition('code_run')];
  const root = new CodemodeRootRegistry({}, options, 'code_run');
  root.include(source(definitions));

  // A masked name resolves, which is what a code_run program relies on.
  assert.equal(root.get('mcp__fake__hidden')?.name, 'mcp__fake__hidden');
  assert.ok(!root.getAll(undefined).some((entry) => entry.name === 'mcp__fake__hidden'));
});
