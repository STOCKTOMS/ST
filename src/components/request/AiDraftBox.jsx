import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { candidatesFor } from '../../lib/stock/aiDraft.js';

/**
 * พิมพ์เป็นภาษาคนแล้วให้ระบบกรอกฉบับร่างให้ (เรียก Edge Function ai-parse-request)
 * Edge Function ai-parse-request สกัดรายการจากข้อความ { job_name, items: [{ query, quantity, unit }] }
 * ฝั่งเว็บจับคู่ query กับสินค้าจริงเอง (parts) ด้วยการค้นหาเดียวกับช่องค้นหาในหน้าเบิก รองรับชื่อพ้อง
 * onApply({ jobName, items: [{ part, quantity }] }) -> ให้หน้าสร้างใบเบิกนำไปเติมฟอร์ม
 * ผู้ใช้เลือกสินค้าที่ตรงที่สุดและตรวจจำนวนเองก่อนกด "ใช้รายการนี้" เสมอ
 */
export default function AiDraftBox({ onApply, parts = [] }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [picks, setPicks] = useState({});
  const [qtys, setQtys] = useState({});

  async function parse() {
    setBusy(true); setError(''); setResult(null);
    try {
      const { data, error: err } = await supabase.functions.invoke('ai-parse-request', { body: { text } });
      if (err) throw err;
      if (data?.error) throw new Error(data.error);
      const items = (data.items ?? []).map((it) => ({
        ...it,
        candidates: Array.isArray(it.candidates) ? it.candidates : candidatesFor(parts, it.query),
      }));
      if (!items.length) throw new Error('ไม่พบรายการวัสดุในข้อความ ลองระบุชื่อและจำนวนให้ชัดขึ้น');
      setResult({ ...data, items });
      setPicks(Object.fromEntries(items.map((it, i) => [i, it.candidates[0]?.id || ''])));
      setQtys(Object.fromEntries(items.map((it, i) => [i, it.quantity ?? ''])));
    } catch (e) { setError(`วิเคราะห์ข้อความไม่สำเร็จ: ${e?.message || e}`); } finally { setBusy(false); }
  }

  function apply() {
    const items = (result.items ?? []).map((it, i) => ({ part: it.candidates.find((c) => c.id === picks[i]), quantity: Number(qtys[i]) })).filter((x) => x.part && x.quantity > 0);
    if (!items.length) { setError('ยังไม่มีรายการที่เลือกสินค้าและจำนวนครบ'); return; }
    onApply?.({ jobName: result.job_name || '', items: items.map((x) => ({ ...x, quantity: Math.round(x.quantity * 100) / 100 })) });
    setResult(null); setText('');
  }

  return (
    <div style={{ border: '1.5px dashed #93c5fd', borderRadius: 16, padding: 14, background: '#f5faff', display: 'grid', gap: 10 }}>
      <b>✨ พิมพ์ให้ระบบกรอกให้</b>
      <textarea rows={3} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder="เช่น เบิกสกรู 4x20 50 ตัว กับสายไฟ VCT 10 เมตร สำหรับงานโรงงาน A" style={{ padding: 10, borderRadius: 12, border: '1.5px solid #c9d7e8', font: 'inherit' }} />
      <button type="button" className="refresh-button" disabled={busy || text.trim().length < 3} onClick={parse}>{busy ? 'กำลังวิเคราะห์...' : 'วิเคราะห์ข้อความ'}</button>
      {error && <p className="error-message" role="alert">{error}</p>}
      {result && (
        <div style={{ display: 'grid', gap: 8 }}>
          {result.job_name && <div>งาน: <b>{result.job_name}</b></div>}
          {(result.items ?? []).map((it, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 8, alignItems: 'center' }}>
              <div>
                <small>“{it.query}”</small>
                <select value={picks[i]} onChange={(e) => setPicks((p) => ({ ...p, [i]: e.target.value }))} style={{ width: '100%', minHeight: 40 }}>
                  <option value="">{it.candidates.length ? '-- ไม่ใช้รายการนี้ --' : 'ไม่พบสินค้าที่ตรงกัน'}</option>
                  {it.candidates.map((c) => <option key={c.id} value={c.id}>{c.part_code} - {c.part_name}{c.unit ? ` (${c.unit})` : ''}</option>)}
                </select>
              </div>
              <input type="number" inputMode="decimal" min="0" step="any" value={qtys[i]} onChange={(e) => setQtys((q) => ({ ...q, [i]: e.target.value }))} placeholder="จำนวน" style={{ minHeight: 40 }} />
            </div>
          ))}
          <button type="button" className="refresh-button" onClick={apply}>ใช้รายการนี้เป็นฉบับร่าง</button>
        </div>
      )}
    </div>
  );
}
