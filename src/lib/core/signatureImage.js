const TILE = 40;
const SOFT = 28; // มืดกว่าพื้นไม่เกินนี้ = พื้นหลัง (โปร่งใส)
const HARD = 70; // มืดกว่าพื้นเกินนี้ = หมึก (ทึบ)

/**
 * ลบพื้นหลังกระดาษออกจากภาพลายเซ็น (แก้ค่า alpha ใน px โดยตรง)
 * ประเมินความสว่างของกระดาษแยกเป็นช่อง จึงใช้ได้กับภาพถ่ายที่พื้นเป็นสีเทาหรือมีเงา
 * rect = บริเวณที่รูปถูกวาดจริงบน canvas
 */
export function removeBackground(px, width, rect) {
  const x0 = Math.floor(rect.x);
  const y0 = Math.floor(rect.y);
  const x1 = Math.ceil(rect.x + rect.w);
  const y1 = Math.ceil(rect.y + rect.h);
  const lum = (i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];

  // ภาพที่พื้นโปร่งใสอยู่แล้ว ไม่ต้องแก้
  let clear = 0;
  for (let y = y0 + 1; y < y1 - 1; y += 1) {
    for (let x = x0 + 1; x < x1 - 1; x += 1) if (px[(y * width + x) * 4 + 3] < 20) clear += 1;
  }
  if (clear > (x1 - x0) * (y1 - y0) * 0.2) return;

  const cols = Math.max(1, Math.round((x1 - x0) / TILE));
  const rows = Math.max(1, Math.round((y1 - y0) / TILE));
  const tw = (x1 - x0) / cols;
  const th = (y1 - y0) / rows;
  const samples = Array.from({ length: cols * rows }, () => []);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4;
      if (px[i + 3] < 200) continue;
      const c = Math.min(cols - 1, Math.floor((x - x0) / tw));
      const r = Math.min(rows - 1, Math.floor((y - y0) / th));
      samples[r * cols + c].push(lum(i));
    }
  }
  const paper = samples.map((list) => {
    list.sort((a, b) => a - b);
    return list.length ? list[Math.floor(list.length * 0.8)] : 255;
  });

  const clamp = (v, max) => Math.min(max, Math.max(0, v));
  for (let y = y0; y < y1; y += 1) {
    const gy = clamp((y - y0) / th - 0.5, rows - 1);
    const r0 = Math.floor(gy);
    const r1 = Math.min(rows - 1, r0 + 1);
    for (let x = x0; x < x1; x += 1) {
      const gx = clamp((x - x0) / tw - 0.5, cols - 1);
      const c0 = Math.floor(gx);
      const c1 = Math.min(cols - 1, c0 + 1);
      const top = paper[r0 * cols + c0] + (paper[r0 * cols + c1] - paper[r0 * cols + c0]) * (gx - c0);
      const bottom = paper[r1 * cols + c0] + (paper[r1 * cols + c1] - paper[r1 * cols + c0]) * (gx - c0);
      const bg = top + (bottom - top) * (gy - r0);
      const i = (y * width + x) * 4;
      px[i + 3] = Math.round(px[i + 3] * clamp((bg - lum(i) - SOFT) / (HARD - SOFT), 1));
    }
  }
}
