// Pliki testowe do npm run smoke (test/output/fixtures/), generowane przez ffmpeg-static (tylko narzędzie deweloperskie).
// Użycie: npm run fixtures [-- --force]
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './serve.mjs';

const FF = createRequire(import.meta.url)('ffmpeg-static');
const OUT = join(ROOT, 'test/output/fixtures');
mkdirSync(OUT, { recursive: true });
const ff = (args, name) => {
  const f = join(OUT, name);
  if (existsSync(f) && !process.argv.includes('--force')) { console.log('  = ' + name); return; }
  const t = Date.now();
  execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...args, f], { stdio: 'inherit' });
  console.log('  + ' + name + '  (' + ((Date.now() - t) / 1000).toFixed(1) + ' s)');
};

// obraz trudny do kompresji: ruchomy wzór + szum zmienny w czasie (żeby bitrate naprawdę miał znaczenie)
const video = (size, rate, d, noise = 10) => ['-f', 'lavfi', '-i', `testsrc2=s=${size}:r=${rate}:d=${d},noise=alls=${noise}:allf=t`];
// dźwięk: akord z modulacją + szum, stereo 48 kHz
const audio = d => ['-f', 'lavfi', '-i',
  `aevalsrc='0.3*(0.6+0.4*sin(2*PI*0.25*t))*(sin(2*PI*220*t)+0.6*sin(2*PI*277.18*t))/1.6+0.02*(random(0)-0.5)|0.3*(0.6+0.4*cos(2*PI*0.25*t))*(sin(2*PI*220*t+0.3)+0.6*sin(2*PI*329.63*t))/1.6+0.02*(random(1)-0.5)':s=48000:d=${d}`];
// obrót w macierzy wyświetlania (jak w telefonie: zakodowane poziomo, wyświetlane pionowo) – przepakowanie bez kodowania
const rotate = (src, name) => ff(['-display_rotation:v:0', '-90', '-i', join(OUT, src), '-c', 'copy'], name);
const h264 = (crf = 23) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'];
const aac = ['-c:a', 'aac', '-b:a', '160k'];

// 1080p60, 60 s – lista kontrolna: „1080p60 60 s → ≤ 10 MB”
ff([...video('1920x1080', 60, 60), ...audio(60), '-shortest', ...h264(22), ...aac, '-movflags', '+faststart'], 'p1080x60.mp4');
// krótki 720p30, 12 s – szybkie testy
ff([...video('1280x720', 30, 12), ...audio(12), '-shortest', ...h264(), ...aac, '-g', '60'], 'p720.mp4');
// pionowe 9:16 jak z telefonu: zakodowane 1920x1080 + metadana obrotu 90° (wyświetlane jako 1080x1920), 60 fps
ff([...video('1920x1080', 60, 10), ...audio(10), '-shortest', ...h264(), ...aac], '_vertical_src.mp4');
rotate('_vertical_src.mp4', 'vertical.mp4');
// MOV z iPhone’a: HEVC (hvc1) + AAC, obrót 90°, 30 fps
ff([...video('1920x1080', 30, 8), ...audio(8), '-shortest', '-c:v', 'libx265', '-preset', 'fast', '-crf', '28', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-x265-params', 'log-level=error', ...aac, '-f', 'mov'], '_hevc_src.mov');
rotate('_hevc_src.mov', 'iphone_hevc.mov');
// MOV H.264 (starsze iPhone’y / „Najbardziej zgodny”), pionowy
ff([...video('1280x720', 30, 8), ...audio(8), '-shortest', ...h264(), ...aac, '-f', 'mov'], '_h264_src.mov');
rotate('_h264_src.mov', 'iphone_h264.mov');
// WebM z OBS: VP9 + Opus, 1280x720 30 fps
ff([...video('1280x720', 30, 10), ...audio(10), '-shortest', '-c:v', 'libvpx-vp9', '-b:v', '1500k', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-b:a', '128k'], 'obs.webm');
// MKV z OBS: H.264 + AAC
ff([...video('1280x720', 60, 10), ...audio(10), '-shortest', ...h264(), ...aac], 'obs.mkv');
// MKV, którego WebCodecs nie zdekoduje (MPEG-4 Part 2 / Xvid + MP3) – ścieżka zapasowa ffmpeg.wasm
ff([...video('640x360', 25, 6), ...audio(6), '-shortest', '-c:v', 'mpeg4', '-q:v', '5', '-c:a', 'libmp3lame', '-b:a', '128k'], 'xvid.mkv');
// 4 minuty 1280x720 – za długie na 10 MB w przyzwoitej jakości (komunikat „Skróć klip”)
ff([...video('1280x720', 30, 240, 4), ...audio(240), '-shortest', ...h264(28), '-c:a', 'aac', '-b:a', '96k'], 'long240.mp4');
// bez dźwięku
ff([...video('1280x720', 30, 5), ...h264()], 'noaudio.mp4');
console.log('fixtures: ' + OUT);
