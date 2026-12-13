import test from 'node:test';
import assert from 'node:assert/strict';
import { retryCandidate, retryInFlight, tubeWatchStep, linkKeyTs, tubeBaseLabel, TUBE_RETRY_MAX, TUBE_DOWN_ALERT_MS } from '../src/tube-retry.mjs';
import { tubeHubHeaders, tubeHealth, importToStockWithFailover } from '../src/tube-failover.mjs';

const NOW = Date.parse('2026-12-13T09:00:00Z');
const base = (over = {}) => ({ id: 'link-1', type: 'link', state: 'failed', phase: 'proxy-unavailable', url: 'https://lnkd.in/p/x', createdAt: new Date(NOW - 60 * 60 * 1000).toISOString(), ...over });

test('retryCandidate: sólo proxy-unavailable reciente, con tope y separación', () => {
  assert.equal(retryCandidate(base(), NOW), true);
  assert.equal(retryCandidate(base({ phase: 'proxy-ambiguous' }), NOW), false);
  assert.equal(retryCandidate(base({ phase: 'job-error' }), NOW), false);
  assert.equal(retryCandidate(base({ state: 'reintentando' }), NOW), false);
  assert.equal(retryCandidate(base({ type: 'video' }), NOW), false);
  assert.equal(retryCandidate(base({ createdAt: new Date(NOW - 25 * 3600 * 1000).toISOString() }), NOW), false);
  assert.equal(retryCandidate(base({ autoRetries: TUBE_RETRY_MAX }), NOW), false);
  assert.equal(retryCandidate(base({ autoRetries: 1, lastAutoRetryAt: new Date(NOW - 60 * 1000).toISOString() }), NOW), false);
  assert.equal(retryCandidate(base({ autoRetries: 1, lastAutoRetryAt: new Date(NOW - 10 * 60 * 1000).toISOString() }), NOW), true);
  assert.equal(retryCandidate(base({ url: 'ftp://x', prompt: '' }), NOW), false);
});

test('retryInFlight exige job y base', () => {
  assert.equal(retryInFlight(base({ state: 'reintentando', retryJobId: 'j', retryBase: 'https://b' })), true);
  assert.equal(retryInFlight(base({ state: 'reintentando' })), false);
});

test('tubeWatchStep: una sola alerta tras 10 min y RECUPERADO al volver', () => {
  let s = tubeWatchStep(null, false, NOW);
  assert.equal(s.alert, null); assert.equal(s.next.downSince, NOW);
  s = tubeWatchStep(s.next, false, NOW + TUBE_DOWN_ALERT_MS - 1);
  assert.equal(s.alert, null);
  s = tubeWatchStep(s.next, false, NOW + TUBE_DOWN_ALERT_MS);
  assert.equal(s.alert, 'down'); assert.equal(s.next.alerted, true);
  s = tubeWatchStep(s.next, false, NOW + 3 * TUBE_DOWN_ALERT_MS);
  assert.equal(s.alert, null, 'no repite la alerta');
  s = tubeWatchStep(s.next, true, NOW + 4 * TUBE_DOWN_ALERT_MS);
  assert.equal(s.alert, 'up'); assert.deepEqual(s.next, { downSince: 0, alerted: false });
  s = tubeWatchStep(s.next, true, NOW + 5 * TUBE_DOWN_ALERT_MS);
  assert.equal(s.alert, null);
  assert.equal(tubeWatchStep({ downSince: 0, alerted: false }, true, NOW).alert, null, 'sano sin alerta previa no avisa');
});

test('linkKeyTs y tubeBaseLabel', () => {
  assert.equal(linkKeyTs('stock/link-1797151175846-84s5jq/meta.json'), 1797151175846);
  assert.equal(linkKeyTs('stock/1797151175846-84s5jq/meta.json'), 0);
  assert.equal(tubeBaseLabel('https://macstudio.tail48b61c.ts.net/admira'), 'Mac Studio');
  assert.equal(tubeBaseLabel('https://macmini.tail48b61c.ts.net/admira'), 'Mac Mini');
});

test('X-Admira-Hub: se manda en health y en import-to-stock si hay secret', async () => {
  assert.deepEqual(tubeHubHeaders({}), {});
  assert.deepEqual(tubeHubHeaders({ ADMIRA_HUB_KEY: ' k1 ' }), { 'X-Admira-Hub': 'k1' });
  const seen = [];
  const fetchFn = async (url, opts = {}) => {
    seen.push({ url, hub: (opts.headers || {})['X-Admira-Hub'] });
    if ((opts.headers || {})['X-Admira-Hub'] !== 'k1') return new Response('unauthorized', { status: 401 });
    if (url.endsWith('/tube/health')) return new Response(JSON.stringify({ ok: true, available: true }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, jobId: 'j1' }), { status: 202 });
  };
  assert.equal(await tubeHealth('https://m', { fetchFn }), 'down', 'sin cabecera la Guardia da 401 = caído');
  const headers = tubeHubHeaders({ ADMIRA_HUB_KEY: 'k1' });
  assert.equal(await tubeHealth('https://m', { fetchFn, headers }), 'healthy');
  const r = await importToStockWithFailover(['https://m'], { url: 'https://lnkd.in/p/x' }, { fetchFn, headers });
  assert.equal(r.accepted, true); assert.equal(r.jobId, 'j1');
  assert.ok(seen.filter(s => s.url.endsWith('/tube/import-to-stock')).every(s => s.hub === 'k1'));
});
