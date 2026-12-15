import test from 'node:test';
import assert from 'node:assert/strict';
import { quote } from './quote.mjs';

test('empty', () => {
  const result = quote({"subtotal": 0});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 899);
});

test('basic order', () => {
  const result = quote({"subtotal": 1499});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 2398);
});

test('below shipping threshold', () => {
  const result = quote({"subtotal": 7499});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 8398);
});

test('at shipping threshold', () => {
  const result = quote({"subtotal": 7500});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 0);
  assert.equal(result.total, 7500);
});

test('above threshold', () => {
  const result = quote({"subtotal": 7501});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 0);
  assert.equal(result.total, 7501);
});

test('large local order', () => {
  const result = quote({"subtotal": 15000});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 0);
  assert.equal(result.total, 15000);
});

test('local express', () => {
  const result = quote({"subtotal": 15000, "express": true});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 1599);
  assert.equal(result.total, 16599);
});

test('small local express', () => {
  const result = quote({"subtotal": 3000, "express": true});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 1599);
  assert.equal(result.total, 4599);
});

test('remote standard', () => {
  const result = quote({"subtotal": 9000, "zone": "remote"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 1499);
  assert.equal(result.total, 10499);
});

test('small remote standard', () => {
  const result = quote({"subtotal": 3000, "zone": "remote"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 1499);
  assert.equal(result.total, 4499);
});

test('remote express', () => {
  const result = quote({"subtotal": 9000, "zone": "remote", "express": true});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 2199);
  assert.equal(result.total, 11199);
});

test('too small for SAVE10', () => {
  const result = quote({"subtotal": 2999, "coupon": "SAVE10"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 3898);
});

test('exact SAVE10 minimum', () => {
  const result = quote({"subtotal": 3000, "coupon": "SAVE10"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 300);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 3599);
});

test('round SAVE10 down', () => {
  const result = quote({"subtotal": 3019, "coupon": "SAVE10"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 301);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 3617);
});

test('discount drops order below threshold', () => {
  const result = quote({"subtotal": 7500, "coupon": "SAVE10"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 750);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 7649);
});

test('discounted subtotal exactly at free shipping', () => {
  const result = quote({"subtotal": 8333, "coupon": "SAVE10"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 833);
  assert.equal(result.shipping, 0);
  assert.equal(result.total, 7500);
});

test('discounted subtotal one below free shipping', () => {
  const result = quote({"subtotal": 8332, "coupon": "SAVE10"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 833);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 8398);
});

test('remote SAVE10', () => {
  const result = quote({"subtotal": 4000, "zone": "remote", "coupon": "SAVE10"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 400);
  assert.equal(result.shipping, 1499);
  assert.equal(result.total, 5099);
});

test('unrecognized coupon', () => {
  const result = quote({"subtotal": 4000, "coupon": "SAVE20"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 4899);
});

test('empty coupon', () => {
  const result = quote({"subtotal": 4000, "coupon": ""});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 4899);
});

test('member coupon rejected for nonmember', () => {
  const result = quote({"subtotal": 4000, "coupon": "MEMBER15"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 4899);
});

test('membership alone no discount', () => {
  const result = quote({"subtotal": 4000, "member": true});
  assert.equal(result.available, true);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 4899);
});

test('member coupon rounded down', () => {
  const result = quote({"subtotal": 4006, "member": true, "coupon": "MEMBER15"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 600);
  assert.equal(result.shipping, 899);
  assert.equal(result.total, 4305);
});

test('member coupon hits cap', () => {
  const result = quote({"subtotal": 10000, "member": true, "coupon": "MEMBER15"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 1500);
  assert.equal(result.shipping, 0);
  assert.equal(result.total, 8500);
});

test('member coupon capped above limit', () => {
  const result = quote({"subtotal": 20000, "member": true, "coupon": "MEMBER15"});
  assert.equal(result.available, true);
  assert.equal(result.discount, 1500);
  assert.equal(result.shipping, 0);
  assert.equal(result.total, 18500);
});

test('member express', () => {
  const result = quote({"subtotal": 4000, "member": true, "coupon": "MEMBER15", "express": true});
  assert.equal(result.available, true);
  assert.equal(result.discount, 600);
  assert.equal(result.shipping, 1599);
  assert.equal(result.total, 4999);
});

test('negative', () => {
  assert.throws(() => quote({"subtotal": -1}), RangeError);
});

test('fractional', () => {
  assert.throws(() => quote({"subtotal": 100.5}), RangeError);
});

test('string amount', () => {
  assert.throws(() => quote({"subtotal": "100"}), RangeError);
});

test('missing subtotal', () => {
  assert.throws(() => quote({}), RangeError);
});

test('unknown zone', () => {
  assert.throws(() => quote({"subtotal": 100, "zone": "mars"}), RangeError);
});

test('blocked zone', () => {
  const result = quote({ subtotal: 7500, zone: 'blocked' });
  assert.deepEqual(result, { available: false, reason: 'zone' });
});
