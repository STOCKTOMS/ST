import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';

/**
 * แนบรูปถ่ายในใบเบิก/ใบคืน (ถ่ายจากกล้องมือถือได้เลย)
 * - ย่อรูปเป็นสูงสุด 1280px / JPEG ก่อนอัปโหลด (ประหยัดเน็ตหน้างาน)
 * - เก็บใน Supabase Storage bucket "request-photos" (private) ที่ {user_id}/{uuid}.jpg
 * ใช้: <PhotoAttach value={photos} onChange={setPhotos} />  แล้วตอนบันทึกเอกสารเรียก savePhotoLinks(refType, refId, photos)
 */
const MAX_SIDE = 1280;
const MAX_PHOTOS = 6;
const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(16).slice(2)}`);

async function compress(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('บีบอัดรูปไม่สำเร็จ'))), 'image/jpeg', 0.78));
}

export default function PhotoAttach({ value = [], onChange, max = MAX_PHOTOS, disabled = false }) {
  const inputRef = useRef(null);
  const galleryRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [urls, setUrls] = useState({});

  useEffect(() => {
    let active = true;
    const missing = value.filter((p) => !urls[p.path]);
    if (!missing.length) return undefined;
    supabase.storage.from('request-photos').createSignedUrls(missing.map((p) => p.path), 3600).then(({ data }) => {
      if (!active || !data) return;
      setUrls((u) => { const n = { ...u }; data.forEach((d) => { if (d.signedUrl) n[d.path] = d.signedUrl; }); return n; });
    });
    return () => { active = false; };
  }, [value, urls]);

  async function onPick(e) {
    const files = [...(e.target.files || [])].slice(0, max - value.length);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true); setError('');
    const added = [];
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('ยังไม่ได้เข้าสู่ระบบ');
      for (const f of files) {
        if (!f.type.startsWith('image/')) continue;
        const blob = await compress(f);
        const path = `${user.id}/${uid()}.jpg`;
        const { error: err } = await supabase.storage.from('request-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (err) throw err;
        added.push({ path });
      }
    } catch (err) {
      setError(`อัปโหลดรูปไม่สำเร็จ: ${err?.message || err}`);
    } finally {
      // รูปที่อัปโหลดสำเร็จแล้วยังเก็บไว้ แม้รูปถัดไปจะล้มเหลว (เน็ตหน้างานหลุด)
      if (added.length) onChange?.([...value, ...added]);
      setBusy(false);
    }
  }

  async function remove(photo) {
    onChange?.(value.filter((p) => p.path !== photo.path));
    supabase.storage.from('request-photos').remove([photo.path]); // ลบไฟล์ที่ยังไม่ผูกเอกสาร (ถ้าผูกแล้ว RLS จะไม่อนุญาต ซึ่งถูกต้อง)
  }

  return (
    <div className="photo-attach">
      <style>{`
        .photo-attach { display: grid; gap: 8px; }
        .pa-row { display: flex; gap: 8px; flex-wrap: wrap; }
        .pa-actions > button { flex: 1 1 140px; min-height: 44px; }
        .pa-thumb { position: relative; width: 84px; height: 84px; border-radius: 12px; overflow: hidden; border: 1px solid #dbe6f3; background: #f1f5f9; }
        .pa-thumb img { width: 100%; height: 100%; object-fit: cover; }
        .pa-thumb button { position: absolute; top: 2px; right: 2px; width: 32px; height: 32px; font-size: 18px; border: 0; border-radius: 50%; background: rgba(0,0,0,.6); color: #fff; cursor: pointer; }
      `}</style>
      <div className="pa-row">
        {value.map((p) => (
          <div className="pa-thumb" key={p.path}>
            {urls[p.path] && <a href={urls[p.path]} target="_blank" rel="noreferrer"><img src={urls[p.path]} alt="รูปแนบ" /></a>}
            {!disabled && <button type="button" onClick={() => remove(p)} aria-label="ลบรูป">×</button>}
          </div>
        ))}
      </div>
      {!disabled && value.length < max && (
        <>
          <input ref={inputRef} type="file" accept="image/*" capture="environment" hidden onChange={onPick} />
          <input ref={galleryRef} type="file" accept="image/*" multiple hidden onChange={onPick} />
          <div className="pa-row pa-actions">
          <button type="button" className="refresh-button" disabled={busy} onClick={() => inputRef.current?.click()}>
            {busy ? 'กำลังอัปโหลด...' : `📷 ถ่ายรูป (${value.length}/${max})`}
          </button>
          <button type="button" className="refresh-button" disabled={busy} onClick={() => galleryRef.current?.click()}>
            🖼️ เลือกจากคลังภาพ
          </button>
          </div>
        </>
      )}
      {error && <p className="error-message" role="alert">{error}</p>}
    </div>
  );
}

/** ผูกรูปกับเอกสารหลังบันทึกเอกสารสำเร็จ  refType: 'stock_request' | 'return_request' */
export async function savePhotoLinks(refType, refId, photos) {
  if (!photos?.length) return;
  const { error } = await supabase.from('request_photos').insert(photos.map((p) => ({ ref_type: refType, ref_id: refId, storage_path: p.path })));
  if (error) throw error;
}

/** แสดงรูปที่แนบกับเอกสาร (ใช้ในหน้ารายละเอียด/หน้าคลังตรวจรับคืน) */
export function PhotoGallery({ refType, refId }) {
  const [items, setItems] = useState([]);
  const [urls, setUrls] = useState({});
  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.from('request_photos').select('storage_path').eq('ref_type', refType).eq('ref_id', refId);
      if (!active || !data?.length) return;
      setItems(data);
      const { data: signed } = await supabase.storage.from('request-photos').createSignedUrls(data.map((d) => d.storage_path), 3600);
      if (active && signed) setUrls(Object.fromEntries(signed.map((s) => [s.path, s.signedUrl])));
    })();
    return () => { active = false; };
  }, [refType, refId]);
  if (!items.length) return null;
  return <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{items.map((i) => urls[i.storage_path] && <a key={i.storage_path} href={urls[i.storage_path]} target="_blank" rel="noreferrer"><img src={urls[i.storage_path]} alt="รูปแนบ" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 12 }} /></a>)}</div>;
}
