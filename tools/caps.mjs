// Diagnostyka: co WebCodecs obsługuje w Chrome/Edge z systemu. Użycie: node tools/caps.mjs
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';
const { server, url } = await serve();
for (const channel of ['chrome', 'msedge']) {
  let b; try { b = await chromium.launch({ channel }); } catch (e) { console.log(channel, 'brak'); continue; }
  const p = await b.newPage(); await p.goto(url + 'manifest.webmanifest').catch(() => {});
  const r = await p.evaluate(async () => {
    const v = async (codec, w, h, hw) => (await VideoEncoder.isConfigSupported({ codec, width: w, height: h, bitrate: 2e6, framerate: 30, hardwareAcceleration: hw })).supported;
    const d = async codec => (await VideoDecoder.isConfigSupported({ codec, codedWidth: 1920, codedHeight: 1080 })).supported;
    return {
      avcEncHW: await v('avc1.640028', 1920, 1080, 'prefer-hardware'), avcEncSW: await v('avc1.640028', 1920, 1080, 'prefer-software'),
      aacEnc: (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })).supported,
      hevcDec: await d('hvc1.1.6.L120.90'), vp9Dec: await d('vp09.00.10.08'), avcDec: await d('avc1.640028'),
      opusDec: (await AudioDecoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 })).supported,
      opfs: !!(navigator.storage && navigator.storage.getDirectory)
    };
  });
  console.log(channel, b.version(), JSON.stringify(r));
  await b.close();
}
server.close();
