// ตัวช่วยของหน้าจัดการผู้ใช้ (ย้ายมาจาก pages/admin/AdminUsers.jsx ไม่เปลี่ยนตรรกะ)

export const ROLE_LABELS = {

   admin: 'ผู้ดูแลระบบ',

   requester: 'ผู้รับของหรือคืนของ',

   approver: 'ผู้อนุมัติใบเบิก',

   store_head: 'ผู้อนุมัติจ่ายของหรือรับคืน',

};

// บทบาทที่เลิกใช้แล้ว: ไม่แสดงและเลือกไม่ได้ (ข้อมูลเก่าในฐานข้อมูลยังไม่ถูกลบ)

// ถอดเสียงชื่อภาษาไทยเป็นอักษรโรมันสำหรับ Username เริ่มต้น (ปรับแก้เองได้)
export function transliterateThaiName(value) {
   const consonants = { ก:'k',ข:'kh',ฃ:'kh',ค:'kh',ฅ:'kh',ฆ:'kh',ง:'ng',จ:'ch',ฉ:'ch',ช:'ch',ซ:'s',ฌ:'ch',ญ:'y',ฎ:'d',ฏ:'t',ฐ:'th',ฑ:'th',ฒ:'th',ณ:'n',ด:'d',ต:'t',ถ:'th',ท:'th',ธ:'th',น:'n',บ:'b',ป:'p',ผ:'ph',ฝ:'f',พ:'ph',ฟ:'f',ภ:'ph',ม:'m',ย:'y',ร:'r',ล:'l',ว:'w',ศ:'s',ษ:'s',ส:'s',ห:'h',ฬ:'l',อ:'',ฮ:'h' };
   const marks = new Set(['่','้','๊','๋','์','ํ','๎']);
   const vowels = { 'ะ':'a','ั':'a','า':'a','ำ':'am','ิ':'i','ี':'i','ึ':'ue','ื':'ue','ุ':'u','ู':'u','ๅ':'a' };
   const leading = { 'เ':'e','แ':'ae','โ':'o','ใ':'ai','ไ':'ai' };
   const words = String(value || '').trim().split(/\s+/).filter(Boolean);
   const romanized = words.map((word) => {
      let out = '';
      for (let i = 0; i < word.length; i += 1) {
         const ch = word[i];
         if (leading[ch]) {
            const next = word[i + 1];
            if (next && consonants[next] !== undefined) { out += consonants[next] + leading[ch]; i += 1; }
            else out += leading[ch];
         } else if (consonants[ch] !== undefined) {
            out += consonants[ch];
            // เติมสระโดยนัยแบบโรมันอย่างง่าย เฉพาะพยัญชนะที่ไม่มีเครื่องหมายสระตามหลัง
            const next = word[i + 1];
            if (i === word.length - 1 && !/[ก-ฮ]/.test(ch)) continue;
            if (next && (vowels[next] || leading[next])) continue;
            if (next && /[่้๊๋์]/.test(next)) continue;
            if (i < word.length - 1 && /[ก-ฮ]/.test(next)) out += 'o';
         } else if (vowels[ch]) out += vowels[ch];
         else if (marks.has(ch)) continue;
         else if (/[a-z0-9]/i.test(ch)) out += ch.toLowerCase();
      }
      return out;
   }).join('.');
   return romanized.toLowerCase().replace(/[^a-z0-9._-]+/g, '').replace(/[._-]+$/g, '').slice(0, 32);
}

export function makeDefaultUsername(fullName, employeeCode = '') {
   // รูปแบบ Username: ชื่อภาษาอังกฤษเต็ม + จุด + อักษรแรกของนามสกุล
   // ตัวอย่าง สมชาย ใจดี -> somchai.j
   const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
   const firstName = transliterateThaiName(parts[0] || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
   const surnameInitial = parts.length > 1
      ? transliterateThaiName(parts[parts.length - 1]).replace(/[^a-z0-9]/gi, '').charAt(0).toLowerCase()
      : '';
   const base = firstName ? `${firstName}${surnameInitial ? `.${surnameInitial}` : ''}`.slice(0, 40) : '';
   const code = String(employeeCode || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(-8);
   const fallback = code || 'user';
   const candidate = base || fallback;
   return candidate.length >= 3 ? candidate : `${candidate}_${fallback}`.slice(0, 40);
}

export const RETIRED_ROLES = ['viewer', 'storekeeper'];

export const ROLE_OPTIONS = [

   { value: 'requester', label: 'ผู้รับของหรือคืนของ' },

   { value: 'approver', label: 'ผู้อนุมัติใบเบิก' },

   { value: 'store_head', label: 'ผู้อนุมัติจ่ายของหรือรับคืน' },

   { value: 'admin', label: 'ผู้ดูแลระบบ' },

];

export function getErrorMessage(error, fallback) {

   return error?.message || fallback;

}

// อ่านข้อความ error จริงที่ Edge Function ส่งกลับมา (แทนข้อความทั่วไปว่า non-2xx)

export async function readFunctionError(functionError) {

   try {

      const body = await functionError?.context?.json?.();

      return body?.error || body?.message || null;

   } catch {

      return null;

   }

}

// สร้างรหัสผ่านชั่วคราวแบบสุ่ม 16 ตัว (ตัดตัวที่อ่านสับสน เช่น 0/O 1/l/I)
export function generateTempPassword() {
   const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
   const bytes = new Uint32Array(16);
   crypto.getRandomValues(bytes);
   return Array.from(bytes, (n) => chars[n % chars.length]).join('');
}
