import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';

const HEAD_ROLES = ['approver', 'department_approver'];
const REQUESTER_ROLE = 'requester';
const NO_POSITION = 'ไม่ระบุตำแหน่ง';

// ผู้ใช้หนึ่งคนมีได้หลายแถวใน user_roles: ให้บทบาทหัวหน้าชนะ requester เสมอ ไม่ขึ้นกับลำดับแถวที่ฐานข้อมูลส่งมา
function pickEffectiveRole(userRoles) {
  return ['approver', 'department_approver', REQUESTER_ROLE].find((role) => userRoles.includes(role)) || REQUESTER_ROLE;
}

function personName(person) {
  return person.full_name?.trim() || `${person.first_name || ''} ${person.last_name || ''}`.trim() || 'ไม่ระบุชื่อ';
}

function personWithPosition(person) {
  const name = personName(person);
  return person.position ? `${name} (${person.position})` : name;
}

export default function ChainOfCommandPage() {
  const [profiles, setProfiles] = useState([]);
  const [directory, setDirectory] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [noHeadOnly, setNoHeadOnly] = useState(false);
  const [expandAll, setExpandAll] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profileResult, directoryResult, departmentResult, roleResult, profileAccessResult, directoryAccessResult] = await Promise.all([
        supabase.from('profiles').select('user_id, full_name, position, department_id, is_active').order('full_name', { ascending: true }),
        supabase.from('employee_directory').select('id, employee_code, first_name, last_name, full_name, department_id, position, role, is_active').order('full_name', { ascending: true }),
        supabase.from('departments').select('id, name, is_active').order('name', { ascending: true }),
        supabase.from('user_roles').select('user_id, role'),
        supabase.from('employee_department_access').select('user_id, department_id'),
        supabase.from('employee_directory_department_access').select('directory_id, department_id'),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (directoryResult.error) throw directoryResult.error;
      if (departmentResult.error) throw departmentResult.error;
      if (roleResult.error) throw roleResult.error;
      if (profileAccessResult.error) throw profileAccessResult.error;
      if (directoryAccessResult.error) throw directoryAccessResult.error;
      const profileAccess = new Map();
      (profileAccessResult.data ?? []).forEach((row) => {
        const key = String(row.user_id);
        profileAccess.set(key, [...(profileAccess.get(key) || []), String(row.department_id)]);
      });
      const directoryAccess = new Map();
      (directoryAccessResult.data ?? []).forEach((row) => {
        const key = String(row.directory_id);
        directoryAccess.set(key, [...(directoryAccess.get(key) || []), String(row.department_id)]);
      });
      setProfiles((profileResult.data ?? []).map((person) => ({
        ...person,
        department_ids: profileAccess.get(String(person.user_id))?.length
          ? profileAccess.get(String(person.user_id))
          : (person.department_id ? [String(person.department_id)] : []),
      })));
      setDirectory((directoryResult.data ?? []).map((person) => ({
        ...person,
        department_ids: directoryAccess.get(String(person.id))?.length
          ? directoryAccess.get(String(person.id))
          : (person.department_id ? [String(person.department_id)] : []),
      }))); 
      setDepartments(departmentResult.data ?? []);
      setRoles(roleResult.data ?? []);
    } catch (err) {
      console.error('Load chain of command error:', err);
      setError(`โหลดข้อมูลสายบังคับบัญชาไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS และ Migration employee_directory'}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, reloadKey]);

  const members = useMemo(() => {
    const directoryMembers = directory.map((employee) => ({
      ...employee,
      member_key: `directory-${employee.id}`,
      source: 'directory',
      effective_role: employee.role || 'requester',
    }));
    // ตัดซ้ำเฉพาะกับคนในทะเบียนที่ยังใช้งานอยู่ ถ้าทะเบียนปิดใช้งานแล้วแต่บัญชียังใช้งาน ต้องยังเห็นบัญชีนั้น
    const directoryNames = new Set(directoryMembers.filter((person) => person.is_active !== false).map((person) =>
      `${String(person.full_name || '').trim().toLowerCase()}|${person.department_id || ''}`
    ));
    const profileMembers = profiles
      .filter((profile) => !directoryNames.has(`${String(profile.full_name || '').trim().toLowerCase()}|${profile.department_id || ''}`))
      .map((profile) => ({
        ...profile,
        member_key: `profile-${profile.user_id}`,
        source: 'profile',
        effective_role: pickEffectiveRole(roles.filter((item) => String(item.user_id) === String(profile.user_id)).map((item) => item.role)),
      }));
    return [...directoryMembers, ...profileMembers].filter((person) => person.is_active !== false);
  }, [directory, profiles, roles]);

  const groups = useMemo(() => {
    const built = departments.map((department) => {
      const departmentMembers = members.filter((person) => (person.department_ids || (person.department_id ? [person.department_id] : [])).some((id) => String(id) === String(department.id)));
      const heads = departmentMembers.filter((person) => HEAD_ROLES.includes(person.effective_role));
      const requesters = departmentMembers.filter((person) => person.effective_role === REQUESTER_ROLE);
      const byPosition = new Map();
      requesters.forEach((person) => {
        const position = person.position?.trim() || NO_POSITION;
        if (!byPosition.has(position)) byPosition.set(position, []);
        byPosition.get(position).push(person);
      });
      const positions = [...byPosition.entries()].map(([position, people]) => ({ position, people })).sort((a, b) => a.position.localeCompare(b.position, 'th'));
      return { department, heads, requesters, positions, memberCount: departmentMembers.length };
    }).filter((group) => group.memberCount > 0);
    const noDepartment = members.filter((person) => !(person.department_ids || (person.department_id ? [person.department_id] : [])).length);
    return { groups: built, noDepartment };
  }, [members, departments]);

  const keyword = search.trim().toLowerCase();
  const noHeadCount = groups.groups.filter((group) => !group.heads.length).length;
  const visibleGroups = groups.groups.filter((group) => !noHeadOnly || !group.heads.length).filter((group) => !keyword || [group.department.name, ...group.heads.map(personWithPosition), ...group.requesters.map(personWithPosition)].some((value) => String(value).toLowerCase().includes(keyword)));
  const totalRequesters = groups.groups.reduce((sum, group) => sum + group.requesters.length, 0);

  if (loading) return <section className="parts-panel"><p className="empty-state">กำลังโหลดข้อมูลสายบังคับบัญชา...</p></section>;

  return (
    <section className="parts-panel">
      <div className="parts-heading">
        <div>
          <h3>จัดการสายบังคับบัญชา</h3>
          <p className="description">แสดงพนักงานตามทุกแผนกที่กำหนดไว้ในเมนูจัดการผู้ใช้งานและทะเบียนพนักงาน โดยพนักงานหนึ่งคนสามารถปรากฏได้มากกว่าหนึ่งแผนก และใช้บทบาท approver เป็นหัวหน้าแผนก</p>
        </div>
        <button type="button" className="refresh-button" onClick={() => setReloadKey((value) => value + 1)}>รีเฟรชข้อมูล</button>
      </div>
      {error && <p className="error-message">{error}</p>}
      <label htmlFor="chain-search">ค้นหาแผนก ชื่อ หรือตำแหน่ง</label>
      <input id="chain-search" className="search-input" type="search" placeholder="เช่น ชื่อแผนก ชื่อหัวหน้า หรือตำแหน่ง" value={search} onChange={(event) => setSearch(event.target.value)} />
      <div className="list-tools">
        <button type="button" className="chip" aria-pressed={noHeadOnly} onClick={() => setNoHeadOnly((v) => !v)}>ยังไม่มีหัวหน้า {noHeadCount}</button>
        <button type="button" className="chip" aria-pressed={expandAll} onClick={() => setExpandAll((v) => !v)}>{expandAll ? 'พับทั้งหมด' : 'ขยายทั้งหมด'}</button>
      </div>
      <p className="description">{groups.groups.length} แผนก · พนักงานในสายบังคับบัญชา {members.length} คน · ผู้ขอเบิก {totalRequesters} คน</p>
      {visibleGroups.length === 0 && !error && <p className="empty-state">ไม่พบข้อมูลสายบังคับบัญชา</p>}
      {visibleGroups.map(({ department, heads, requesters, positions, memberCount }) => (
        <details key={`${department.id}-${expandAll || Boolean(keyword)}`} className="chain-card" open={expandAll || Boolean(keyword)}>
          <summary>
            <strong>{department.name}{department.is_active === false ? ' (ปิดใช้งาน)' : ''}</strong>
            <span>{memberCount} คน</span>
            <span className={heads.length ? '' : 'chain-warn'}>{heads.length ? `หัวหน้า: ${heads.map(personName).join(', ')}` : 'ยังไม่มีหัวหน้า'}</span>
          </summary>
          {heads.length === 0 ? <p className="error-message">แผนกนี้ยังไม่มีหัวหน้า (ผู้อนุมัติใบเบิก)</p> : <p className="description">หัวหน้า: {heads.map(personWithPosition).join(', ')}</p>}
          <p className="description">พนักงานทั้งหมด {memberCount} คน · ลูกน้องที่ทำเรื่องเบิกได้ {requesters.length} คน</p>
          {positions.length > 0 && <div className="table-wrap"><table className="parts-table stack-table"><thead><tr><th>ตำแหน่ง</th><th>หัวหน้า</th><th>ทำเรื่องเบิกได้ (คน)</th><th>รายชื่อ</th></tr></thead><tbody>
            {positions.map(({ position, people }) => <tr key={position}><td data-label="ตำแหน่ง">{position}</td><td data-label="หัวหน้า">{heads.length ? heads.map(personName).join(', ') : '-'}</td><td data-label="ทำเรื่องเบิกได้ (คน)">{people.length}</td><td data-label="รายชื่อ">{people.map(personName).join(', ')}</td></tr>)}
          </tbody></table></div>}
          {requesters.length === 0 && <p className="description">ยังไม่มีผู้ขอเบิกในแผนกนี้</p>}
        </details>
      ))}
      {groups.noDepartment.length > 0 && !keyword && <div className="parts-panel" style={{ marginTop: 16 }}><h3 style={{ marginTop: 0 }}>ยังไม่ได้กำหนดแผนก</h3><p className="error-message">{groups.noDepartment.map(personWithPosition).join(', ')}</p></div>}
    </section>
  );
}
