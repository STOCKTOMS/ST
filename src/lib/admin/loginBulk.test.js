import { describe, it, expect } from 'vitest';
import { planLogins, makePassword } from './loginBulk.js';

describe('loginBulk', () => {
  it('Username ไม่ซ้ำกับบัญชีเดิมและในชุดเดียวกัน', () => {
    const make = (id) => ({ isDirectoryOnly: true, directory_id: id, full_name: id, directoryRecord: { username: 'somchai.j' } });
    const targets = [make('a'), make('b')];
    const plan = planLogins(targets, [...targets, { login_username: 'somchai.j' }]);
    expect(plan.map((p) => p.username)).toEqual(['somchai.j2', 'somchai.j3']);
  });
  it('รหัสผ่านไม่ขึ้นต้นเป็นสูตร Excel', () => {
    for (let i = 0; i < 200; i += 1) expect(makePassword()).not.toMatch(/^[=+\-@]/);
  });
});
