/**
 * เสียงธีมคริสต์มาส สร้างด้วย Web Audio API (ไม่ใช้ไฟล์เสียง)
 * ทำนองเป็นเพลงคริสต์มาสดั้งเดิมที่หมดลิขสิทธิ์แล้ว (Jingle Bells, We Wish You a Merry Christmas)
 * ส่วนเสียงที่ได้เป็นการสังเคราะห์ขึ้นเอง
 *
 * playChristmasIntro(onEnd)  เล่นเพลง (~27 วินาที)
 * stopChristmasIntro()       หยุดเพลงทันที
 * playSleighBells()          เสียงกระดิ่งสั้น ๆ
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

function tone(c, hz, start, dur, { type = 'triangle', vol = 0.5, vibrato = false } = {}) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(master);

  if (vibrato) {
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 5;
    lfoGain.gain.value = hz * 0.005;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    lfo.start(start);
    lfo.stop(start + dur + 0.05);
  }

  osc.start(start);
  osc.stop(start + dur + 0.05);
}

// กระดิ่งเลื่อนหิมะ: เสียงสูงหลายความถี่ซ้อนกันสั้น ๆ
function bell(c, t, vol = 0.1) {
  [3136, 4186, 5274].forEach((hz, i) => {
    tone(c, hz, t + i * 0.012, 0.28, { type: 'sine', vol });
  });
}

// ทำนอง [โน้ต, จำนวนจังหวะ] (null = เว้นจังหวะ)
const JINGLE = [
  ['E4', 1], ['E4', 1], ['E4', 2],
  ['E4', 1], ['E4', 1], ['E4', 2],
  ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5],
  ['E4', 4], [null, 1],
];
const WISH = [
  ['G3', 1],
  ['C4', 1], ['C4', 0.5], ['D4', 0.5], ['C4', 0.5], ['B3', 0.5],
  ['A3', 1], ['A3', 1], ['A3', 1],
  ['D4', 1], ['D4', 0.5], ['E4', 0.5], ['D4', 0.5], ['C4', 0.5],
  ['B3', 1], ['G3', 1], ['G3', 1],
  ['E4', 1], ['E4', 0.5], ['F4', 0.5], ['E4', 0.5], ['D4', 0.5],
  ['C4', 1], ['A3', 1], ['G3', 0.5], ['G3', 0.5],
  ['A3', 1], ['D4', 1], ['B3', 1],
  ['C4', 3], [null, 1],
];
const SONG = [JINGLE, WISH, WISH];
const BEAT = 0.42; // วินาทีต่อจังหวะ

export function stopChristmasIntro() {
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

export function playChristmasIntro(onEnd) {
  stopChristmasIntro();
  const c = getCtx();
  if (!c) return false;

  let cursor = c.currentTime + 0.1;

  SONG.forEach((phrase, phraseIndex) => {
    phrase.forEach(([note, beats]) => {
      const dur = beats * BEAT;
      if (note) {
        tone(c, freq(note), cursor, dur * 0.92, { type: 'triangle', vol: 0.5 });
        // ท่อนแรก: กระดิ่งทุกโน้ต / ท่อนสุดท้าย: เสียงสูงซ้อนให้ฟังเต็มขึ้น
        if (phraseIndex === 0) bell(c, cursor, 0.08);
        if (phraseIndex === 2) tone(c, freq(note) * 2, cursor, dur * 0.9, { type: 'sine', vol: 0.14 });
      }
      cursor += dur;
    });
  });

  endTimer = setTimeout(() => {
    stopChristmasIntro();
    if (onEnd) onEnd();
  }, (cursor - c.currentTime + 0.3) * 1000);

  return true;
}

export function playSleighBells() {
  const c = getCtx();
  if (!c) return;
  const t = c.currentTime;
  [0, 0.12, 0.24, 0.42, 0.54, 0.66].forEach((offset) => bell(c, t + offset, 0.12));
}
