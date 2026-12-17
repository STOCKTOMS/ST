// เทสต์ copyDirectorySignature (Edge Function admin-manage-user) ด้วย Supabase client จำลอง
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyDirectorySignature } from './signature.ts';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function fakeClient({ signature = { signature_data: PNG }, readError = null, upsertError = null, throwOnRead = false } = {}) {
  const calls = { reads: [], upserts: [] };
  return {
    calls,
    from(table) {
      if (table === 'employee_directory_signatures') {
        return {
          select: () => ({
            eq: (col, value) => ({
              maybeSingle: async () => {
                if (throwOnRead) throw new Error('boom');
                calls.reads.push({ col, value });
                return { data: signature, error: readError };
              },
            }),
          }),
        };
      }
      if (table === 'user_signatures') {
        return {
          upsert: async (row, options) => {
            calls.upserts.push({ row, options });
            return { error: upsertError };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('copyDirectorySignature', () => {
  it('มีลายเซ็นในทะเบียน: คัดลอกให้บัญชีโดยไม่ทับของเดิม และคืน true', async () => {
    const client = fakeClient();
    expect(await copyDirectorySignature(client, 'd1', 'u1')).toBe(true);
    expect(client.calls.reads).toEqual([{ col: 'employee_directory_id', value: 'd1' }]);
    expect(client.calls.upserts).toHaveLength(1);
    const { row, options } = client.calls.upserts[0];
    expect(row.user_id).toBe('u1');
    expect(row.signature_data).toBe(PNG);
    expect(Number.isNaN(Date.parse(row.updated_at))).toBe(false);
    expect(options).toEqual({ onConflict: 'user_id', ignoreDuplicates: true });
  });

  it('รองรับ jpeg และ webp', async () => {
    for (const mime of ['jpeg', 'webp']) {
      const client = fakeClient({ signature: { signature_data: `data:image/${mime};base64,AAAA` } });
      expect(await copyDirectorySignature(client, 'd1', 'u1')).toBe(true);
    }
  });

  it('ไม่มีลายเซ็นในทะเบียน: คืน false ไม่เขียนอะไร', async () => {
    const client = fakeClient({ signature: null });
    expect(await copyDirectorySignature(client, 'd1', 'u1')).toBe(false);
    expect(client.calls.upserts).toEqual([]);
  });

  it('ข้อมูลไม่ใช่รูปภาพ (ว่าง, ข้อความ, svg, javascript:): ไม่คัดลอก', async () => {
    for (const bad of ['', 'hello', 'data:image/svg+xml;base64,AAAA', 'javascript:alert(1)', 'data:text/html;base64,AAAA', null, 123]) {
      const client = fakeClient({ signature: { signature_data: bad } });
      expect(await copyDirectorySignature(client, 'd1', 'u1')).toBe(false);
      expect(client.calls.upserts).toEqual([]);
    }
  });

  it('ไม่มี directoryId หรือ userId: ไม่คิวรี', async () => {
    const client = fakeClient();
    expect(await copyDirectorySignature(client, '', 'u1')).toBe(false);
    expect(await copyDirectorySignature(client, 'd1', '')).toBe(false);
    expect(client.calls.reads).toEqual([]);
  });

  it('อ่านทะเบียนพลาด / เขียนพลาด / client throw: คืน false และไม่ throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await copyDirectorySignature(fakeClient({ readError: { message: 'rls' } }), 'd1', 'u1')).toBe(false);
    expect(await copyDirectorySignature(fakeClient({ upsertError: { message: 'fk' } }), 'd1', 'u1')).toBe(false);
    expect(await copyDirectorySignature(fakeClient({ throwOnRead: true }), 'd1', 'u1')).toBe(false);
  });
});
