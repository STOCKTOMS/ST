/** จอมือถือ (ขนาดเดียวกับ CSS มือถือ) — เรียกตอนกดปุ่ม */
export const isPhone = () => Boolean(window.matchMedia?.('(max-width: 768px)').matches);
