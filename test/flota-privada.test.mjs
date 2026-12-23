// Encargo #8073: la API de flota no da direcciones ni huellas de equipo sin credencial.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { screenPublica, nowPublico, flotaCompleta, tokenAdmiraTv, autorizaFlota } from '../src/flota-privada.mjs';

const registro = { screen: 'tienda-1', online: true, role: 'canal', version: 'v1', loc: 'x', locName: 'X', showing_id: 'a',
  machine: 'equipo-de-alguien', user_agent: 'UA', ip: '203.0.113.9', __ip: '203.0.113.9',
  device: { display: { width: 1080 }, system: { os: 'macOS', timezone: 'Europe/Madrid' }, network: { online: true, ip: '192.168.1.20' },
    software: { player: 'Admira macOS Player', playerVersion: '1.7.1', userAgent: 'AdmiraMacOSPlayer/1.7.1 (equipo)' }, eink: { model: 'k' } } };

test('screenPublica quita IP, equipo, UA, red y sistema; deja presencia, emisión, versión y pantalla', () => {
  const p = screenPublica(registro);
  for (const k of ['machine', 'user_agent', 'ip', '__ip']) assert.ok(!(k in p), k);
  assert.ok(!('network' in p.device) && !('system' in p.device));
  assert.ok(!('userAgent' in p.device.software));
  assert.deepEqual([p.screen, p.online, p.showing_id, p.version, p.locName], ['tienda-1', true, 'a', 'v1', 'X']);
  assert.equal(p.device.software.playerVersion, '1.7.1');
  assert.equal(p.device.display.width, 1080);
  assert.deepEqual(p.device.eink, { model: 'k' });
  assert.doesNotMatch(JSON.stringify(p), /203\.0\.113|192\.168|equipo/);
  assert.equal(registro.machine, 'equipo-de-alguien', 'no muta el original');
});

test('nowPublico deja la IP en null y limpia el device', () => {
  const p = nowPublico({ ok: true, screen: 's', item: { id: 1 }, ip: '203.0.113.9', device: registro.device, standby: false });
  assert.equal(p.ip, null);
  assert.deepEqual(p.item, { id: 1 });
  assert.doesNotMatch(JSON.stringify(p), /203\.0\.113|192\.168|equipo/);
  assert.equal(nowPublico({ ok: true, device: null }).device, null);
});

test('flotaCompleta: sin credencial no consulta a nadie; con credencial manda authorize', async () => {
  let llamadas = 0;
  const auth = async (req) => { llamadas++; return { ok: req.headers.get('X-Fleet-Key') === 'buena' }; };
  assert.equal(await flotaCompleta(new Request('https://api.admira.store/signage/screens'), {}, auth), false);
  assert.equal(llamadas, 0);
  assert.equal(await flotaCompleta(new Request('https://x/', { headers: { 'X-Fleet-Key': 'buena' } }), {}, auth), true);
  assert.equal(await flotaCompleta(new Request('https://x/', { headers: { 'X-Fleet-Key': 'mala' } }), {}, auth), false);
  assert.equal(await flotaCompleta(new Request('https://x/', { headers: { Authorization: 'Bearer t' } }), {}, async () => { throw new Error('red'); }), false);
});

test('los handlers de /signage/screens y GET /signage/now pasan por el filtro', () => {
  const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(src, /screens: completa \? screens : screens\.map\(screenPublica\)/);
  assert.match(src, /flotaCompleta\(req, env, autorizaLecturaFlota\)\) \? cuerpo : nowPublico\(cuerpo\)/);
  assert.match(src, /const autorizaLecturaFlota = autorizaFlota\(authorizePaidGeneration\);/);
});

test('el token de admira.tv vale sólo desde admira.tv, se verifica en su /auth/verify y se recuerda', async () => {
  const tok = 'a'.repeat(40) + '.firma';
  let pedidas = 0, cuerpo = null;
  const verifica = async (url, init) => { pedidas++; cuerpo = JSON.parse(init.body);
    assert.equal(url, 'https://admira.tv/auth/verify'); return Response.json({ ok: true, email: 'x@y.z', exp: Math.floor(Date.now() / 1000) + 900 }); };
  const desde = (origin, t = tok) => new Request('https://api.admira.store/signage/screens', { headers: { Origin: origin, Authorization: 'Bearer ' + t } });
  assert.equal(await tokenAdmiraTv(desde('https://evil.example'), verifica), false);
  assert.equal(pedidas, 0, 'otro origen ni pregunta');
  assert.equal(await tokenAdmiraTv(desde('https://admira.tv'), verifica), true);
  assert.equal(cuerpo.token, tok);
  assert.equal(await tokenAdmiraTv(desde('https://admira.tv'), verifica), true);
  assert.equal(pedidas, 1, 'segunda lectura sin volver a verificar');
  assert.equal(await tokenAdmiraTv(desde('https://admira.tv', 'b'.repeat(40)), async () => Response.json({ ok: false }, { status: 401 })), false);
  const auth = autorizaFlota(async () => ({ ok: 'pago' }), verifica);
  assert.deepEqual(await auth(desde('https://admira.tv')), { ok: true, via: 'admira.tv' });
  assert.deepEqual(await auth(desde('https://evil.example')), { ok: 'pago' });
});
