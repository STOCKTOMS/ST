import { describe, it, expect } from 'vitest';
import { planImport, IMPORT_HEADER } from './peopleImport.js';

describe('planImport', () => {
  it('เพิ่มเฉพาะรหัสใหม่ ข้ามรหัสซ้ำและแผนกที่ไม่รู้จัก', () => {
    const { ready, skipped } = planImport(
      [IMPORT_HEADER, ['001', 'สม ใจ ดี', 'คลัง', ''], ['001', 'ซ้ำ', '', ''], ['A1', 'มีแล้ว', '', ''], ['002', 'ข', 'ไม่มี', '']],
      { people: [{ employee_code: 'a1' }], departments: [{ id: 5, name: 'คลัง' }] },
    );
    expect(ready).toHaveLength(1);
    expect(ready[0]).toMatchObject({ employee_code: '001', first_name: 'สม', last_name: 'ใจ ดี', department_id: 5 });
    expect(skipped.map((s) => s.line)).toEqual([3, 4, 5]);
  });
});
