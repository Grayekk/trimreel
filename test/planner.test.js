// Testy planera „Zmieść w limicie” (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFit, LIMITS, MB, nextPassBps, scaleTo, TUNING } from '../js/engine/planner.js';

const fit = (o) => planFit(Object.assign({ width: 1920, height: 1080, fps: 60, hasAudio: true, limitBytes: LIMITS.discord.mb * MB }, o));

test('presety Discorda i innych w jednym obiekcie', () => {
  assert.equal(LIMITS.discord.mb, 10);
  assert.equal(LIMITS.nitroBasic.mb, 50);
  assert.equal(LIMITS.nitro.mb, 500);
  assert.equal(LIMITS.whatsapp.mb, 16);
  assert.equal(LIMITS.mail.mb, 25);
});

test('1080p60, 60 s → 10 MB: obniża FPS i rozdzielczość, mieści się z zapasem', () => {
  const p = fit({ duration: 60 });
  assert.equal(p.status, 'ok');
  assert.ok(p.height <= 720, 'rozdzielczość ' + p.width + 'x' + p.height);
  assert.equal(p.fps, 30);
  assert.ok(p.reasons.some(r => r.type === 'fps'));
  assert.ok(p.reasons.some(r => r.type === 'res'));
  assert.ok((p.videoBps + p.audioBps) * 60 / 8 <= 10 * MB * (1 - TUNING.reserve) + 1);
  assert.ok(p.audioBps >= 96000 && p.audioBps <= 128000);
});

test('krótki klip zostaje w 1080p60', () => {
  const p = fit({ duration: 8 });
  assert.equal(p.height, 1080); assert.equal(p.fps, 60); assert.equal(p.status, 'ok');
});

test('za długi klip → propozycja skrócenia', () => {
  const p = fit({ duration: 300 });
  assert.equal(p.status, 'tooLong');
  assert.ok(p.suggestSec > 30 && p.suggestSec < 300, String(p.suggestSec));
  assert.equal(p.height, 480); assert.equal(p.fps, 30);
  // po skróceniu do proponowanej długości plan jest dobry
  const q = fit({ duration: p.suggestSec });
  assert.equal(q.status, 'ok');
});

test('pionowe 9:16 zachowuje orientację', () => {
  const p = fit({ width: 1080, height: 1920, duration: 60 });
  assert.ok(p.height > p.width);
  assert.equal(p.width % 2, 0); assert.equal(p.height % 2, 0);
});

test('59,94 fps → 29,97', () => {
  const p = fit({ fps: 59.94, duration: 40 });
  assert.ok(Math.abs(p.fps - 29.97) < 0.01, String(p.fps));
});

test('duży limit nie jest wypełniany na siłę', () => {
  const p = fit({ duration: 10, limitBytes: 500 * MB });
  assert.ok(p.reasons.some(r => r.type === 'cap'));
  assert.ok(p.videoBps <= TUNING.maxBps);
});

test('wyciszenie zwalnia budżet dźwięku', () => {
  const a = fit({ duration: 60 }), b = fit({ duration: 60, mute: true });
  assert.equal(b.audioBps, 0);
  assert.ok(b.videoBps > a.videoBps);
});

test('drugie przejście obniża bitrate tak, by trafić pod limit', () => {
  const v = nextPassBps({ limitBytes: 10 * MB, actualBytes: 10.6 * MB, duration: 60, videoBps: 1.1e6, audioBps: 96000 });
  assert.ok(v < 1.1e6 * 0.92, String(v));
});

test('scaleTo – parzyste wymiary', () => {
  assert.deepEqual(scaleTo(1920, 1080, 720), { width: 1280, height: 720 });
  assert.deepEqual(scaleTo(1080, 1920, 480), { width: 480, height: 854 });
  assert.deepEqual(scaleTo(640, 360, 720), { width: 640, height: 360 });
});
