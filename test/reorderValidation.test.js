const { test } = require('node:test');
const assert = require('node:assert');
const reorderApps = require('../controllers/apps/reorderApps');
const reorderAppCategories = require('../controllers/appCategories/reorderAppCategories');
const reorderBookmarks = require('../controllers/bookmarks/reorderBookmarks');
const reorderCategories = require('../controllers/categories/reorderCategories');

// Guards P6b and strict integer validation: missing, non-array, or coerced
// non-integer payloads must return 400, never 500 or silent 0 coercion.
const cases = [
  ['apps', reorderApps, 'apps'],
  ['appCategories', reorderAppCategories, 'categories'],
  ['bookmarks', reorderBookmarks, 'bookmarks'],
  ['categories', reorderCategories, 'categories'],
];

for (const [label, handler, key] of cases) {
  const run = async (body) => {
    let err;
    let sent = false;
    const res = { status: () => ({ json: () => (sent = true) }) };
    await handler({ body }, res, (e) => (err = e));
    return { err, sent };
  };

  test(`reorder ${label}: missing body returns 400`, async () => {
    const { err, sent } = await run(undefined);
    assert.ok(err, 'expected an error to be passed to next');
    assert.strictEqual(err.statusCode, 400);
    assert.strictEqual(err.message, `${key} must be an array`);
    assert.strictEqual(sent, false);
  });

  test(`reorder ${label}: non-array field returns 400`, async () => {
    const { err, sent } = await run({ [key]: { id: 1, orderId: 1 } });
    assert.ok(err, 'expected an error to be passed to next');
    assert.strictEqual(err.statusCode, 400);
    assert.strictEqual(sent, false);
  });

  test(`reorder ${label}: rejects null, empty string, boolean, and array values`, async () => {
    const badValues = [null, '', '   ', true, false, [], [1], {}, 1.5, NaN];
    for (const bad of badValues) {
      const r1 = await run({ [key]: [{ id: bad, orderId: 1 }] });
      assert.strictEqual(
        r1.err && r1.err.statusCode,
        400,
        `expected 400 for id=${JSON.stringify(bad)}`
      );
      const r2 = await run({ [key]: [{ id: 1, orderId: bad }] });
      assert.strictEqual(
        r2.err && r2.err.statusCode,
        400,
        `expected 400 for orderId=${JSON.stringify(bad)}`
      );
    }
  });
}
