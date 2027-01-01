'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { DANGEROUS_SCHEMES, isDangerousUrl } = require('../utils/urlSafety');
const { isBlockedMetadataIp } = require('../utils/ssrfGuard');

test('fuzz: isDangerousUrl never throws on arbitrary strings and always blocks obfuscated dangerous schemes', () => {
  fc.assert(
    fc.property(fc.string(), (input) => {
      const result = isDangerousUrl(input);
      assert.strictEqual(typeof result, 'boolean');
    }),
    { numRuns: 300 }
  );

  fc.assert(
    fc.property(
      fc.constantFrom(...DANGEROUS_SCHEMES),
      fc.string({ unit: fc.constantFrom(' ', '\t', '\n', '\r', '\x00', '\x01'), maxLength: 6 }),
      fc.string({ maxLength: 40 }),
      (scheme, prefix, payload) => {
        const mixedCase = scheme
          .split('')
          .map((ch, idx) => (idx % 2 === 0 ? ch.toUpperCase() : ch))
          .join('');
        assert.strictEqual(isDangerousUrl(`${prefix}${mixedCase}:${payload}`), true);
      }
    ),
    { numRuns: 200 }
  );
});

test('fuzz: isBlockedMetadataIp never throws and always blocks IPv4 link-local and IPv4-mapped metadata ranges', () => {
  fc.assert(
    fc.property(fc.string(), (input) => {
      const result = isBlockedMetadataIp(input);
      assert.strictEqual(typeof result, 'boolean');
    }),
    { numRuns: 300 }
  );

  fc.assert(
    fc.property(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), (c, d) => {
      assert.strictEqual(isBlockedMetadataIp(`169.254.${c}.${d}`), true);
      assert.strictEqual(isBlockedMetadataIp(`::ffff:169.254.${c}.${d}`), true);
    }),
    { numRuns: 150 }
  );
});
