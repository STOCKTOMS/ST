import { describe, expect, it } from 'vitest';
import { PHOTO_ATTACH_FAILED_NOTE, resolveReturnRefId } from './photoLinks.js';

function fakeClient({ found = null, error = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      return {
        select(cols) {
          return {
            eq(col, value) {
              return {
                maybeSingle: async () => {
                  calls.push({ table, cols, col, value });
                  return { data: found, error };
                },
              };
            },
          };
        },
      };
    },
  };
}

describe('resolveReturnRefId', () => {
  it.each([
    ['result_return_request_id', { result_return_request_id: 11 }],
    ['return_request_id', { return_request_id: 12 }],
    ['id', { id: 13 }],
  ])('ใช้ฟิลด์ %s โดยไม่คิวรีฐานข้อมูล', async (_name, result) => {
    const client = fakeClient();
    await expect(resolveReturnRefId(client, result)).resolves.toBe(Object.values(result)[0]);
    expect(client.calls).toEqual([]);
  });

  it('ลำดับความสำคัญ: result_return_request_id > return_request_id > id', async () => {
    const client = fakeClient();
    expect(await resolveReturnRefId(client, { id: 3, return_request_id: 2, result_return_request_id: 1 })).toBe(1);
    expect(await resolveReturnRefId(client, { id: 3, return_request_id: 2 })).toBe(2);
  });

  it('ไม่มี id แต่มีเลขที่ใบคืน → ค้นจาก stock_return_requests ด้วยเลขที่', async () => {
    const client = fakeClient({ found: { id: 99 } });
    await expect(resolveReturnRefId(client, { result_return_request_no: 'RT-001' })).resolves.toBe(99);
    expect(client.calls).toEqual([{ table: 'stock_return_requests', cols: 'id', col: 'return_request_no', value: 'RT-001' }]);
  });

  it('มี id อยู่แล้วไม่ค้นสำรองแม้มีเลขที่ใบคืน', async () => {
    const client = fakeClient({ found: { id: 99 } });
    await expect(resolveReturnRefId(client, { id: 5, result_return_request_no: 'RT-001' })).resolves.toBe(5);
    expect(client.calls).toEqual([]);
  });

  it('ค้นสำรองแล้วไม่พบแถว → throw ข้อความหา id ไม่ได้', async () => {
    await expect(resolveReturnRefId(fakeClient({ found: null }), { result_return_request_no: 'RT-404' }))
      .rejects.toThrow('ไม่พบรหัสใบคืนของสำหรับผูกรูป');
  });

  it('ค้นสำรองพลาด → throw ข้อผิดพลาดนั้นเอง ไม่กลืนเป็น "ไม่พบ"', async () => {
    const boom = new Error('rls denied');
    await expect(resolveReturnRefId(fakeClient({ error: boom }), { result_return_request_no: 'RT-001' })).rejects.toBe(boom);
  });

  it('ไม่มีทั้ง id และเลขที่ใบคืน / ผลลัพธ์ว่าง → throw โดยไม่คิวรี', async () => {
    const client = fakeClient();
    await expect(resolveReturnRefId(client, {})).rejects.toThrow('ไม่พบรหัสใบคืนของสำหรับผูกรูป');
    await expect(resolveReturnRefId(client, null)).rejects.toThrow('ไม่พบรหัสใบคืนของสำหรับผูกรูป');
    await expect(resolveReturnRefId(client, undefined)).rejects.toThrow('ไม่พบรหัสใบคืนของสำหรับผูกรูป');
    expect(client.calls).toEqual([]);
  });

  it('id เป็น 0 หรือสตริงว่างถือว่าไม่มี (พฤติกรรมเดิมของ ||)', async () => {
    const client = fakeClient({ found: { id: 7 } });
    await expect(resolveReturnRefId(client, { id: 0, result_return_request_no: 'RT-1' })).resolves.toBe(7);
  });
});

describe('PHOTO_ATTACH_FAILED_NOTE', () => {
  it('ขึ้นต้นด้วยช่องว่างเพื่อต่อท้ายข้อความสำเร็จได้', () => {
    expect(PHOTO_ATTACH_FAILED_NOTE.startsWith(' (')).toBe(true);
  });
});
