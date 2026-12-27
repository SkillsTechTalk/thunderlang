// What examples/reservation should answer, worked out here without the compiler, so every target's answer and saved
// files can be checked against it (examples/demos/reservation.mjs, compiler/test/reservation.test.mjs).
//
// A request is ["reserve", key, ...quantities] (one quantity for each item) or ["cancel", key]. The rules:
//   - The first request with a key decides its reply. A later request with that key and the same quantities gets the
//     same reply again, and changes nothing; with other quantities it is a "conflict".
//   - A quantity of 0 or less is "invalid". A request that does not fit what is left of every item is "declined": a hold
//     takes every item or none. Otherwise it is "accepted" and takes its quantities from what is left.
//   - Cancel gives back what an accepted hold took, once. Its reply is "released" for a key whose first reply was
//     "accepted" (also the second time), and "no hold" for any other key.

/** Replays the requests from the opening stock. Each row: [request, reply, stock after it, keys that hold stock]. */
export function replay(opening, requests) {
  const stock = [...opening], first = new Map(), active = new Map(), rows = [];
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  for (const request of requests) {
    const [action, key, ...wanted] = request;
    let reply;
    if (action === 'reserve') {
      if (first.has(key)) reply = same(first.get(key).wanted, wanted) ? first.get(key).reply : 'conflict';
      else {
        if (wanted.some((q) => q <= 0)) reply = 'invalid';
        else if (wanted.some((q, i) => q > stock[i])) reply = 'declined';
        else {
          reply = 'accepted';
          wanted.forEach((q, i) => { stock[i] -= q; });
          active.set(key, wanted);
        }
        first.set(key, { wanted, reply });
      }
    } else if (action === 'cancel') {
      if (active.has(key)) { active.get(key).forEach((q, i) => { stock[i] += q; }); active.delete(key); }
      reply = first.get(key)?.reply === 'accepted' ? 'released' : 'no hold';
    } else throw new Error(`A request is reserve or cancel, not ${action}.`);
    opening.forEach((open, i) => {
      if (stock[i] < 0) throw new Error(`item ${i + 1} went below 0`);
      const held = [...active.values()].reduce((t, q) => t + q[i], 0);
      if (stock[i] + held !== open) throw new Error(`item ${i + 1}: ${stock[i]} left and ${held} held is not ${open}`);
    });
    rows.push([request, reply, [...stock], [...active.keys()].sort()]);
  }
  return rows;
}

/** The phase-21 sequence on one item of 10 units. C and D come "at the same time": `winner` says which is first. */
export function oneItemRequests(winner) {
  const loser = winner === 'C' ? 'D' : 'C';
  return [['reserve', 'A', 4], ['reserve', 'A', 4], ['reserve', 'A', 3], ['reserve', 'B', 7], ['reserve', winner, 4],
    ['reserve', loser, 4], ['reserve', 'E', 2], ['reserve', 'F', 0], ['reserve', 'G', -1]];
}

/** Two items of 10 and 6 units. Y wants 5 and 3, Z wants 3 and 4, and they come "at the same time": `first` is first. */
export function twoItemRequests(first) {
  const want = { Y: [5, 3], Z: [3, 4] }, second = first === 'Y' ? 'Z' : 'Y';
  return [['reserve', 'X', 4, 2], ['reserve', 'X', 4, 2], ['reserve', 'X', 2, 2], ['reserve', 'F', 2, 5],
    ['reserve', first, ...want[first]], ['reserve', second, ...want[second]], ['cancel', first], ['cancel', first],
    ['reserve', first, ...want[first]], ['reserve', second, ...want[second]], ['reserve', 'W', ...want[second]],
    ['cancel', 'W'], ['cancel', 'X'], ['reserve', 'N', 0, 1], ['cancel', 'F']];
}

export const ONE_ITEM = { folder: 'one-item', opening: [10], orders: ['C', 'D'], requests: oneItemRequests };
export const TWO_ITEMS = { folder: 'two-items', opening: [10, 6], orders: ['Y', 'Z'], requests: twoItemRequests };

/** How the program writes one row: "accepted; left 6 and 4; holding X" (one item: "accepted; left 6"). */
export function rowText([, reply, stock, keys], items = stock.length) {
  const left = `${reply}; left ${stock.join(' and ')}`;
  return items === 1 ? left : `${left}; holding ${keys.length ? keys.join(', ') : 'none'}`;
}

/** What the program says when its main part answers the request, as data/requests.json gave it. */
export function saysFor(row) {
  const [[action, key, ...wanted]] = row;
  return row[2].length === 1 ? `${key} asks for ${wanted[0]}: ${rowText(row)}` : `${action} ${key}: ${rowText(row)}`;
}

/** The request as an item of data/requests.json, waiting for its reply. */
export function requestRecord([action, key, ...wanted]) {
  if (wanted.length === 1) return { key, quantity: wanted[0], reply: null };
  return { action, key, first: wanted[0] ?? 0, second: wanted[1] ?? 0, reply: null };
}
