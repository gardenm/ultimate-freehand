const REGULAR_SHIPPING = 899;
const EXPRESS_SHIPPING = 1599;
const REMOTE_SURCHARGE = 600;
const FREE_SHIPPING_MINIMUM = 7500;

export function quote({ subtotal, zone = 'local', express = false, member = false, coupon } = {}) {
  if (!Number.isSafeInteger(subtotal) || subtotal < 0) throw new RangeError('Invalid subtotal');
  if (zone === 'blocked') return { available: false, reason: 'zone' };
  if (zone !== 'local' && zone !== 'remote') throw new RangeError('Invalid zone');
  let discount = 0;
  if (coupon === 'SAVE10' && subtotal >= 3000) discount = Math.floor(subtotal / 10);
  if (coupon === 'MEMBER15' && member) discount = Math.min(1500, Math.floor(subtotal * 0.15));
  const net = subtotal - discount;
  let shipping = express ? EXPRESS_SHIPPING : REGULAR_SHIPPING;
  if (!express && zone === 'local' && net >= FREE_SHIPPING_MINIMUM) shipping = 0;
  if (zone === 'remote') shipping += REMOTE_SURCHARGE;
  return { available: true, discount, shipping, total: net + shipping };
}
