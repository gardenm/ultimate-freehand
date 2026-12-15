import test from 'node:test';
import assert from 'node:assert/strict';
import { quote } from './quote.mjs';

// Each row names an example and supplies its input and [discount, shipping, total].
function checkQuotes(cases) {
  for (const [name, input, [discount, shipping, total]] of cases) {
    assert.deepEqual(quote(input), { available: true, discount, shipping, total }, name);
  }
}

test('local standard shipping and its threshold', () => {
  checkQuotes([
    ['empty', { subtotal: 0 }, [0, 899, 899]],
    ['basic order', { subtotal: 1499 }, [0, 899, 2398]],
    ['below shipping threshold', { subtotal: 7499 }, [0, 899, 8398]],
    ['at shipping threshold', { subtotal: 7500 }, [0, 0, 7500]],
    ['above threshold', { subtotal: 7501 }, [0, 0, 7501]],
    ['large local order', { subtotal: 15000 }, [0, 0, 15000]],
  ]);
});

test('express and remote shipping do not qualify for free shipping', () => {
  checkQuotes([
    ['local express', { subtotal: 15000, express: true }, [0, 1599, 16599]],
    ['small local express', { subtotal: 3000, express: true }, [0, 1599, 4599]],
    ['remote standard', { subtotal: 9000, zone: 'remote' }, [0, 1499, 10499]],
    ['small remote standard', { subtotal: 3000, zone: 'remote' }, [0, 1499, 4499]],
    ['remote express', { subtotal: 9000, zone: 'remote', express: true }, [0, 2199, 11199]],
  ]);
});

test('SAVE10 minimum and rounding', () => {
  checkQuotes([
    ['too small for SAVE10', { subtotal: 2999, coupon: 'SAVE10' }, [0, 899, 3898]],
    ['exact SAVE10 minimum', { subtotal: 3000, coupon: 'SAVE10' }, [300, 899, 3599]],
    ['round SAVE10 down', { subtotal: 3019, coupon: 'SAVE10' }, [301, 899, 3617]],
  ]);
});

test('SAVE10 shipping uses the discounted subtotal and zone', () => {
  checkQuotes([
    ['discount drops order below threshold', { subtotal: 7500, coupon: 'SAVE10' }, [750, 899, 7649]],
    ['discounted subtotal exactly at free shipping', { subtotal: 8333, coupon: 'SAVE10' }, [833, 0, 7500]],
    ['discounted subtotal one below free shipping', { subtotal: 8332, coupon: 'SAVE10' }, [833, 899, 8398]],
    ['remote SAVE10', { subtotal: 4000, zone: 'remote', coupon: 'SAVE10' }, [400, 1499, 5099]],
  ]);
});

test('discounts require a recognized coupon and eligibility', () => {
  checkQuotes([
    ['unrecognized coupon', { subtotal: 4000, coupon: 'SAVE20' }, [0, 899, 4899]],
    ['empty coupon', { subtotal: 4000, coupon: '' }, [0, 899, 4899]],
    ['member coupon rejected for nonmember', { subtotal: 4000, coupon: 'MEMBER15' }, [0, 899, 4899]],
    ['membership alone no discount', { subtotal: 4000, member: true }, [0, 899, 4899]],
  ]);
});

test('MEMBER15 rounding, cap, and express shipping', () => {
  checkQuotes([
    ['member coupon rounded down', { subtotal: 4006, member: true, coupon: 'MEMBER15' }, [600, 899, 4305]],
    ['member coupon hits cap', { subtotal: 10000, member: true, coupon: 'MEMBER15' }, [1500, 0, 8500]],
    ['member coupon capped above limit', { subtotal: 20000, member: true, coupon: 'MEMBER15' }, [1500, 0, 18500]],
    ['member express', { subtotal: 4000, member: true, coupon: 'MEMBER15', express: true }, [600, 1599, 4999]],
  ]);
});

test('invalid subtotals and unknown zones throw RangeError', () => {
  for (const [name, input] of [
    ['negative', { subtotal: -1 }],
    ['fractional', { subtotal: 100.5 }],
    ['string amount', { subtotal: '100' }],
    ['missing subtotal', {}],
    ['unknown zone', { subtotal: 100, zone: 'mars' }],
  ]) {
    assert.throws(() => quote(input), RangeError, name);
  }
});

test('blocked zone', () => {
  assert.deepEqual(quote({ subtotal: 7500, zone: 'blocked' }), { available: false, reason: 'zone' });
});
