import { describe, it, expect } from 'vitest';
import { skipReason, changeAccess } from './peopleBulk.js';

const ctx = { currentUserId: 'me', getUserRoles: (id) => (id === 'boss' ? ['admin'] : ['requester']) };

describe('changeAccess', () => {
  it('เพิ่มเฉพาะแผนกที่ยังไม่มี ไม่ลบของเดิม', async () => {
    const inserted = [];
    const client = {
      from: () => ({
        select: () => ({ eq: async () => ({ data: [{ department_id: 1 }], error: null }) }),
        insert: async (rows) => { inserted.push(...rows); return { error: null }; },
      }),
    };
    await changeAccess(client, { user_id: 'u' }, { add: [1, 2] });
    expect(inserted).toEqual([{ user_id: 'u', department_id: '2' }]);
  });
});

describe('skipReason', () => {
  it('ไม่เปลี่ยนบทบาทตนเองและผู้ดูแลระบบ', () => {
    expect(skipReason({ user_id: 'me' }, 'role', 'approver', ctx)).toBeTruthy();
    expect(skipReason({ user_id: 'boss' }, 'role', 'approver', ctx)).toBeTruthy();
    expect(skipReason({ user_id: 'u' }, 'role', 'approver', ctx)).toBe('');
  });
  it('ไม่ถอนแผนกหลัก และไม่เพิ่มแผนกซ้ำ', () => {
    const p = { department_id: 1, department_ids: ['2'] };
    expect(skipReason(p, 'removeDept', '1', ctx)).toBe('เป็นแผนกหลัก');
    expect(skipReason(p, 'addDept', '2', ctx)).toBeTruthy();
    expect(skipReason(p, 'removeDept', '2', ctx)).toBe('');
  });
});
