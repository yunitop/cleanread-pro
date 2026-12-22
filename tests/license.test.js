'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const License = require('../src/lib/license.js');
const CFG = require('../config.js');

const GUMROAD_KEY = 'ABCDEFGH-12345678-IJKLMNOP-90123456';

function mockFetch(handler) {
  return (url, init) => {
    const calls = mockFetch.calls = mockFetch.calls || [];
    calls.push({ url, init });
    return Promise.resolve(handler(url, init));
  };
}
function jsonResponse(status, data) {
  return { status, text: () => Promise.resolve(JSON.stringify(data)) };
}

test('configure applies CR_CONFIG values and exposes getters', () => {
  License.configure(CFG);
  assert.equal(License.productId, 'o9cr-KBsjSwO3akSBkycPw==');
  assert.equal(License.purchaseUrl, 'https://goodpicklab.gumroad.com/l/cleanread-pro');
  assert.equal(License.freeMdLimit, 5);
  License.configure({ GUMROAD_PRODUCT_ID: 'prod_123', PURCHASE_URL: 'https://goodpicklab.gumroad.com/l/x', FREE_MD_LIMIT: 7 });
  assert.equal(License.productId, 'prod_123');
  assert.equal(License.purchaseUrl, 'https://goodpicklab.gumroad.com/l/x');
  assert.equal(License.freeMdLimit, 7);
  License.configure(CFG);
  assert.equal(License.productId, 'o9cr-KBsjSwO3akSBkycPw==');
  assert.equal(License.purchaseUrl, 'https://goodpicklab.gumroad.com/l/cleanread-pro');
  assert.equal(License.freeMdLimit, 5);
});

test('generateKey is deterministic, formatted and passes parseKey checksum', () => {
  const k1 = License.generateKey('reviewer');
  const k2 = License.generateKey('reviewer');
  assert.equal(k1, k2);
  assert.match(k1, /^CLRD-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}-[0-9A-F]{4}$/);
  const parsed = License.parseKey(k1);
  assert.ok(parsed);
  assert.equal(parsed.key, k1);
  assert.notEqual(License.generateKey('a'), License.generateKey('b'));
  assert.equal(License.generateKey('cleanread-reviewer'), 'CLRD-N3ZH-P25W-AEEC');
});

test('parseKey rejects malformed, wrong-prefix and bad-checksum keys', () => {
  const good = License.generateKey('x');
  assert.ok(License.parseKey(good.toLowerCase()));
  assert.ok(License.parseKey(good.replace(/-/g, '')));
  assert.equal(License.parseKey(''), null);
  assert.equal(License.parseKey('CLRD-AAAA-BBBB-0000'), null);
  assert.equal(License.parseKey(good.slice(0, -1) + (good.endsWith('0') ? '1' : '0')), null, 'checksum');
  assert.equal(License.parseKey('BLUR-' + good.slice(5)), null, 'wrong prefix');
  assert.equal(License.parseKey('CLRD-AAAA-BBBB'), null, 'too short');
  assert.equal(License.parseKey(null), null);
  assert.equal(License.parseKey(good.replace('C', 'I')), null, 'invalid alphabet char');
});

test('normalizeGumroadKey and validateKey accept both key kinds', () => {
  assert.equal(License.normalizeGumroadKey(GUMROAD_KEY.toLowerCase()), GUMROAD_KEY);
  assert.equal(License.normalizeGumroadKey(GUMROAD_KEY.replace(/-/g, '')), GUMROAD_KEY);
  assert.equal(License.normalizeGumroadKey('short'), null);
  assert.equal(License.isGumroadKey(GUMROAD_KEY), true);
  assert.equal(License.isGumroadKey('CLRD-N3ZH-P25W-AEEC'), false);
  assert.equal(License.validateKey(GUMROAD_KEY), true);
  assert.equal(License.validateKey(License.generateKey('y')), true);
  assert.equal(License.validateKey('nope'), false);
});

test('verifyLicense accepts the offline reviewer demo key without any network call', async () => {
  const fetchImpl = () => { throw new Error('network must not be called for demo keys'); };
  const res = await License.verifyLicense('CLRD-N3ZH-P25W-AEEC', { fetchImpl });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'offline');
  assert.equal(res.key, 'CLRD-N3ZH-P25W-AEEC');
  assert.ok(res.verifiedAt);
  assert.equal(res.purchase, null);
});

test('verifyLicense returns invalid for malformed input', async () => {
  const res = await License.verifyLicense('not-a-key', { fetchImpl: mockFetch(() => jsonResponse(200, {})) });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'invalid');
});

test('verifyLicense returns not_configured when no product_id is configured', async () => {
  let called = false;
  const res = await License.verifyLicense(GUMROAD_KEY, { productId: '', fetchImpl: () => { called = true; } });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'not_configured');
  assert.equal(called, false, 'no request sent without a configured product');
});

test('verifyLicense posts to Gumroad and accepts a valid purchase', async () => {
  let seen = null;
  const fetchImpl = (url, init) => {
    seen = { url, init };
    return Promise.resolve(jsonResponse(200, {
      success: true,
      purchase: { email: 'buyer@example.com', product_name: 'CleanRead Pro', created_at: '2026-12-22T01:00:00Z', order_id: 'ord_1', refunded: false, chargebacked: false }
    }));
  };
  const res = await License.verifyLicense(GUMROAD_KEY, { productId: 'prod_abc', fetchImpl });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'gumroad');
  assert.equal(res.key, GUMROAD_KEY);
  assert.equal(res.purchase.email, 'buyer@example.com');
  assert.equal(res.purchase.orderId, 'ord_1');
  assert.equal(seen.url, 'https://api.gumroad.com/v2/licenses/verify');
  assert.equal(seen.init.method, 'POST');
  assert.match(seen.init.headers['Content-Type'], /application\/x-www-form-urlencoded/);
  assert.equal(seen.init.body, 'product_id=prod_abc&license_key=' + encodeURIComponent(GUMROAD_KEY) + '&increment_uses_count=false');
});

test('verifyLicense maps Gumroad failures to invalid / refunded / network', async () => {
  const notFound = await License.verifyLicense(GUMROAD_KEY, { productId: 'p', fetchImpl: () => Promise.resolve(jsonResponse(404, { success: false, message: 'Not found' })) });
  assert.equal(notFound.ok, false);
  assert.equal(notFound.error, 'invalid');

  const refunded = await License.verifyLicense(GUMROAD_KEY, { productId: 'p', fetchImpl: () => Promise.resolve(jsonResponse(200, { success: true, purchase: { refunded: true } })) });
  assert.equal(refunded.ok, false);
  assert.equal(refunded.error, 'refunded');

  const chargeback = await License.verifyLicense(GUMROAD_KEY, { productId: 'p', fetchImpl: () => Promise.resolve(jsonResponse(200, { success: true, purchase: { chargebacked: true } })) });
  assert.equal(chargeback.error, 'refunded');

  const server = await License.verifyLicense(GUMROAD_KEY, { productId: 'p', fetchImpl: () => Promise.resolve(jsonResponse(503, { success: false })) });
  assert.equal(server.ok, false);
  assert.equal(server.error, 'network');

  const thrown = await License.verifyLicense(GUMROAD_KEY, { productId: 'p', fetchImpl: () => Promise.reject(new Error('offline')) });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.error, 'network');

  const badJson = await License.verifyLicense(GUMROAD_KEY, { productId: 'p', fetchImpl: () => Promise.resolve({ status: 200, text: () => Promise.resolve('<html>nope') }) });
  assert.equal(badJson.ok, false);
  assert.equal(badJson.error, 'invalid');
});

test('isPro and licenseFromVerification', async () => {
  assert.equal(License.isPro(null), false);
  assert.equal(License.isPro({}), false);
  assert.equal(License.isPro({ key: 'CLRD-AAAA-BBBB-0000' }), false, 'bad checksum');
  assert.equal(License.isPro({ key: License.generateKey('z'), source: 'offline' }), true);
  assert.equal(License.isPro({ key: GUMROAD_KEY, source: 'gumroad' }), false, 'needs verifiedAt');
  assert.equal(License.isPro({ key: GUMROAD_KEY, source: 'gumroad', verifiedAt: '2026-12-22T00:00:00Z' }), true);
  assert.equal(License.isPro({ key: GUMROAD_KEY, source: 'other', verifiedAt: '2026-12-22T00:00:00Z' }), false);

  const demo = await License.verifyLicense(License.generateKey('z'));
  const stored = License.licenseFromVerification(demo);
  assert.equal(stored.source, 'offline');
  assert.equal(stored.key, demo.key);
  assert.ok(stored.activatedAt && stored.verifiedAt);
  assert.equal(License.isPro(stored), true);
  assert.equal(License.licenseFromVerification({ ok: false }), null);
});
