import { describe, it, expect } from 'vitest';
import { buildPeopleExportRows } from './peopleExport.js';

const helpers = {
  getDepartmentName: (id) => `แผนก${id}`,
  getRowRoles: () => [],
  getLineLink: () => null,
};

describe('buildPeopleExportRows', () => {
  it('คงเลข 0 นำหน้า และไม่ส่งออก Username ที่ระบบแนะนำ', () => {
    const [head, row] = buildPeopleExportRows([{
      isDirectoryOnly: true, username: 'suggested', full_name: 'ก ข', department_ids: ['1', '2'],
      directoryRecord: { employee_code: '00123' },
    }], helpers);
    expect(row).toHaveLength(head.length);
    expect(row[1]).toBe('00123');
    expect(row[3]).toBe('');
    expect(row[5]).toBe('แผนก1, แผนก2');
  });
});
