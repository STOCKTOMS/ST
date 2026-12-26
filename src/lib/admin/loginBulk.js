// สร้างบัญชี Login ทีละหลายคน ใช้ Edge Function และกฎตรวจสอบชุดเดียวกับการสร้างทีละคน
import { generateTempPassword, makeDefaultUsername, readFunctionError } from './userHelpers.js';
import { normalizeUsername, validateUsername } from './userValidation.js';
import { getDisplayName, isUserActive } from './peopleView.js';

export const canCreateLogin = (p) => p.isDirectoryOnly && Boolean(p.directory_id) && isUserActive(p);

// ตั้ง Username ให้แต่ละคน ไม่ซ้ำกับของเดิมหรือในชุดเดียวกัน
export function planLogins(targets, people) {
  const ids = new Set(targets.map((p) => p.directory_id));
  const used = new Set();
  people.forEach((p) => {
    if (p.isDirectoryOnly) {
      // คนในชุดนี้ยังไม่จอง Username ของตัวเอง
      if (!ids.has(p.directory_id) && p.directoryRecord?.username) used.add(normalizeUsername(p.directoryRecord.username));
    } else if (p.login_username) used.add(normalizeUsername(p.login_username));
  });
  return targets.map((p) => {
    const base = normalizeUsername(p.directoryRecord?.username
      || makeDefaultUsername(getDisplayName(p), p.directoryRecord?.employee_code));
    let username = base;
    for (let n = 2; used.has(username); n += 1) username = `${base.slice(0, 36)}${n}`;
    used.add(username);
    return { person: p, name: getDisplayName(p), username, problem: validateUsername(username) };
  });
}

// ห้ามขึ้นต้นด้วยอักขระที่ Excel ตีเป็นสูตร ไม่อย่างนั้นรหัสในไฟล์จะมี ' เติมข้างหน้า
export function makePassword() {
  let password = generateTempPassword();
  while (/^[=+\-@]/.test(password)) password = generateTempPassword();
  return password;
}

export async function createLogin(client, { person, username }) {
  const password = makePassword();
  const { data, error } = await client.functions.invoke('admin-manage-user', {
    body: { action: 'create_login', directory_id: person.directory_id, username, password },
  });
  if (error) throw new Error((await readFunctionError(error)) || error.message || 'สร้างบัญชีไม่สำเร็จ');
  if (!data?.success) throw new Error(data?.error || data?.message || 'สร้างบัญชีไม่สำเร็จ');
  return { username: data.username || username, password };
}
