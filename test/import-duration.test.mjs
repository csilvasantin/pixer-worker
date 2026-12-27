import test from 'node:test';
import assert from 'node:assert/strict';
import {durationSeconds, movieClock} from '../src/import-duration.mjs';

function box(type, contents, wide = false) {
  const b = Buffer.alloc(wide ? 16 : 8);
  b.writeUInt32BE(wide ? 1 : b.length + contents.length);
  b.write(type,4);
  if (wide) b.writeBigUInt64BE(BigInt(b.length + contents.length),8);
  return Buffer.concat([b,contents]);
}

function movie(version, wide, scale = 1000, ticks = 33274) {
  const data = Buffer.alloc(100);
  data[0] = version;
  if (version === 1) {
    data.writeUInt32BE(scale,20);
    data.writeBigUInt64BE(BigInt(ticks),24);
  } else {
    data.writeUInt32BE(scale,12);
    data.writeUInt32BE(ticks,16);
  }
  return box('moov',Buffer.concat([box('free',Buffer.alloc(10)),box('mvhd',data,wide)]),wide);
}

test('lee mvhd v0 y v1 con tamaños de 32 y 64 bits, incluso a trozos de un byte', () => {
  for (const version of [0,1]) for (const wide of [true,false]) {
    const input = Buffer.concat([box('ftyp',Buffer.alloc(12)),box('mdat',Buffer.alloc(701)),movie(version,wide)]);
    for (const n of [1,3,7,8,13,48,127,input.length]) {
      const meter = movieClock();
      for (let pos = 0; pos < input.length; pos += n) meter.push(input.subarray(pos,pos+n));
      assert.equal(meter.seconds(),33.274);
    }
  }
});

test('cabeceras inválidas o truncadas se ignoran, sin confundir los datos de vídeo con la cabecera', () => {
  for (const data of [movie(0,false,0),movie(1,true,1,0),movie(2,false),
    movie(0,false,100000,0xffffffff),movie(0,false).subarray(0,40),
    box('mdat',movie(1,true)),Buffer.alloc(30),Buffer.from('not an mp4')]) {
    const meter = movieClock();
    meter.push(data);
    assert.equal(meter.seconds(),null);
  }
});

test('duración numérica positiva, redondeada al milisegundo', () => {
  for (const value of [0,-5,Infinity,NaN,null,undefined,'12',true,1e-5,604801]) {
    assert.equal(durationSeconds(value),null);
  }
  assert.equal(durationSeconds(37.17529),37.175);
});
