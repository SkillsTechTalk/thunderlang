// The delivery rule as a pilot: node tools/pilot/pilot.mjs examples/adoption/move-a-rule
import { deliveryFee } from './deliveryOld.ts';

export const app = 'Delivery (made up)', rule = 'delivery rule.thunder';
export const old = ({ cents, member }) => ({ fee: deliveryFee(cents, member) });
export const ask = ({ rule: r, runtime: T }) => ({ cents, member }) => ({ fee: Math.round(Number(T.show(r.delivery_fee(T.money(`${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`), member)).replace('$', '')) * 100) });

const c = (id, why, cents, member, fee) => ({ id, why, input: { cents, member }, expected: { fee } });
export const cases = [
  c('just below fifty dollars', 'below the limit', 4999, false, 495),
  c('fifty dollars', 'at the limit', 5000, false, 0),
  c('a member with nothing', 'members never pay', 0, true, 0),
  c('nothing in the order', 'zero', 0, false, 495),
];
export const thunder = ({ cents, member }, { fee }) => [`Expect delivery fee with $${(cents / 100).toFixed(2)} and ${member ? 'yes' : 'no'} to be $${(fee / 100).toFixed(2)}`];
export const random = (pick) => ({ cents: pick.whole(0, 10000), member: pick.one([true, false]) });
export const smaller = ({ cents, member }) => (cents > 5000 ? [{ cents: 5000, member }] : []);
export const defect = { find: 'at least $50', replace: 'more than $50', why: 'fifty dollars exactly is charged' };
export const harmless = { find: 'member or total is at least $50', replace: 'total is at least $50 or member', why: 'the two sides of "or" swapped' };
