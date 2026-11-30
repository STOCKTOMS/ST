/**
 * เสียงธีมปีใหม่ สร้างด้วย Web Audio API (ไม่ใช้ไฟล์เสียง)
 * - แฟนแฟร์ต้อนรับปีใหม่ ประพันธ์ขึ้นเอง
 * - ท่อนเปิดของ Auld Lang Syne (เพลงดั้งเดิมที่หมดลิขสิทธิ์แล้ว) แล้วจบด้วยท่อนปิดสั้น ๆ ที่แต่งเอง
 * - เสียงพลุ "ปัง"
 *
 * playNewYearIntro(onEnd)  เล่นเพลง (~25 วินาที)
 * stopNewYearIntro()       หยุดเพลงทันที
 * playFireworkPop()        เสียงพลุสั้น ๆ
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

function tone(c, hz, start, dur, { type = 'triangle', vol = 0.5 } = {}) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(master);
  osc.start(start);
  osc.stop(start + dur + 0.05);
}

// เสียงพลุ: เสียงปังสั้น ๆ + ประกายเสียงสูงกระจาย
function pop(c, t, vol = 0.5) {
  const len = Math.floor(c.sampleRate * 0.25);
  const buffer = c.createBuffer(1, len, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);

  const src = c.createBufferSource();
  src.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1800;
  filter.Q.value = 0.8;
  const gain = c.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start(t);

  tone(c, 140, t, 0.2, { type: 'sine', vol: 0.35 });
  for (let k = 0; k < 6; k += 1) {
    tone(c, 2000 + Math.random() * 2500, t + 0.15 + k * 0.06, 0.12, { type: 'sine', vol: 0.05 });
  }
}

// ทำนอง [โน้ต, จำนวนจังหวะ, ยิงพลุ?] (null = เว้นจังหวะ)
const FANFARE = [
  ['C4', 0.5], ['E4', 0.5], ['G4', 0.5], ['C5', 1.5, true],
  ['G4', 0.5], ['E4', 0.5], ['G4', 0.5], ['C5', 2, true],
  [null, 0.5],
];
const AULD_LANG_SYNE = [
  ['G3', 1],
  ['C4', 1.5], ['C4', 0.5], ['C4', 1], ['E4', 1],
  ['D4', 1.5], ['C4', 0.5], ['D4', 1], ['E4', 1],
  ['C4', 1.5], ['C4', 0.5], ['E4', 1], ['G4', 1],
  ['A4', 3], [null, 1],
  // ท่อนปิดที่แต่งเอง
  ['G4', 1], ['E4', 1], ['D4', 1], ['C4', 4, true], [null, 1],
];
const SONG = [FANFARE, AULD_LANG_SYNE, AULD_LANG_SYNE];
const BEAT = 0.42; // วินาทีต่อจังหวะ

export function stopNewYearIntro() {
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

export function playNewYearIntro(onEnd) {
  stopNewYearIntro();
  const c = getCtx();
  if (!c) return false;

  let cursor = c.currentTime + 0.1;

  SONG.forEach((phrase, phraseIndex) => {
    phrase.forEach(([note, beats, fire]) => {
      const dur = beats * BEAT;
      if (note) {
        tone(c, freq(note), cursor, dur * 0.95, { type: 'triangle', vol: 0.5 });
        // รอบสุดท้าย: เสียงสูงซ้อนให้ฟังเต็มขึ้น
        if (phraseIndex === 2) tone(c, freq(note) * 2, cursor, dur * 0.9, { type: 'sine', vol: 0.14 });
        if (fire) pop(c, cursor, 0.4);
      }
      cursor += dur;
    });
  });

  endTimer = setTimeout(() => {
    stopNewYearIntro();
    if (onEnd) onEnd();
  }, (cursor - c.currentTime + 0.3) * 1000);

  return true;
}

export function playFireworkPop() {
  const c = getCtx();
  if (!c) return;
  const t = c.currentTime;
  pop(c, t, 0.45);
  pop(c, t + 0.28, 0.3);
}
