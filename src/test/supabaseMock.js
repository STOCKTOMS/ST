// ตัวช่วยจำลอง supabase สำหรับเทสต์หน้าจอ: สร้างตัวต่อ query ที่ await ได้และตอบตามที่กำหนด
// ใช้คู่กับ vi.mock('<path>/lib/core/supabase.js', ...) ดูตัวอย่างใน ApprovalPage.test.jsx
export function queryBuilder(resolveResult) {
  const state = { filters: [] };
  const builder = {};
  for (const method of ['select', 'in', 'order', 'eq', 'neq', 'limit', 'range', 'ilike', 'is', 'not', 'gte', 'lte', 'lt', 'gt', 'or']) {
    builder[method] = (...args) => {
      state.filters.push([method, ...args]);
      return builder;
    };
  }
  builder.single = () => Promise.resolve(resolveResult(state));
  builder.maybeSingle = () => Promise.resolve(resolveResult(state));
  builder.then = (resolve, reject) => Promise.resolve(resolveResult(state)).then(resolve, reject);
  return builder;
}
