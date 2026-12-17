import test from 'node:test';
import assert from 'node:assert/strict';
import { signageNowGetHandler, signageNowPostHandler } from '../src/index.js';
import { PresenceClock } from '../src/presence-clock.mjs';

function environment() {
  const values = new Map(), storage = new Map();
  const clock = new PresenceClock({blockConcurrencyWhile(fn) { this.ready = fn(); }, storage: {
    async get(k) { return storage.get(k); }, async put(k,v) { storage.set(k,v); }
  }}, {});
  return { values, clock, SIGNAGE_KV: {
    async get(k) { return values.get(k) ?? null; }, async put(k,v) { values.set(k,String(v)); }
  }, PRESENCE_CLOCK: { idFromName() { return 'signage'; }, get() { return {fetch(url, init) { return clock.fetch(new Request(url, init)); }}; } } };
}
function beat(position, id='long') {
  return new Request('https://api.admira.store/signage/now', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
    screen:'fold-test', producer:'p-test', loc:'qa-test', machine:'QA', item:{id,type:'video',dur:300,position,offset:position,startedAt:1_000_000,ts:1_000_000+position*1000}
  })});
}
async function read(env) {
  const url = new URL('https://api.admira.store/signage/now?screen=fold-test');
  return (await signageNowGetHandler(new Request(url),env,url)).json();
}

test('same-piece beats expose measured position and lastSeen without another now KV write', async t => {
  const env = environment();
  for (const seconds of [0,60,120,180]) {
    t.mock.method(Date,'now',()=>1_000_000+seconds*1000);
    const result = await (await signageNowPostHandler(beat(seconds),env)).json();
    if (seconds) assert.equal(result.throttled,'unchanged');
    const live = await read(env);
    assert.equal(live.lastSeen,1_000_000+seconds*1000);
    assert.equal(live.item.position,seconds);
    assert.equal(live.item.offset,seconds);
    assert.equal(live.item.startedAt,1_000_000);
    assert.equal(JSON.parse(env.values.get('now:fold-test')).__w,1_000_000);
    t.mock.restoreAll();
  }
});

test('a heartbeat for a different item cannot relabel a stored old item as fresh', async t => {
  const env = environment();
  t.mock.method(Date,'now',()=>1_000_000);
  await signageNowPostHandler(beat(0),env);
  t.mock.restoreAll();
  t.mock.method(Date,'now',()=>1_060_000);
  env.KV_WRITES_OFF='1';
  await signageNowPostHandler(beat(60,'other'),env);
  const live = await read(env);
  assert.equal(live.item.id,'long');
  assert.equal(live.item.position,0);
  assert.equal(live.lastSeen,1_000_000);
});

test('observation rejects out-of-order time and copies only finite playhead numbers', async () => {
  const env = environment();
  const send = body => env.clock.fetch(new Request('https://presence/beat',{method:'POST',body:JSON.stringify(body)}));
  await send({screen:'fold-test',ts:2000,fingerprint:'same',playhead:{position:2,offset:'bad',title:'ignored',ts:-1}});
  await send({screen:'fold-test',ts:1000,fingerprint:'same',playhead:{position:1}});
  const observation = await (await env.clock.fetch(new Request('https://presence/observation?screen=fold-test'))).json();
  assert.deepEqual(observation,{ts:2000,fingerprint:'same',playhead:{position:2}});
});
