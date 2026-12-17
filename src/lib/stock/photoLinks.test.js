import { describe, expect, it } from 'vitest';
import {
  PHOTO_ATTACH_FAILED_NOTE,
  loadPhotoThumbs,
  loadDraftPhotos,
  moveDraftPhotosToReturn,
  resolveReturnRefId,
  syncDraftPhotos,
} from './photoLinks.js';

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

// ตาราง request_photos จำลองในหน่วยความจำ รองรับ select/insert/update/delete ตามที่ helper เรียก
function photoClient(initial = [], { failOn = null } = {}) {
  const rows = initial.map((r) => ({ ...r }));
  const removed = [];
  const match = (filters) => rows.filter((r) => filters.every(([k, op, v]) => (op === 'in' ? v.includes(r[k]) : r[k] === v)));
  function builder(action, payload) {
    const filters = [];
    const b = {
      eq: (k, v) => { filters.push([k, 'eq', v]); return b; },
      in: (k, v) => { filters.push([k, 'in', v]); return b; },
      select: () => b,
      then: (resolve, reject) => {
        if (failOn === action) return Promise.resolve({ data: null, error: new Error(`${action} failed`) }).then(resolve, reject);
        if (action === 'select') return Promise.resolve({ data: match(filters).map((r) => ({ ...r })), error: null }).then(resolve, reject);
        if (action === 'insert') { rows.push(...payload.map((r) => ({ ...r }))); return Promise.resolve({ error: null }).then(resolve, reject); }
        if (action === 'update') { match(filters).forEach((r) => Object.assign(r, payload)); return Promise.resolve({ error: null }).then(resolve, reject); }
        if (action === 'delete') { match(filters).forEach((r) => rows.splice(rows.indexOf(r), 1)); return Promise.resolve({ error: null }).then(resolve, reject); }
        return Promise.resolve({ error: null }).then(resolve, reject);
      },
    };
    return b;
  }
  return {
    rows,
    removed,
    from: () => ({
      select: () => builder('select'),
      insert: (payload) => builder('insert', payload),
      update: (payload) => builder('update', payload),
      delete: () => builder('delete'),
    }),
    storage: { from: () => ({ remove: async (paths) => { removed.push(...paths); return { error: null }; } }) },
  };
}

const draftRow = (path, id = 'd1') => ({ ref_type: 'return_draft', ref_id: id, storage_path: path });

describe('resolveReturnRefId (ใบคืนจากฉบับร่าง)', () => {
  it('ผลของ submit_return_draft มี return_request_no อย่างเดียว → ค้นจากเลขที่นั้น', async () => {
    const client = fakeClient({ found: { id: 77 } });
    await expect(resolveReturnRefId(client, { return_request_no: 'RT-9' })).resolves.toBe(77);
    expect(client.calls[0]).toMatchObject({ table: 'stock_return_requests', col: 'return_request_no', value: 'RT-9' });
  });
});

describe('loadDraftPhotos', () => {
  it('ไม่มี id ฉบับร่าง → [] โดยไม่คิวรี', async () => {
    const client = photoClient();
    await expect(loadDraftPhotos(client, '')).resolves.toEqual([]);
  });

  it('คืนเฉพาะรูปของฉบับร่างนั้นเป็น [{ path }]', async () => {
    const client = photoClient([draftRow('u/a.jpg'), draftRow('u/b.jpg', 'd2'), { ref_type: 'return_request', ref_id: 'd1', storage_path: 'u/c.jpg' }]);
    await expect(loadDraftPhotos(client, 'd1')).resolves.toEqual([{ path: 'u/a.jpg' }]);
  });

  it('คิวรีพลาด → throw', async () => {
    await expect(loadDraftPhotos(photoClient([], { failOn: 'select' }), 'd1')).rejects.toThrow('select failed');
  });
});

describe('syncDraftPhotos', () => {
  it('เพิ่มเฉพาะรูปใหม่ ไม่ insert ซ้ำรูปที่ผูกอยู่แล้ว (storage_path ต้องไม่ซ้ำ)', async () => {
    const client = photoClient([draftRow('u/a.jpg')]);
    await syncDraftPhotos(client, 'd1', [{ path: 'u/a.jpg' }, { path: 'u/b.jpg' }]);
    expect(client.rows.map((r) => r.storage_path).sort()).toEqual(['u/a.jpg', 'u/b.jpg']);
    expect(client.rows.find((r) => r.storage_path === 'u/b.jpg')).toMatchObject({ ref_type: 'return_draft', ref_id: 'd1' });
    expect(client.removed).toEqual([]);
  });

  it('ลบแถวและไฟล์ของรูปที่ผู้ใช้เอาออก แต่ไม่แตะฉบับร่างอื่น', async () => {
    const client = photoClient([draftRow('u/a.jpg'), draftRow('u/b.jpg'), draftRow('u/x.jpg', 'd2')]);
    await syncDraftPhotos(client, 'd1', [{ path: 'u/a.jpg' }]);
    expect(client.rows.map((r) => r.storage_path).sort()).toEqual(['u/a.jpg', 'u/x.jpg']);
    expect(client.removed).toEqual(['u/b.jpg']);
  });

  it('ส่งรายการว่าง = ล้างรูปทั้งหมดของฉบับร่าง', async () => {
    const client = photoClient([draftRow('u/a.jpg'), draftRow('u/b.jpg')]);
    await syncDraftPhotos(client, 'd1', []);
    expect(client.rows).toEqual([]);
    expect(client.removed.sort()).toEqual(['u/a.jpg', 'u/b.jpg']);
  });

  it('ไม่มี id ฉบับร่าง → ไม่ทำอะไร', async () => {
    const client = photoClient([draftRow('u/a.jpg')]);
    await syncDraftPhotos(client, '', []);
    expect(client.rows).toHaveLength(1);
  });

  it('insert พลาด → throw (ผู้เรียกแจ้งผู้ใช้)', async () => {
    await expect(syncDraftPhotos(photoClient([], { failOn: 'insert' }), 'd1', [{ path: 'u/a.jpg' }])).rejects.toThrow('insert failed');
  });

  it('delete พลาด → throw และไม่ลบไฟล์ใน storage', async () => {
    const client = photoClient([draftRow('u/a.jpg')], { failOn: 'delete' });
    await expect(syncDraftPhotos(client, 'd1', [])).rejects.toThrow('delete failed');
    expect(client.removed).toEqual([]);
  });
});

describe('moveDraftPhotosToReturn', () => {
  it('เปลี่ยน ref_type/ref_id ของรูปฉบับร่างเป็นใบคืนจริง โดยไม่แตะฉบับร่างอื่น', async () => {
    const client = photoClient([draftRow('u/a.jpg'), draftRow('u/x.jpg', 'd2')]);
    await moveDraftPhotosToReturn(client, 'd1', 55);
    expect(client.rows.find((r) => r.storage_path === 'u/a.jpg')).toMatchObject({ ref_type: 'return_request', ref_id: '55' });
    expect(client.rows.find((r) => r.storage_path === 'u/x.jpg')).toMatchObject({ ref_type: 'return_draft', ref_id: 'd2' });
  });

  it('ไม่มี id ฉบับร่างหรือไม่มี id ใบคืน → ไม่ทำอะไร', async () => {
    const client = photoClient([draftRow('u/a.jpg')]);
    await moveDraftPhotosToReturn(client, 'd1', null);
    await moveDraftPhotosToReturn(client, '', 5);
    expect(client.rows[0].ref_type).toBe('return_draft');
  });

  it('update พลาด → throw', async () => {
    await expect(moveDraftPhotosToReturn(photoClient([draftRow('u/a.jpg')], { failOn: 'update' }), 'd1', 5)).rejects.toThrow('update failed');
  });
});

describe('loadPhotoThumbs', () => {
  function thumbClient(result, { signed, signError } = {}) {
    const calls = [];
    const builder = {
      select(cols) { calls.push(['select', cols]); return builder; },
      eq(col, value) { calls.push(['eq', col, value]); return builder; },
      in(col, values) { calls.push(['in', col, values]); return Promise.resolve(result); },
    };
    return {
      calls,
      from(table) { calls.push(['from', table]); return builder; },
      storage: {
        from(bucket) {
          calls.push(['bucket', bucket]);
          return {
            createSignedUrls: async (paths, ttl) => {
              calls.push(['sign', paths, ttl]);
              if (signError) throw signError;
              return { data: signed ?? paths.map((path) => ({ path, signedUrl: `https://u/${path}` })), error: null };
            },
          };
        },
      },
    };
  }
  const rows = (...pairs) => ({ data: pairs.map(([ref_id, storage_path]) => ({ ref_id, storage_path })), error: null });

  it('รวมจำนวนต่อ id และขอ signed URL ครั้งเดียว id ซ้ำ/ว่างไม่ถูกส่งไป', async () => {
    const client = thumbClient(rows(['1', 'a'], ['1', 'b'], ['2', 'c']));
    await expect(loadPhotoThumbs(client, 'stock_request', [1, 2, 2, null, ''])).resolves.toEqual({
      1: { total: 2, urls: ['https://u/a', 'https://u/b'] },
      2: { total: 1, urls: ['https://u/c'] },
    });
    expect(client.calls).toContainEqual(['eq', 'ref_type', 'stock_request']);
    expect(client.calls).toContainEqual(['in', 'ref_id', ['1', '2']]);
    expect(client.calls.filter((c) => c[0] === 'sign')).toHaveLength(1);
    expect(client.calls).toContainEqual(['bucket', 'request-photos']);
  });

  it('แสดงไม่เกิน perRef รูปต่อใบ แต่ total นับทั้งหมด และขอ URL เฉพาะรูปที่แสดง', async () => {
    const client = thumbClient(rows(['1', 'a'], ['1', 'b'], ['1', 'c'], ['1', 'd']));
    const out = await loadPhotoThumbs(client, 'stock_request', [1], 2);
    expect(out[1]).toEqual({ total: 4, urls: ['https://u/a', 'https://u/b'] });
    expect(client.calls.find((c) => c[0] === 'sign')[1]).toEqual(['a', 'b']);
  });

  it('ไม่มี id → ไม่คิวรี', async () => {
    const client = thumbClient(rows());
    await expect(loadPhotoThumbs(client, 'return_draft', [])).resolves.toEqual({});
    await expect(loadPhotoThumbs(client, 'return_draft', undefined)).resolves.toEqual({});
    expect(client.calls).toEqual([]);
  });

  it('คิวรีพลาด (ยังไม่รัน migration) → วัตถุว่าง ไม่ throw ไม่ขอ signed URL', async () => {
    const client = thumbClient({ data: null, error: new Error('relation does not exist') });
    await expect(loadPhotoThumbs(client, 'stock_request', [1])).resolves.toEqual({});
    expect(client.calls.some((c) => c[0] === 'sign')).toBe(false);
  });

  it('data เป็น null โดยไม่มี error → วัตถุว่าง', async () => {
    const client = thumbClient({ data: null, error: null });
    await expect(loadPhotoThumbs(client, 'stock_request', [1])).resolves.toEqual({});
  });

  it('ขอ signed URL พลาด → ยังคืน total แต่ไม่มีรูปย่อ ไม่ throw', async () => {
    const client = thumbClient(rows(['1', 'a']), { signError: new Error('storage down') });
    await expect(loadPhotoThumbs(client, 'stock_request', [1])).resolves.toEqual({ 1: { total: 1, urls: [] } });
  });

  it('signed URL บางรูปไม่ได้ → ข้ามรูปนั้น', async () => {
    const client = thumbClient(rows(['1', 'a'], ['1', 'b']), { signed: [{ path: 'a', signedUrl: 'https://u/a' }, { path: 'b', signedUrl: null }] });
    await expect(loadPhotoThumbs(client, 'stock_request', [1])).resolves.toEqual({ 1: { total: 2, urls: ['https://u/a'] } });
  });
});
