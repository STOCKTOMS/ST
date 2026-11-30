/**
 * เสียงธีมฮาโลวีน สร้างเองด้วย Web Audio API (ไม่ใช้ไฟล์เสียง ไม่มีลิขสิทธิ์)
 *
 * playHalloweenIntro(onEnd)  เล่นอินโทรเพลงสยองขวัญสั้น ๆ (~19 วินาที)
 * stopHalloweenIntro()       หยุดเพลงทันที
 * playBoo()                  เสียง "บู!" สั้น ๆ
 *
 * เบราว์เซอร์ไม่อนุญาตให้เล่นเสียงเองโดยไม่มีการกด จึงต้องเรียกจากการคลิกของผู้ใช้เท่านั้น
 */

let ctx = null;
let master = null;
let endTimer = null;

const NOTE_INDEX = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

function freq(name) {
  const m = /^([A-G]#?)(\d)$/.exec(name);
  const midi = NOTE_INDEX[m[1]] + (Number(m[2]) + 1) * 12;
  return 440 * 2 ** ((midi - 69) / 12);
}

function getCtx() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!ctx) {
    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = 0.15; // ระดับเสียงเบา ไม่รบกวนคนทำงาน
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(c, hz, start, dur, { type = 'triangle', vol = 0.5, vibrato = true } = {}) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(master);

  if (vibrato) {
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 5.5;
    lfoGain.gain.value = hz * 0.008;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    lfo.start(start);
    lfo.stop(start + dur + 0.05);
  }

  osc.start(start);
  osc.stop(start + dur + 0.05);
}

// ทำนองต้นฉบับ [โน้ต, จำนวนจังหวะ] (null = เว้นจังหวะ)
const PHRASE_A = [
  ['E4', 1], ['G4', 1], ['B4', 2], ['A4', 1], ['G4', 1], ['F#4', 2], ['E4', 1], ['D#4', 1], ['E4', 3], [null, 1],
];
const PHRASE_B = [
  ['B3', 1], ['D4', 1], ['E4', 2], ['F#4', 1], ['E4', 1], ['D4', 2], ['B3', 1], ['A#3', 1], ['B3', 3], [null, 1],
];
const SONG = [PHRASE_A, PHRASE_B, PHRASE_A];
const BEAT = 0.45; // วินาทีต่อจังหวะ

export function stopHalloweenIntro() {
  clearTimeout(endTimer);
  endTimer = null;
  if (ctx) {
    const old = ctx;
    try {
      master.gain.cancelScheduledValues(old.currentTime);
      master.gain.setTargetAtTime(0, old.currentTime, 0.05);
    } catch {
      /* ไม่เป็นไร */
    }
    ctx = null;
    master = null;
    setTimeout(() => old.close().catch(() => {}), 200);
  }
}

export function playHalloweenIntro(onEnd) {
  stopHalloweenIntro();
  const c = getCtx();
  if (!c) return false;

  const t0 = c.currentTime + 0.1;
  let cursor = t0;

  SONG.forEach((phrase, phraseIndex) => {
    // ระฆังตอนเริ่มแต่ละท่อน
    tone(c, freq('E5'), cursor, 2.4, { type: 'sine', vol: 0.25, vibrato: false });
    phrase.forEach(([note, beats]) => {
      const dur = beats * BEAT;
      if (note) {
        tone(c, freq(note), cursor, dur * 0.95, { type: 'triangle', vol: 0.5 });
        if (phraseIndex === 2) tone(c, freq(note) * 2, cursor, dur * 0.9, { type: 'sine', vol: 0.12, vibrato: false });
      }
      cursor += dur;
    });
  });

  // เสียงทุ้มต่ำค้างตลอดเพลง
  const total = cursor - t0;
  const drone = c.createOscillator();
  const droneGain = c.createGain();
  drone.type = 'sine';
  drone.frequency.value = freq('E2');
  droneGain.gain.setValueAtTime(0.0001, t0);
  droneGain.gain.exponentialRampToValueAtTime(0.35, t0 + 1.5);
  droneGain.gain.setValueAtTime(0.35, t0 + total - 2);
  droneGain.gain.exponentialRampToValueAtTime(0.0001, t0 + total);
  drone.connect(droneGain);
  droneGain.connect(master);
  drone.start(t0);
  drone.stop(t0 + total + 0.1);

  endTimer = setTimeout(() => {
    stopHalloweenIntro();
    if (onEnd) onEnd();
  }, (total + 0.3) * 1000);

  return true;
}

export function playBoo() {
  const c = getCtx();
  if (!c) return;
  const t = c.currentTime;

  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(420, t);
  osc.frequency.exponentialRampToValueAtTime(90, t + 0.7);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);

  const tremolo = c.createOscillator();
  const tremoloGain = c.createGain();
  tremolo.frequency.value = 14;
  tremoloGain.gain.value = 25;
  tremolo.connect(tremoloGain);
  tremoloGain.connect(osc.frequency);

  osc.connect(gain);
  gain.connect(master);
  tremolo.start(t);
  osc.start(t);
  tremolo.stop(t + 0.85);
  osc.stop(t + 0.85);
}
