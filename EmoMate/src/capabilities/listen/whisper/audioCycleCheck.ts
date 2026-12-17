/**
 * Debug-only device check: PCM mic capture <-> TTS playback, many cycles, through the live
 * home screen. Watch for quieter or earpiece-routed TTS and OSStatus 561017449 ('!pri').
 */
import { startMic, stopMic } from './micStream';

const RECORD_MS = 1500;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function runAudioCycleCheck(
  speak: (text: string) => Promise<void>,
  cycles: number,
  log: (line: string) => void,
): Promise<void> {
  log(`audio cycle check: ${cycles} cycles`);
  for (let i = 1; i <= cycles; i++) {
    let chunks = 0;
    let bytes = 0;
    try {
      const t0 = Date.now();
      await startMic((b) => {
        chunks += 1;
        bytes += b.length;
      });
      const tStarted = Date.now();
      await sleep(RECORD_MS);
      await stopMic();
      const tStopped = Date.now();
      await speak(`第${i}次，测试一下声音。`);
      const tSpoke = Date.now();
      log(
        `cycle ${i}: ${chunks} chunks / ${bytes} bytes; mic start ${tStarted - t0} ms, ` +
          `stop ${tStopped - tStarted - RECORD_MS} ms, speak ${tSpoke - tStopped} ms`,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log(`cycle ${i} FAILED${msg.includes('561017449') ? ' (!pri)' : ''}: ${msg}`);
      await stopMic().catch(() => {});
    }
  }
  log('audio cycle check done');
}
