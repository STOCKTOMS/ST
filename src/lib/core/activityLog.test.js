import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATUS_LABELS } from './constants.js';

// activityLog.js เก็บสถานะไว้ในตัวแปรระดับไฟล์ (listener, cache, ตัวกันแจ้งซ้ำ) จึงโหลดไฟล์ใหม่ทุกเทสต์
// และใช้ fake timers เพื่อคุมช่วงกันแจ้งซ้ำ 1.5 วินาที

const DEFAULT_ROWS = () => ({
  stock_requests: [{ id: 'r1', request_no: 'REQ-1' }],
  stock_return_requests: [{ id: 'rr1', return_request_no: 'RET-1', request_id: 'r1' }],
  profiles: [{ user_id: 'u1', full_name: 'สมชาย' }],
  parts: [{ id: 'p1', part_code: 'P1', part_name: 'สกรู' }],
  departments: [{ id: 'd1', name: 'ผลิต' }],
  employee_directory: [{ id: 'e1', full_name: 'สมศรี' }],
});

function matches(row, filters) {
  return filters.every(([kind, a, b]) => {
    if (kind === 'eq') return row[a] === b;
    if (kind === 'in') return b.includes(row[a]);
    if (kind === 'match') return Object.entries(a).every(([k, v]) => row[k] === v);
    return true;
  });
}

function makeDb(overrides = {}) {
  return {
    rows: DEFAULT_ROWS(),
    mutationResult: {},
    rpcResults: {},
    fnResults: {},
    failSelect: false,
    selects: [],
    log: [],
    rpcCalls: [],
    onInvoke: null,
    ...overrides,
  };
}

function makeBuilder(db, table) {
  const state = { op: null, payload: null, filters: [] };
  const b = {};
  for (const op of ['insert', 'update', 'delete', 'upsert']) {
    b[op] = (payload) => {
      state.op = op;
      state.payload = payload;
      return b;
    };
  }
  b.select = () => {
    if (!state.op) state.op = 'select';
    return b;
  };
  for (const kind of ['eq', 'in', 'match']) {
    b[kind] = (...args) => {
      state.filters.push([kind, ...args]);
      return b;
    };
  }
  b.limit = () => b;
  b.then = (resolve, reject) =>
    Promise.resolve()
      .then(() => {
        if (state.op === 'select' || !state.op) {
          db.selects.push({ table, filters: [...state.filters] });
          if (db.failSelect) throw new Error('select failed');
          return { data: (db.rows[table] ?? []).filter((row) => matches(row, state.filters)), error: null };
        }
        db.log.push({ table, op: state.op, payload: state.payload, filters: [...state.filters] });
        if (state.op === 'delete') {
          db.rows[table] = (db.rows[table] ?? []).filter((row) => !matches(row, state.filters));
        }
        return db.mutationResult[table] ?? { data: null, error: null };
      })
      .then(resolve, reject);
  return b;
}

class FakeFunctionsClient {
  constructor(db) {
    this.db = db;
  }
  async invoke(name, options) {
    this.db.onInvoke?.(name, options);
    return this.db.fnResults[name] ?? { data: { success: true }, error: null };
  }
}

class FakeSupabase {
  constructor(db) {
    this.db = db;
  }
  from(table) {
    return makeBuilder(this.db, table);
  }
  rpc(fn, args) {
    this.db.rpcCalls.push([fn, args]);
    const result = this.db.rpcResults[fn] ?? { data: null, error: null };
    return { then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) };
  }
  get functions() {
    return new FakeFunctionsClient(this.db);
  }
}

async function setup(dbOverrides) {
  vi.resetModules();
  const mod = await import('./activityLog.js');
  const db = makeDb(dbOverrides);
  const sb = new FakeSupabase(db);
  const msgs = [];
  mod.installActivityTracking(sb);
  mod.setActivityListener((m) => msgs.push(m));
  const settle = async () => {
    for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
  };
  return { mod, db, sb, msgs, settle };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/* =========================
   notifyActivity / listener / กันแจ้งซ้ำ
========================= */

describe('notifyActivity และ listener', () => {
  it('เรียก listener ด้วยข้อความและหมวด (ค่าเริ่มต้น info)', async () => {
    const { mod, msgs } = await setup();
    mod.notifyActivity('ส่งออก PDF สำเร็จ');
    mod.notifyActivity('ลบแล้ว', 'delete');
    expect(msgs).toEqual([
      { message: 'ส่งออก PDF สำเร็จ', category: 'info' },
      { message: 'ลบแล้ว', category: 'delete' },
    ]);
  });

  it('ข้อความว่างไม่ถูกส่ง และไม่ใช่ listener → ไม่ throw', async () => {
    const { mod, msgs } = await setup();
    mod.notifyActivity('');
    mod.notifyActivity(null);
    expect(msgs).toEqual([]);
    mod.setActivityListener('ไม่ใช่ฟังก์ชัน');
    expect(() => mod.notifyActivity('x')).not.toThrow();
    mod.setActivityListener(null);
    expect(() => mod.notifyActivity('x')).not.toThrow();
  });

  it('notifyActivity ไม่กันแจ้งซ้ำ (ส่งตรง)', async () => {
    const { mod, msgs } = await setup();
    mod.notifyActivity('เดิม');
    mod.notifyActivity('เดิม');
    expect(msgs).toHaveLength(2);
  });

  it('ข้อความเดียวกันภายใน 1.5 วินาทีแจ้งครั้งเดียว แต่หลังพ้นช่วงแจ้งใหม่ได้', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('parts').insert({ part_code: 'P9', part_name: 'ก' });
    await sb.from('parts').insert({ part_code: 'P9', part_name: 'ก' });
    await settle();
    expect(msgs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1600);
    await sb.from('parts').insert({ part_code: 'P9', part_name: 'ก' });
    await settle();
    expect(msgs).toHaveLength(2);
  });

  it('ข้อความต่างกันแจ้งทั้งคู่', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('parts').insert({ part_code: 'A', part_name: 'ก' });
    await sb.from('parts').insert({ part_code: 'B', part_name: 'ข' });
    await settle();
    expect(msgs.map((m) => m.message)).toEqual(['เพิ่มสินค้า "A ก" สำเร็จ', 'เพิ่มสินค้า "B ข" สำเร็จ']);
  });
});

describe('installActivityTracking', () => {
  it('ติดตั้งซ้ำไม่ครอบซ้อน และ null ไม่ throw', async () => {
    const { mod, sb } = await setup();
    const wrappedFrom = sb.from;
    mod.installActivityTracking(sb);
    expect(sb.from).toBe(wrappedFrom);
    expect(() => mod.installActivityTracking(null)).not.toThrow();
  });

  it('ผลของคำสั่งที่ await ยังเหมือนเดิม และเรียกฐานข้อมูลจริงตามปกติ', async () => {
    const { db, sb } = await setup({ mutationResult: { parts: { data: [{ id: 9 }], error: null } } });
    const result = await sb.from('parts').insert({ part_code: 'A' });
    expect(result).toEqual({ data: [{ id: 9 }], error: null });
    expect(db.log).toEqual([{ table: 'parts', op: 'insert', payload: { part_code: 'A' }, filters: [] }]);
  });

  it('ตาราง user_notifications ไม่ถูกดักจับ (กันวนซ้ำ)', async () => {
    const { db, sb, msgs, settle } = await setup();
    await sb.from('user_notifications').insert({ message: 'x' });
    await settle();
    expect(msgs).toEqual([]);
    expect(db.log).toHaveLength(1);
  });

  it('การอ่าน (select) ไม่แจ้งเตือน', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('parts').select('*').eq('id', 'p1');
    await settle();
    expect(msgs).toEqual([]);
  });

  it('คำสั่งที่พลาด (error) ไม่แจ้งเตือน', async () => {
    const { sb, msgs, settle } = await setup({ mutationResult: { parts: { data: null, error: new Error('rls') } } });
    await sb.from('parts').insert({ part_code: 'A' });
    await settle();
    expect(msgs).toEqual([]);
  });

  it('listener ที่ throw ไม่กระทบผลของคำสั่งเดิม (เตือนใน console)', async () => {
    const { mod, sb, settle } = await setup({ mutationResult: { parts: { data: [{ id: 1 }], error: null } } });
    mod.setActivityListener(() => {
      throw new Error('listener พัง');
    });
    const result = await sb.from('parts').insert({ part_code: 'A' });
    await settle();
    expect(result.data).toEqual([{ id: 1 }]);
    expect(console.warn).toHaveBeenCalledWith('Activity tracking error:', expect.any(Error));
  });
});

/* =========================
   insert / update / delete / upsert
========================= */

describe('ข้อความของการเพิ่ม/แก้ไข/ลบ', () => {
  it('insert → หมวด create, ใช้ข้อมูลจากคำสั่ง', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('parts').insert({ part_code: 'P1', part_name: 'สกรู' });
    await settle();
    expect(msgs).toEqual([{ message: 'เพิ่มสินค้า "P1 สกรู" สำเร็จ', category: 'create' }]);
  });

  it('update ที่ไม่ได้ select กลับ: ดึงแถวมาระบุรายการ + แสดงชื่อฟิลด์ที่แก้ (ค่าใหม่ทับค่าเดิม)', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('parts').update({ part_name: 'น็อต' }).eq('id', 'p1');
    await settle();
    expect(msgs).toEqual([{ message: 'แก้ไขสินค้า "P1 น็อต" (แก้ไข: ชื่อสินค้า) สำเร็จ', category: 'update' }]);
  });

  it('update ฟิลด์ที่ไม่มีชื่อภาษาไทยไม่แสดงวงเล็บ', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('parts').update({ internal_flag: true }).eq('id', 'p1');
    await settle();
    expect(msgs[0].message).toBe('แก้ไขสินค้า "P1 สกรู" สำเร็จ');
  });

  it('delete → ดึงแถวก่อนลบจริง จึงรู้ว่าลบอะไร (หมวด delete)', async () => {
    const { db, sb, msgs, settle } = await setup();
    await sb.from('departments').delete().eq('id', 'd1');
    await settle();
    expect(db.rows.departments).toEqual([]);
    expect(msgs).toEqual([{ message: 'ลบแผนก "ผลิต" สำเร็จ', category: 'delete' }]);
  });

  it('delete: ดึงข้อมูลก่อนลบพลาด → ยังลบตามปกติและแจ้งแบบไม่มีชื่อ', async () => {
    const { db, sb, msgs, settle } = await setup({ failSelect: true });
    await sb.from('departments').delete().eq('id', 'd1');
    await settle();
    expect(db.log.filter((l) => l.op === 'delete')).toHaveLength(1);
    expect(msgs[0].message).toBe('ลบแผนก สำเร็จ');
  });

  it('upsert → "บันทึก" หมวด update', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('warehouses').upsert({ name: 'คลังA' });
    await settle();
    expect(msgs).toEqual([{ message: 'บันทึกคลังสินค้า "คลังA" สำเร็จ', category: 'update' }]);
  });

  it('ตารางที่ไม่รู้จักใช้คำว่า "ข้อมูล"', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('mystery_table').insert({ a: 1 });
    await settle();
    expect(msgs[0].message).toBe('เพิ่มข้อมูล สำเร็จ');
  });

  it('หลายรายการ: นับจากความยาวอาร์เรย์ / ผลที่ได้กลับ / ตัวกรอง in', async () => {
    const a = await setup();
    await a.sb.from('parts').insert([{ part_code: 'A' }, { part_code: 'B' }, { part_code: 'C' }]);
    await a.settle();
    expect(a.msgs[0].message).toBe('เพิ่มสินค้า 3 รายการ สำเร็จ');

    const b = await setup({ mutationResult: { parts: { data: [{ id: 1 }, { id: 2 }], error: null } } });
    await b.sb.from('parts').insert({ part_code: 'A' }).select();
    await b.settle();
    expect(b.msgs[0].message).toBe('เพิ่มสินค้า 2 รายการ สำเร็จ');

    const c = await setup();
    await c.sb.from('parts').update({ unit: 'ชิ้น' }).in('id', ['p1', 'p2', 'p3', 'p4']);
    await c.settle();
    expect(c.msgs[0].message).toBe('แก้ไขสินค้า 4 รายการ สำเร็จ');
  });

  it('หลายรายการในใบเบิก: บอกเลขที่ใบเบิกต้นทาง', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('stock_request_items').insert([{ request_id: 'r1' }, { request_id: 'r1' }]);
    await settle();
    expect(msgs[0].message).toBe('เพิ่มรายการในใบเบิก 2 รายการ ในใบเบิก เลขที่ REQ-1 สำเร็จ');
  });

  it('รายการเดียวในใบคืนของ: บอกเลขที่ใบคืนและใบเบิก', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('stock_return_request_items').insert({ return_request_id: 'rr1' });
    await settle();
    expect(msgs[0].message).toBe('เพิ่มรายการในใบคืนของ ในใบคืนของ เลขที่ RET-1 (ใบเบิก REQ-1) สำเร็จ');
  });

  it('หาใบเบิกต้นทางไม่เจอ → ไม่ใส่ส่วนอ้างอิง', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('stock_issues').insert({ request_id: 'ไม่มี' });
    await settle();
    expect(msgs[0].message).toBe('เพิ่มการจ่ายวัสดุ สำเร็จ');
  });

  it('จำเลขที่ใบเบิกไว้ ไม่ดึงซ้ำเมื่อถามเลขเดิม', async () => {
    const { db, sb, settle } = await setup();
    await sb.from('stock_issues').insert({ request_id: 'r1' });
    await settle();
    await vi.advanceTimersByTimeAsync(1600);
    await sb.from('stock_returns').insert({ request_id: 'r1' });
    await settle();
    expect(db.selects.filter((s) => s.table === 'stock_requests')).toHaveLength(1);
  });

  it('แคชเลขที่ใบเบิกเก็บไม่เกิน 200 รายการ (ตัวเก่าสุดถูกทิ้ง จึงดึงใหม่)', async () => {
    const rows = Array.from({ length: 201 }, (_, i) => ({ id: `q${i}`, request_no: `NO-${i}` }));
    const { db, sb, settle } = await setup({ rows: { ...DEFAULT_ROWS(), stock_requests: rows } });
    for (let i = 0; i < 201; i += 1) {
      await sb.from('stock_issues').insert({ request_id: `q${i}` });
      await settle();
    }
    const fetchesOf = (id) => db.selects.filter((s) => s.table === 'stock_requests' && s.filters.some((f) => f[2] === id)).length;
    expect(fetchesOf('q0')).toBe(1);
    await sb.from('stock_issues').insert({ request_id: 'q200' }); // ยังอยู่ในแคช
    await sb.from('stock_issues').insert({ request_id: 'q0' }); // ถูกทิ้งไปแล้ว
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect(fetchesOf('q200')).toBe(1);
    expect(fetchesOf('q0')).toBe(2);
  });

  it('แผนก: เปิด/ปิดใช้งานอย่างเดียวมีข้อความเฉพาะ', async () => {
    const off = await setup();
    await off.sb.from('departments').update({ is_active: false }).eq('id', 'd1');
    await off.settle();
    expect(off.msgs[0].message).toBe('ปิดใช้งานแผนก "ผลิต" สำเร็จ');

    const on = await setup();
    await on.sb.from('departments').update({ is_active: true }).eq('id', 'd1');
    await on.settle();
    expect(on.msgs[0].message).toBe('เปิดใช้งานแผนก "ผลิต" สำเร็จ');
  });

  it('แผนก: แก้ is_active พร้อมฟิลด์อื่น ใช้ข้อความทั่วไป', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('departments').update({ is_active: true, name: 'ใหม่' }).eq('id', 'd1');
    await settle();
    expect(msgs[0].message).toBe('แก้ไขแผนก "ใหม่" (แก้ไข: ชื่อ) สำเร็จ');
  });

  it('ข้อมูลผู้ใช้ (profiles)', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('profiles').update({ full_name: 'สมชาย ใหม่', position: 'หัวหน้า' }).eq('user_id', 'u1');
    await settle();
    expect(msgs[0].message).toBe('แก้ไขข้อมูลผู้ใช้ "สมชาย ใหม่" (แก้ไข: ชื่อ-สกุล, ตำแหน่ง) สำเร็จ');
  });
});

describe('ใบเบิก / ใบคืนของ', () => {
  it('เปลี่ยนสถานะใบเบิก ใช้ชื่อสถานะภาษาไทย (สถานะที่ไม่รู้จักแสดงตามที่ส่ง)', async () => {
    const a = await setup();
    await a.sb.from('stock_requests').update({ status: 'approved' }).eq('id', 'r1');
    await a.settle();
    expect(a.msgs[0].message).toBe(`เปลี่ยนสถานะใบเบิก เลขที่ REQ-1 เป็น "${STATUS_LABELS.approved}" สำเร็จ`);

    const b = await setup();
    await b.sb.from('stock_requests').update({ status: 'strange' }).eq('id', 'r1');
    await b.settle();
    expect(b.msgs[0].message).toBe('เปลี่ยนสถานะใบเบิก เลขที่ REQ-1 เป็น "strange" สำเร็จ');
  });

  it('ใบเบิกที่แก้ไม่ใช่สถานะ ใช้ข้อความทั่วไป', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('stock_requests').update({ job_name: 'ซ่อมปั๊ม' }).eq('id', 'r1');
    await settle();
    expect(msgs[0].message).toBe('แก้ไขใบเบิก เลขที่ REQ-1 (แก้ไข: ชื่องาน) สำเร็จ');
  });

  it.each([
    ['received', 'ยืนยันรับคืนของ'],
    ['rejected', 'ไม่รับคืนของ'],
    ['not_received', 'ไม่รับคืนของ'],
    ['cancelled', 'ยกเลิก'],
    ['pending', 'ตั้งสถานะรอตรวจรับ'],
  ])('สถานะใบคืนของ %s → "%s" ตามใบคืนของ พร้อมเลขที่ใบคืนและใบเบิก', async (status, verb) => {
    const { sb, msgs, settle } = await setup();
    await sb.from('stock_return_requests').update({ status }).eq('id', 'rr1');
    await settle();
    expect(msgs[0].message).toBe(`${verb}ตามใบคืนของ เลขที่ RET-1 ในใบเบิก เลขที่ REQ-1 สำเร็จ`);
  });

  it('ใบคืนของ: แนบหมายเหตุ (ตัดที่ 60 ตัวอักษร)', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('stock_return_requests').update({ status: 'rejected', response_note: 'ก'.repeat(80) }).eq('id', 'rr1');
    await settle();
    expect(msgs[0].message).toBe(`ไม่รับคืนของตามใบคืนของ เลขที่ RET-1 ในใบเบิก เลขที่ REQ-1 (หมายเหตุ: ${'ก'.repeat(60)}) สำเร็จ`);
  });

  it('ใบคืนของ: สถานะที่ไม่รู้จัก → "แก้ไขสถานะใบคืนของ ... เป็น สถานะใหม่"', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('stock_return_requests').update({ status: 'weird' }).eq('id', 'rr1');
    await settle();
    expect(msgs[0].message).toBe('แก้ไขสถานะใบคืนของ เลขที่ RET-1 เป็น "สถานะใหม่" ในใบเบิก เลขที่ REQ-1 สำเร็จ');
  });

  it('ใบคืนของที่ไม่มีเลขที่: ใช้เลขที่ที่หน้าเว็บบอกไว้ (rememberReturnNo)', async () => {
    const { mod, sb, msgs, settle } = await setup({
      rows: { ...DEFAULT_ROWS(), stock_return_requests: [{ id: 'rr9', request_id: 'r1' }] },
    });
    mod.rememberReturnNo('rr9', 'RET-CACHE');
    await sb.from('stock_return_requests').update({ status: 'received' }).eq('id', 'rr9');
    await settle();
    expect(msgs[0].message).toBe('ยืนยันรับคืนของตามใบคืนของ เลขที่ RET-CACHE ในใบเบิก เลขที่ REQ-1 สำเร็จ');
  });

  it('ใบคืนของที่ไม่มีเลขที่เลย: ใช้ id ย่อ 8 ตัวแรก', async () => {
    const { sb, msgs, settle } = await setup({
      rows: { ...DEFAULT_ROWS(), stock_return_requests: [{ id: 'abcdefgh-1234', request_id: 'r1' }] },
    });
    await sb.from('stock_return_requests').update({ status: 'received' }).eq('id', 'abcdefgh-1234');
    await settle();
    expect(msgs[0].message).toBe('ยืนยันรับคืนของตามใบคืนของ ใบคืน abcdefgh ในใบเบิก เลขที่ REQ-1 สำเร็จ');
  });

  it('rememberReturnNo ไม่จำเมื่อ id หรือเลขที่ว่าง', async () => {
    const { mod, sb, msgs, settle } = await setup({
      rows: { ...DEFAULT_ROWS(), stock_return_requests: [{ id: 'rr8', request_id: 'r1' }] },
    });
    mod.rememberReturnNo('rr8', '');
    mod.rememberReturnNo('', 'X');
    await sb.from('stock_return_requests').update({ status: 'received' }).eq('id', 'rr8');
    await settle();
    expect(msgs[0].message).toContain('ใบคืน rr8');
  });
});

describe('ผู้ใช้ / บทบาท / ลายเซ็น / สิทธิ์', () => {
  it('บทบาทผู้ใช้: ชื่อบทบาทภาษาไทย และบทบาทที่ไม่รู้จักแสดงตามที่ส่ง', async () => {
    const a = await setup();
    await a.sb.from('user_roles').insert({ user_id: 'u1', role: 'admin' });
    await a.settle();
    expect(a.msgs[0]).toEqual({ message: 'เพิ่มบทบาทผู้ใช้ "สมชาย" เป็น "ผู้ดูแลระบบ" สำเร็จ', category: 'create' });

    const b = await setup();
    await b.sb.from('user_roles').insert({ user_id: 'u1', role: 'guest' });
    await b.settle();
    expect(b.msgs[0].message).toBe('เพิ่มบทบาทผู้ใช้ "สมชาย" เป็น "guest" สำเร็จ');
  });

  it('บทบาทผู้ใช้: ไม่รู้ผู้ใช้ ก็ยังแจ้งได้', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('user_roles').insert({ role: 'approver' });
    await settle();
    expect(msgs[0].message).toBe('เพิ่มบทบาทผู้ใช้ เป็น "ผู้อนุมัติใบเบิก" สำเร็จ');
  });

  it('ลบบทบาท: ดึงแถวก่อนลบเพื่อรู้ว่าเป็นของใคร', async () => {
    const { sb, msgs, settle } = await setup({ rows: { ...DEFAULT_ROWS(), user_roles: [{ id: 1, user_id: 'u1', role: 'approver' }] } });
    await sb.from('user_roles').delete().eq('user_id', 'u1');
    await settle();
    expect(msgs[0].message).toBe('ลบบทบาทผู้ใช้ "สมชาย" เป็น "ผู้อนุมัติใบเบิก" สำเร็จ');
  });

  it.each(['user_signatures', 'signatures'])('ลายเซ็น (%s): บันทึก/ลบ พร้อมชื่อเจ้าของ', async (table) => {
    const save = await setup();
    await save.sb.from(table).upsert({ user_id: 'u1' });
    await save.settle();
    expect(save.msgs[0].message).toBe('บันทึกลายเซ็นของ "สมชาย" สำเร็จ');

    const del = await setup({ rows: { ...DEFAULT_ROWS(), [table]: [{ user_id: 'u1' }] } });
    await del.sb.from(table).delete().eq('user_id', 'u1');
    await del.settle();
    expect(del.msgs[0].message).toBe('ลบลายเซ็นของ "สมชาย" สำเร็จ');
  });

  it('ลายเซ็นที่ไม่รู้เจ้าของ → ไม่ใส่ชื่อ', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('user_signatures').insert({ image: 'x' });
    await settle();
    expect(msgs[0].message).toBe('บันทึกลายเซ็น สำเร็จ');
  });

  it('สิทธิ์แผนก: การลบไม่แจ้ง (ระบบลบแล้วเพิ่มใหม่ทุกครั้ง) แจ้งเฉพาะตอนเพิ่ม พร้อมจำนวนแผนก', async () => {
    const del = await setup();
    await del.sb.from('employee_department_access').delete().eq('user_id', 'u1');
    await del.settle();
    expect(del.msgs).toEqual([]);

    const add = await setup();
    await add.sb.from('employee_department_access').insert([{ user_id: 'u1', department_id: 'd1' }, { user_id: 'u1', department_id: 'd2' }]);
    await add.settle();
    expect(add.msgs[0].message).toBe('กำหนดสิทธิ์แผนกของ "สมชาย" (2 แผนก) สำเร็จ');
  });

  it('สิทธิ์แผนกที่ไม่รู้ผู้ใช้ → "ผู้ใช้"', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.from('employee_department_access').insert({ department_id: 'd1' });
    await settle();
    expect(msgs[0].message).toBe('กำหนดสิทธิ์แผนกของผู้ใช้ (1 แผนก) สำเร็จ');
  });

  it('สิทธิ์แผนกในทะเบียนพนักงาน: หาชื่อจากทะเบียน (ไม่เจอ → ผู้ใช้) และการลบไม่แจ้ง', async () => {
    const found = await setup();
    await found.sb.from('employee_directory_department_access').insert({ directory_id: 'e1', department_id: 'd1' });
    await found.settle();
    expect(found.msgs[0].message).toBe('กำหนดสิทธิ์แผนกของ "สมศรี" (1 แผนก) สำเร็จ');

    const missing = await setup();
    await missing.sb.from('employee_directory_department_access').insert({ directory_id: 'ไม่มี', department_id: 'd1' });
    await missing.settle();
    expect(missing.msgs[0].message).toBe('กำหนดสิทธิ์แผนกของผู้ใช้ (1 แผนก) สำเร็จ');

    const del = await setup();
    await del.sb.from('employee_directory_department_access').delete().eq('directory_id', 'e1');
    await del.settle();
    expect(del.msgs).toEqual([]);
  });

  it('ลายเซ็นในทะเบียนพนักงาน / Push / รูปแนบ', async () => {
    const sig = await setup();
    await sig.sb.from('employee_directory_signatures').upsert({ directory_id: 'e1' });
    await sig.settle();
    expect(sig.msgs[0].message).toBe('บันทึกลายเซ็นในทะเบียนพนักงาน สำเร็จ');

    const sigDel = await setup();
    await sigDel.sb.from('employee_directory_signatures').delete().eq('directory_id', 'e1');
    await sigDel.settle();
    expect(sigDel.msgs[0].message).toBe('ลบลายเซ็นในทะเบียนพนักงาน สำเร็จ');

    const on = await setup();
    await on.sb.from('push_subscriptions').insert({ endpoint: 'x' });
    await on.settle();
    expect(on.msgs[0].message).toBe('เปิดการแจ้งเตือนผ่านเบราว์เซอร์ (Push) สำเร็จ');

    const off = await setup();
    await off.sb.from('push_subscriptions').delete().eq('endpoint', 'x');
    await off.settle();
    expect(off.msgs[0].message).toBe('ปิดการแจ้งเตือนผ่านเบราว์เซอร์ (Push) สำเร็จ');

    const photos = await setup();
    await photos.sb.from('request_photos').insert([{ storage_path: 'a' }, { storage_path: 'b' }, { storage_path: 'c' }]);
    await photos.settle();
    expect(photos.msgs[0].message).toBe('แนบรูปประกอบเอกสาร 3 รูป สำเร็จ');
  });
});

/* =========================
   rpc
========================= */

describe('rpc', () => {
  const ITEMS2 = [{}, {}];
  const cases = [
    ['create_stock_request', { p_job_name: 'ซ่อมปั๊ม', p_items: ITEMS2 }, { data: { request_no: 'REQ-5' } }, 'ส่งใบเบิก เลขที่ REQ-5 (งาน: ซ่อมปั๊ม, 2 รายการ) สำเร็จ', 'create'],
    ['create_stock_request', {}, { data: [{ request_no: 'REQ-6' }] }, 'ส่งใบเบิก เลขที่ REQ-6 สำเร็จ', 'create'],
    ['create_stock_request', {}, { data: null }, 'ส่งใบเบิก สำเร็จ', 'create'],
    ['decide_stock_request', { p_request_id: 'r1', p_action: 'approved', p_comment: 'ok' }, {}, 'อนุมัติใบเบิก เลขที่ REQ-1 (ความเห็น: ok) สำเร็จ', 'update'],
    ['decide_stock_request', { p_request_id: 'r1', p_action: 'rejected' }, {}, 'ไม่อนุมัติใบเบิก เลขที่ REQ-1 สำเร็จ', 'update'],
    ['decide_stock_request', { p_request_id: 'r1', p_action: 'other' }, {}, 'ดำเนินการใบเบิก เลขที่ REQ-1 สำเร็จ', 'update'],
    ['decide_stock_request', { p_request_id: 'ไม่มี', p_action: 'approved' }, {}, 'อนุมัติใบเบิก สำเร็จ', 'update'],
    ['cancel_stock_request', { p_request_id: 'r1', p_reason: 'สั่งผิด' }, {}, 'ยกเลิกใบเบิก เลขที่ REQ-1 (เหตุผล: สั่งผิด) สำเร็จ', 'update'],
    ['update_stock_request', { p_request_id: 'r1', p_items: ITEMS2 }, {}, 'แก้ไขใบเบิก เลขที่ REQ-1 (2 รายการ) สำเร็จ', 'update'],
    ['receive_stock_return', { p_request_id: 'r1', p_items: [{}] }, {}, 'รับคืนวัสดุเข้าคลังตามใบเบิก เลขที่ REQ-1 (1 รายการ) สำเร็จ', 'update'],
    ['create_return_request', { p_request_id: 'r1', p_items: ITEMS2 }, { data: { return_request_no: 'RET-2' } }, 'สร้างใบคืนของ เลขที่ RET-2 (ใบเบิก REQ-1, 2 รายการ) สำเร็จ', 'create'],
    ['create_return_for_approval', { p_request_id: 'r1', p_items: [{}] }, { data: { result_return_request_no: 'RET-3' } }, 'ส่งใบคืนของ เลขที่ RET-3 (ใบเบิก REQ-1, 1 รายการ) เพื่อขออนุมัติสำเร็จ', 'create'],
    ['decide_return_approval', { p_action: 'approved' }, { data: [{ result_return_request_no: 'RET-3' }] }, 'อนุมัติใบคืนของ เลขที่ RET-3 สำเร็จ', 'update'],
    ['decide_return_approval', { p_action: 'rejected' }, { data: null }, 'ไม่อนุมัติใบคืนของ สำเร็จ', 'update'],
    ['create_return_and_restock', { p_request_id: 'r1', p_items: ITEMS2 }, { data: { return_request_no: 'RET-4' } }, 'สร้างใบคืนของ เลขที่ RET-4 (ใบเบิก REQ-1, 2 รายการ) และเพิ่มสต็อกสำเร็จ', 'create'],
    ['cancel_return_request', { p_return_request_id: 'rr1', p_reason: 'ผิด' }, {}, 'ยกเลิกใบคืนของ เลขที่ RET-1 (ใบเบิก REQ-1) (เหตุผล: ผิด) สำเร็จ', 'update'],
    ['update_return_request', { p_return_request_id: 'rr1', p_items: ITEMS2 }, {}, 'แก้ไขใบคืนของ เลขที่ RET-1 (ใบเบิก REQ-1) (2 รายการ) สำเร็จ', 'update'],
    ['create_stock_request_draft', { p_job_name: 'x', p_items: [{}] }, { data: { request_no: 'REQ-D' } }, 'บันทึกฉบับร่างใบเบิก เลขที่ REQ-D (งาน: x, 1 รายการ) สำเร็จ', 'create'],
    ['submit_stock_request_draft', { p_request_id: 'r1' }, {}, 'ส่งฉบับร่างใบเบิก เลขที่ REQ-1 เพื่อขออนุมัติ สำเร็จ', 'update'],
    ['issue_stock_request', { p_request_id: 'r1', p_items: [{}, {}, {}] }, {}, 'จ่ายวัสดุและตัดสต็อกตามใบเบิก เลขที่ REQ-1 (3 รายการ) สำเร็จ', 'update'],
    ['receive_stock_return_and_close', { p_request_id: 'r1', p_items: [{}] }, {}, 'รับคืนวัสดุเข้าคลังและปิดใบคืนของตามใบเบิก เลขที่ REQ-1 (1 รายการ) สำเร็จ', 'update'],
    ['save_return_draft', { p_request_id: 'r1', p_items: [{}] }, {}, 'บันทึกฉบับร่างใบคืนของ อ้างอิงใบเบิก REQ-1 (1 รายการ) สำเร็จ', 'update'],
    ['submit_return_draft', { p_draft_id: 'd' }, { data: [{ return_request_no: 'RET-7' }] }, 'ส่งฉบับร่างเป็นใบคืนของ เลขที่ RET-7 เพื่อขออนุมัติ สำเร็จ', 'update'],
    ['delete_return_draft', { p_draft_id: 'd' }, {}, 'ลบฉบับร่างใบคืนของ สำเร็จ', 'update'],
    ['create_line_link_code', undefined, {}, 'สร้างรหัสเชื่อมต่อ LINE สำเร็จ', 'create'],
    ['create_purchase_request', { p_items: ITEMS2 }, { data: { pr_no: 'PR-1' } }, 'สร้างใบขอซื้อ เลขที่ PR-1 (2 รายการ) สำเร็จ', 'create'],
    ['adjust_stock', { p_part_id: 'p1', p_mode: 'receive' }, {}, 'บันทึกรับสินค้าเข้าคลัง สินค้า "P1 สกรู" สำเร็จ', 'update'],
    ['adjust_stock', { p_part_id: 'p1', p_mode: 'adjust' }, {}, 'ปรับยอดสต็อก สินค้า "P1 สกรู" สำเร็จ', 'update'],
    ['adjust_stock', { p_part_id: 'p1' }, {}, 'บันทึกรับเข้า/ปรับยอดสต็อก สินค้า "P1 สกรู" สำเร็จ', 'update'],
    ['adjust_stock', { p_mode: 'adjust' }, {}, 'ปรับยอดสต็อก สำเร็จ', 'update'],
  ];

  it.each(cases)('%s %j → %s', async (fn, args, result, expected, category) => {
    const { sb, msgs, db, settle } = await setup();
    db.rpcResults[fn] = { data: result.data ?? null, error: null };
    await sb.rpc(fn, args);
    await settle();
    expect(msgs).toEqual([{ message: expected, category }]);
  });

  it('เรียก rpc โดยไม่ส่ง args (undefined) ก็ยังแจ้งได้ ไม่ล้ม', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.rpc('create_stock_request');
    await settle();
    expect(msgs).toEqual([{ message: 'ส่งใบเบิก สำเร็จ', category: 'create' }]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('ตัดข้อความยาวที่ 40/60 ตัวอักษร พร้อม …', async () => {
    const a = await setup();
    await a.sb.rpc('create_stock_request', { p_job_name: 'ก'.repeat(50) });
    await a.settle();
    expect(a.msgs[0].message).toBe(`ส่งใบเบิก (งาน: ${'ก'.repeat(40)}…) สำเร็จ`);

    const b = await setup();
    await b.sb.rpc('cancel_stock_request', { p_request_id: 'r1', p_reason: 'ข'.repeat(70) });
    await b.settle();
    expect(b.msgs[0].message).toBe(`ยกเลิกใบเบิก เลขที่ REQ-1 (เหตุผล: ${'ข'.repeat(60)}…) สำเร็จ`);
  });

  it('rpc ที่ไม่มีข้อความเฉพาะ: ใช้พารามิเตอร์ที่รู้จัก', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.rpc('mystery_action', { p_request_id: 'r1', p_return_request_id: 'rr1', p_part_id: 'p1' });
    await settle();
    expect(msgs).toEqual([{ message: 'ดำเนินการในระบบ ใบเบิก เลขที่ REQ-1 ใบคืนของ เลขที่ RET-1 สินค้า "P1 สกรู" สำเร็จ', category: 'update' }]);
  });

  it('rpc ไม่มีพารามิเตอร์ที่รู้จัก / ไม่มี args เลย', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.rpc('mystery_action');
    await sb.rpc('other_action', { x: 1 });
    await settle();
    expect(msgs).toEqual([{ message: 'ดำเนินการในระบบ สำเร็จ', category: 'update' }]);
  });

  it('rpc ที่ไม่รู้จักแต่ชื่อขึ้นต้น create → หมวด create', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.rpc('create_something_new', {});
    await settle();
    expect(msgs[0].category).toBe('create');
  });

  it.each([
    'purge_my_stale_drafts',
    'record_receive_details',
    'count_rows_by_status',
    'get_stock_summary',
    'list_parts',
    'search_parts',
    'fetch_x',
    'find_x',
    'check_x',
    'is_admin',
    'has_role',
    'can_approve',
    'load_x',
    'read_x',
    'stat_x',
    'summary_x',
    'report_x',
  ])('rpc %s เงียบ (อ่านอย่างเดียว/เบื้องหลัง) แต่ยังเรียกจริงและคืนผลเดิม', async (fn) => {
    const { sb, msgs, db, settle } = await setup();
    db.rpcResults[fn] = { data: [{ ok: 1 }], error: null };
    await expect(sb.rpc(fn, { a: 1 })).resolves.toEqual({ data: [{ ok: 1 }], error: null });
    await settle();
    expect(msgs).toEqual([]);
    expect(db.rpcCalls).toEqual([[fn, { a: 1 }]]);
  });

  it('ชื่อที่ขึ้นต้นคล้าย prefix แต่ไม่มี _ (เช่น counter_x, issue_x) ไม่ถูกมองว่าอ่านอย่างเดียว', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.rpc('counter_reset', {});
    await sb.rpc('issue_something', {});
    await settle();
    expect(msgs).toHaveLength(1); // ข้อความทั่วไปเหมือนกัน จึงถูกรวมเป็นครั้งเดียว
    expect(msgs[0].message).toBe('ดำเนินการในระบบ สำเร็จ');
  });

  it('rpc ที่พลาด (error) ไม่แจ้ง', async () => {
    const { sb, msgs, db, settle } = await setup();
    db.rpcResults.issue_stock_request = { data: null, error: new Error('stock not enough') };
    await sb.rpc('issue_stock_request', { p_request_id: 'r1' });
    await settle();
    expect(msgs).toEqual([]);
  });
});

/* =========================
   Edge Functions
========================= */

describe('Edge Functions', () => {
  it.each(['login-with-username', 'ai-parse-request'])('%s เงียบ และคืนผลเดิม', async (name) => {
    const { sb, msgs, db, settle } = await setup();
    db.fnResults[name] = { data: { token: 't' }, error: null };
    await expect(sb.functions.invoke(name, { body: {} })).resolves.toEqual({ data: { token: 't' }, error: null });
    await settle();
    expect(msgs).toEqual([]);
  });

  it('ลบบัญชี: ดึงชื่อก่อนลบ (หลังลบจะหาไม่เจอ) หมวด delete', async () => {
    const { sb, msgs, db, settle } = await setup();
    db.onInvoke = (name) => {
      if (name === 'admin-delete-user') db.rows.profiles = [];
    };
    await sb.functions.invoke('admin-delete-user', { body: { user_id: 'u1' } });
    await settle();
    expect(msgs).toEqual([{ message: 'ลบบัญชีผู้ใช้ "สมชาย" สำเร็จ', category: 'delete' }]);
  });

  it('ลบบัญชีที่ไม่มี user_id → ไม่ใส่ชื่อ', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.functions.invoke('admin-delete-user', { body: {} });
    await settle();
    expect(msgs[0].message).toBe('ลบบัญชีผู้ใช้ สำเร็จ');
  });

  it('เชิญพนักงาน: ชื่อ แผนก บทบาท (หมวด create)', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.functions.invoke('invite-employee', { body: { full_name: 'สมศรี', role: 'approver', department_id: 'd1' } });
    await settle();
    expect(msgs).toEqual([{ message: 'สร้างบัญชีพนักงาน "สมศรี" แผนก ผลิต บทบาท ผู้อนุมัติใบเบิก สำเร็จ', category: 'create' }]);
  });

  it('เชิญพนักงาน: ข้อมูลน้อย / แผนกหาไม่เจอ / บทบาทที่ไม่รู้จัก', async () => {
    const a = await setup();
    await a.sb.functions.invoke('invite-employee', { body: {} });
    await a.settle();
    expect(a.msgs[0].message).toBe('สร้างบัญชีพนักงาน สำเร็จ');

    const b = await setup();
    await b.sb.functions.invoke('invite-employee', { body: { full_name: 'ก', role: 'custom', department_id: 'ไม่มี' } });
    await b.settle();
    expect(b.msgs[0].message).toBe('สร้างบัญชีพนักงาน "ก" บทบาท custom สำเร็จ');
  });

  it.each([
    [{ action: 'update_password', user_id: 'u1' }, 'เปลี่ยนรหัสผ่านของผู้ใช้ "สมชาย" สำเร็จ', 'update'],
    [{ action: 'update_role', user_id: 'u1', new_role: 'store_head' }, 'เปลี่ยนบทบาทของผู้ใช้ "สมชาย" เป็น "ผู้อนุมัติจ่ายของหรือรับคืน" สำเร็จ', 'update'],
    [{ action: 'update_role', user_id: 'u1' }, 'เปลี่ยนบทบาทของผู้ใช้ "สมชาย" สำเร็จ', 'update'],
    [{ action: 'create_login', username: 'somchai' }, 'สร้างบัญชี Login ให้พนักงาน "somchai" สำเร็จ', 'create'],
    [{ action: 'create_login' }, 'สร้างบัญชี Login ให้พนักงาน สำเร็จ', 'create'],
    [{ action: 'activate', user_id: 'u1' }, 'เปิดใช้งานบัญชีผู้ใช้ "สมชาย" สำเร็จ', 'update'],
    [{ action: 'deactivate', user_id: 'u1' }, 'ปิดใช้งานบัญชีผู้ใช้ "สมชาย" สำเร็จ', 'update'],
    [{ action: 'something_else', user_id: 'u1' }, 'จัดการผู้ใช้ "สมชาย" สำเร็จ', 'update'],
    [{ action: 'activate' }, 'เปิดใช้งานบัญชีผู้ใช้ สำเร็จ', 'update'],
  ])('admin-manage-user %j', async (body, expected, category) => {
    const { sb, msgs, settle } = await setup();
    await sb.functions.invoke('admin-manage-user', { body });
    await settle();
    expect(msgs).toEqual([{ message: expected, category }]);
  });

  it('ฟังก์ชันอื่น → ข้อความทั่วไป หมวด update', async () => {
    const { sb, msgs, settle } = await setup();
    await sb.functions.invoke('line-push', { body: {} });
    await settle();
    expect(msgs).toEqual([{ message: 'ดำเนินการในระบบ สำเร็จ', category: 'update' }]);
  });

  it('ฟังก์ชันที่พลาด (error) หรือ success เป็น false ไม่แจ้ง แต่คืนผลเดิม', async () => {
    const { sb, msgs, db, settle } = await setup();
    db.fnResults['admin-manage-user'] = { data: null, error: new Error('forbidden') };
    db.fnResults['admin-delete-user'] = { data: { success: false }, error: null };
    await expect(sb.functions.invoke('admin-manage-user', { body: { action: 'activate' } })).resolves.toMatchObject({ error: expect.any(Error) });
    await expect(sb.functions.invoke('admin-delete-user', { body: { user_id: 'u1' } })).resolves.toEqual({ data: { success: false }, error: null });
    await settle();
    expect(msgs).toEqual([]);
  });

  it('รองรับ supabase ที่ functions เป็น property ธรรมดา (ไม่ใช่ getter)', async () => {
    vi.resetModules();
    const mod = await import('./activityLog.js');
    const db = makeDb();
    const sb = { from: (t) => makeBuilder(db, t), functions: new FakeFunctionsClient(db) };
    const msgs = [];
    mod.installActivityTracking(sb);
    mod.setActivityListener((m) => msgs.push(m));
    await sb.functions.invoke('admin-manage-user', { body: { action: 'deactivate', user_id: 'u1' } });
    for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
    expect(msgs[0].message).toBe('ปิดใช้งานบัญชีผู้ใช้ "สมชาย" สำเร็จ');
  });
});
