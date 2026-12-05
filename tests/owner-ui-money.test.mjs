import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { ownerJs } from '../src/owner-ui.ts';

test('owner dashboard shows exact paise for large totals and negative fractions', () => {
  const startup = ownerJs.indexOf("window.addEventListener('hashchange'");
  assert.ok(startup > 0);
  const declarations = ownerJs.slice(0, startup);
  const render = expression => runInNewContext(declarations + '\n' + expression);
  assert.equal(render('amount(0)'), '₹0.00');
  assert.equal(render('amount(-1)'), '-₹0.01');
  assert.equal(render('amount(9007199254740991)'), '₹9,00,71,99,25,47,409.91');
  assert.equal(render('amount(9007199254740991n + 2n)'), '₹9,00,71,99,25,47,409.93');
  assert.equal(render('privateAmounts = true; amount(1)'), '••••');
});
