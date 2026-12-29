import { useCallback, useEffect, useState } from 'react';
import { PageHeading } from '../../components/common/PageHeading.jsx';
import { PAGE_TITLES } from '../../lib/core/pageMeta.js';
import { supabase } from '../../lib/core/supabase.js';
import { useIsMobile } from '../../components/layout/MobileMenu.jsx';

/**
 * หน้า "เชิญพนักงาน" (แยกออกจาก App.jsx) — สร้างบัญชีผู้ใช้, นำเข้าทะเบียนพนักงานจาก CSV, แสดงทะเบียนพนักงาน
 * ย้ายตัวจัดการและ JSX มาจาก MainApp โดยไม่เปลี่ยนตรรกะ state ของฟอร์มอยู่ในหน้านี้เอง จึงเริ่มใหม่ทุกครั้งที่เปิดหน้า
 * props: isAdmin, departments, departmentLoading, onDepartmentsChange (ใช้ตอนนำเข้า CSV สร้างแผนกใหม่), onNavigate
 */
export default function InviteEmployeePage({ isAdmin, departments, departmentLoading, onDepartmentsChange, onNavigate }) {
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteFullName, setInviteFullName] = useState('');
  const mobile = useIsMobile();
  const [inviteDepartmentIds, setInviteDepartmentIds] = useState([]);
  const [inviteRole, setInviteRole] = useState('requester');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [bulkEmployeeFile, setBulkEmployeeFile] = useState(null);
  const [bulkEmployeeStatus, setBulkEmployeeStatus] = useState('');
  const [bulkEmployeeBusy, setBulkEmployeeBusy] = useState(false);
  const [employeeDirectory, setEmployeeDirectory] = useState([]);
  const [employeeDirectoryLoading, setEmployeeDirectoryLoading] = useState(false);
  const [employeeDirectoryError, setEmployeeDirectoryError] = useState('');

  async function handleInviteEmployee(event) {
    event.preventDefault();
    setInviteMessage('');
    setInviteError('');

    if (!isAdmin) {
      setInviteError('บัญชีนี้ไม่มีสิทธิ์เชิญพนักงาน');
      return;
    }

    const username = inviteUsername.trim().toLowerCase();

    if (!inviteFullName.trim()) {
      setInviteError('กรุณากรอกชื่อ–นามสกุล');
      return;
    }

    if (!inviteDepartmentIds.length) {
      setInviteError('กรุณาเลือกอย่างน้อย 1 แผนก');
      return;
    }

    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) {
      setInviteError('Username ต้องมี 3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง');
      return;
    }

    const initialPassword = invitePassword.trim();

    if (initialPassword.length < 8 || initialPassword.length > 72) {
      setInviteError('รหัสผ่านเริ่มต้นต้องมีความยาว 8-72 ตัวอักษร');
      return;
    }

    setInviteSubmitting(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        'invite-employee',
        {
          body: {
            username,
            // Compatibility token for the current invite-employee Edge Function.
            // This is generated internally and is not an employee number shown to users.
            employee_code: `AUTO-${crypto.randomUUID()}`,
            full_name: inviteFullName.trim(),
            department_ids: inviteDepartmentIds,
            department_id: inviteDepartmentIds[0] || '',
            role: inviteRole,
            password: initialPassword,
          },
        }
      );

      if (error) {
        console.error('Invite employee error:', error);

        // อ่านข้อความ error จริงที่ Edge Function ส่งกลับมา (แทนข้อความทั่วไป)
        let detail = '';
        try {
          const body = await error.context?.json?.();
          detail = body?.message || body?.error || '';
        } catch {
          detail = '';
        }

        throw new Error(
          detail
            ? `ส่งคำเชิญไม่สำเร็จ: ${detail}`
            : 'ส่งคำเชิญไม่สำเร็จ กรุณาตรวจสอบการเข้าสู่ระบบและรายละเอียด Function'
        );
      }

      if (!data?.success) {
        throw new Error(
          data?.message || 'ระบบไม่สามารถเชิญพนักงานได้'
        );
      }

      setInviteMessage(
        data.message || 'สร้างบัญชีพนักงานสำเร็จ'
      );

      setInviteUsername('');
      setInviteFullName('');
      setInviteDepartmentIds([]);
      setInviteRole('requester');
      setInvitePassword('');
    } catch (err) {
      console.error('Invite employee error:', err);
      setInviteError(
        err.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่'
      );
    } finally {
      setInviteSubmitting(false);
    }
  }

  const loadEmployeeDirectory = useCallback(async () => {
    if (!isAdmin) return;
    setEmployeeDirectoryLoading(true);
    setEmployeeDirectoryError('');
    try {
      const { data, error } = await supabase
        .from('employee_directory')
        .select('id, employee_code, first_name, last_name, full_name, department_id, position, role, is_active, created_at')
        .order('full_name', { ascending: true });
      if (error) throw error;
      setEmployeeDirectory(data || []);
    } catch (err) {
      console.error('Load employee directory error:', err);
      setEmployeeDirectoryError(err.message || 'โหลดทะเบียนพนักงานไม่สำเร็จ');
    } finally {
      setEmployeeDirectoryLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) loadEmployeeDirectory();
  }, [isAdmin, loadEmployeeDirectory]);

  async function handleBulkInviteEmployees(event) {
    event.preventDefault();
    setBulkEmployeeStatus('');

    if (!isAdmin) {
      setBulkEmployeeStatus('บัญชีนี้ไม่มีสิทธิ์เพิ่มพนักงาน');
      return;
    }
    if (!bulkEmployeeFile) {
      setBulkEmployeeStatus('กรุณาเลือกไฟล์ CSV');
      return;
    }

    setBulkEmployeeBusy(true);
    let successCount = 0;
    const failures = [];
    try {
      const raw = await bulkEmployeeFile.text();
      const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
      if (lines.length < 2) throw new Error('ไฟล์ต้องมีหัวตารางและข้อมูลพนักงานอย่างน้อย 1 รายการ');

      // รองรับ CSV ที่มีเครื่องหมาย comma อยู่ในข้อความที่ครอบด้วย double quote
      const parseLine = (line) => {
        const values = [];
        let value = '';
        let quoted = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; }
          else if (ch === '"') quoted = !quoted;
          else if (ch === ',' && !quoted) { values.push(value.trim()); value = ''; }
          else value += ch;
        }
        values.push(value.trim());
        return values;
      };

      const normalize = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const headers = parseLine(lines[0]).map(v => normalize(v));
      const findColumn = (...names) => headers.findIndex(v => names.includes(v));
      const firstNameIndex = findColumn('first_name', 'ชื่อ');
      const lastNameIndex = findColumn('last_name', 'นามสกุล');
      const fullNameIndex = findColumn('full_name', 'name', 'ชื่อ-นามสกุล', 'ชื่อ นามสกุล');
      const departmentIndex = findColumn('department', 'department_name', 'แผนก');
      const positionIndex = findColumn('position', 'job_title', 'ตำแหน่ง');
      const roleIndex = findColumn('role', 'บทบาท');
      if ((firstNameIndex < 0 || lastNameIndex < 0) && fullNameIndex < 0) {
        throw new Error('ไม่พบคอลัมน์ชื่อและนามสกุล กรุณาใช้ไฟล์ตัวอย่างที่ระบบให้');
      }

      // สร้างแผนกที่ยังไม่มีในระบบจากชื่อแผนกในไฟล์ แล้วผูก employee_directory ด้วย department_id
      const departmentByName = new Map((departments || []).map(d => [normalize(d.name), d]));
      const importedDepartmentNames = [...new Set(lines.slice(1).map(line => {
        const values = parseLine(line);
        return departmentIndex >= 0 ? (values[departmentIndex] || '').trim() : '';
      }).filter(Boolean))];
      for (const departmentName of importedDepartmentNames) {
        const key = normalize(departmentName);
        if (departmentByName.has(key)) continue;
        const { data: createdDepartment, error: createDepartmentError } = await supabase
          .from('departments')
          .insert({ name: departmentName, is_active: true })
          .select('id, name, is_active')
          .single();
        if (createDepartmentError) {
          // กรณีชื่อแผนกถูกสร้างพร้อมกันโดยผู้ดูแลอีกคน ให้โหลดชื่อเดิมมาใช้
          const { data: existingDepartment, error: lookupError } = await supabase
            .from('departments').select('id, name, is_active').ilike('name', departmentName).maybeSingle();
          if (lookupError || !existingDepartment) throw createDepartmentError;
          departmentByName.set(key, existingDepartment);
        } else {
          departmentByName.set(key, createdDepartment);
        }
      }
      onDepartmentsChange([...departmentByName.values()].sort((a, b) => a.name.localeCompare(b.name, 'th')));

      // ทะเบียนพนักงานเป็นข้อมูลบุคลากร ไม่สร้างบัญชี Auth และไม่เรียก invite-employee
      // ใช้ employee_code แบบคงที่จากลำดับแถว + ข้อมูลบุคคล เพื่อให้นำเข้าไฟล์เดิมซ้ำได้โดยไม่สร้างแถวซ้ำ
      const stableCode = (value) => {
        let hash = 2166136261;
        for (let j = 0; j < value.length; j++) { hash ^= value.charCodeAt(j); hash = Math.imul(hash, 16777619); }
        return `CSV-${(hash >>> 0).toString(16).toUpperCase()}`;
      };
      for (let i = 1; i < lines.length; i++) {
        const values = parseLine(lines[i]);
        const firstName = firstNameIndex >= 0 ? values[firstNameIndex] || '' : '';
        const lastName = lastNameIndex >= 0 ? values[lastNameIndex] || '' : '';
        const fullName = fullNameIndex >= 0
          ? (values[fullNameIndex] || '').trim()
          : `${firstName} ${lastName}`.trim();
        const departmentName = departmentIndex >= 0 ? (values[departmentIndex] || '').trim() : '';
        const position = positionIndex >= 0 ? (values[positionIndex] || '').trim() : '';
        const importedRole = roleIndex >= 0 ? (values[roleIndex] || '').trim().toLowerCase() : 'requester';
        const role = ['requester', 'approver', 'store_head', 'admin'].includes(importedRole) ? importedRole : 'requester';
        const department = departmentByName.get(normalize(departmentName));

        if (!fullName) { failures.push(`แถว ${i + 1}: กรุณาระบุชื่อพนักงาน`); continue; }
        if (departmentName && !department) {
          failures.push(`แถว ${i + 1} (${fullName}): ไม่พบแผนก "${departmentName}" หรือชื่อแผนกไม่ตรงกับระบบ`);
          continue;
        }

        const employee = {
          first_name: firstName || fullName.split(/\s+/)[0] || '',
          last_name: lastName || fullName.split(/\s+/).slice(1).join(' ') || null,
          full_name: fullName,
          department_id: department?.id || null,
          position: position || null,
          role,
          employee_code: stableCode(`${i}|${normalize(fullName)}|${normalize(departmentName)}|${normalize(position)}`),
          is_active: true,
        };
        try {
          const { error } = await supabase.from('employee_directory').upsert(employee, { onConflict: 'employee_code' });
          if (error) throw error;
          successCount++;
        } catch (err) {
          failures.push(`แถว ${i + 1} (${fullName}): ${err.message || 'บันทึกทะเบียนพนักงานไม่สำเร็จ'}`);
        }
      }

      setBulkEmployeeStatus(
        `เพิ่มสำเร็จ ${successCount} รายการ${failures.length ? ` · ไม่สำเร็จ ${failures.length} รายการ\n${failures.slice(0, 15).join('\n')}` : ''}`
      );
      setBulkEmployeeFile(null);
      event.target.reset();
      await loadEmployeeDirectory();
    } catch (err) {
      setBulkEmployeeStatus(err.message || 'อ่านไฟล์ไม่สำเร็จ');
    } finally {
      setBulkEmployeeBusy(false);
    }
  }

  return (
    <>
      <PageHeading page="invite" title={PAGE_TITLES.invite} onNavigate={onNavigate} />

      <section className="parts-panel">
        <h3>เชิญพนักงาน</h3>

        <form className="invite-form" onSubmit={handleInviteEmployee}>
          <style>{`
            .invite-form {
              display: grid;
              grid-template-columns: minmax(130px, 240px) minmax(0, 1fr);
              align-items: center;
              gap: 14px 20px;
              margin-top: 18px;
              max-width: 820px;
            }
            .invite-form label {
              margin: 0;
              font-weight: 600;
              color: #334155;
              text-align: left;
            }
            .invite-form .search-input {
              margin: 0;
              background: #fff;
              color: #0f172a;
              border: 1px solid #cbd5e1;
            }
            .invite-form .search-input:focus {
              outline: none;
              border-color: #2f5d8f;
              box-shadow: 0 0 0 3px #2f5d8f22;
            }
            .invite-form button[type="submit"] {
              grid-column: 2;
              justify-self: start;
            }
            @media (max-width: 600px) {
              .invite-form { grid-template-columns: minmax(0, 1fr); gap: 6px; }
              .invite-form label { margin-top: 8px; }
              .invite-form button[type="submit"] { grid-column: 1; }
            }
          `}</style>
          <label htmlFor="invite-username">Username สำหรับเข้าสู่ระบบ</label>
          <input id="invite-username" type="text" className="search-input" autoComplete="off" minLength={3} maxLength={40} required placeholder="เช่น somchai.j" value={inviteUsername} onChange={(event) => setInviteUsername(event.target.value)} />

          <label htmlFor="invite-full-name">
            ชื่อ–นามสกุล
          </label>

          <input
            id="invite-full-name"
            className="search-input"
            value={inviteFullName}
            onChange={(event) =>
              setInviteFullName(event.target.value)
            }
            maxLength={150}
            required
          />

          {mobile ? (
            // มือถือ: ติ๊กเลือกเป็นรายการ อ่านชื่อแผนกได้เต็ม และเลือกหลายแผนกได้ง่าย
            <div className="invite-departments" role="group" aria-label="แผนก">
              <span>แผนก</span>
              <style>{`
                .invite-departments { display: grid; gap: 6px; }
                .invite-departments > div { max-height: 260px; overflow-y: auto; border: 1.5px solid #c9d7e8; border-radius: 12px; background: #fff; }
                #root .app-main .invite-departments label { display: flex; align-items: center; gap: 12px; min-height: 48px; margin: 0; padding: 8px 12px; font-weight: 500; border-bottom: 1px solid #e5edf7; }
                #root .app-main .invite-departments input { flex: none; width: 22px; height: 22px; margin: 0; }
              `}</style>
              <div>
                {departments.filter((department) => department.is_active).map((department) => (
                  <label key={department.id}>
                    <input
                      type="checkbox"
                      checked={inviteDepartmentIds.includes(department.id)}
                      onChange={(event) => {
                        const { checked } = event.target;
                        setInviteDepartmentIds((ids) => (checked ? [...ids, department.id] : ids.filter((id) => id !== department.id)));
                      }}
                    />
                    <span>{department.name}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <>
              <label htmlFor="invite-department">แผนก</label>

              <select
                id="invite-department"
                className="search-input"
                multiple
                value={inviteDepartmentIds}
                onChange={(event) =>
                  setInviteDepartmentIds(Array.from(event.target.selectedOptions, (option) => option.value))
                }
                required
                style={{ minHeight: 110 }}
              >
                {departments
                  .filter((department) => department.is_active)
                  .map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
              </select>
            </>
          )}
          <small className="description">เลือกได้มากกว่า 1 แผนก{mobile ? (inviteDepartmentIds.length ? ` · เลือกแล้ว ${inviteDepartmentIds.length}` : '') : ' (กด Ctrl ค้างไว้เพื่อเลือกหลายรายการ)'}</small>

          <label htmlFor="invite-role">
            บทบาทผู้ใช้งาน
          </label>

          <select
            id="invite-role"
            className="search-input"
            value={inviteRole}
            onChange={(event) =>
              setInviteRole(event.target.value)
            }
            required
          >
            <option value="requester">ผู้รับของหรือคืนของ</option>
            <option value="approver">ผู้อนุมัติใบเบิก</option>
            <option value="store_head">ผู้อนุมัติจ่ายของหรือรับคืน</option>
          </select>

          <label htmlFor="invite-password">
            รหัสผ่านเริ่มต้น
          </label>

          <div>
            <input
              id="invite-password"
              type="password"
              className="search-input"
              autoComplete="off"
              placeholder="กำหนดรหัสผ่าน 8-72 ตัวอักษร"
              value={invitePassword}
              onChange={(event) =>
                setInvitePassword(event.target.value)
              }
              minLength={8}
              maxLength={72}
              required
            />
            <small className="description">
              กำหนดรหัสผ่านสำหรับบัญชีใหม่ (8-72 ตัวอักษร) พนักงานเข้าสู่ระบบด้วย Username นี้
            </small>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={
              inviteSubmitting || departmentLoading
            }
          >
            {inviteSubmitting
              ? 'กำลังดำเนินการ...'
              : 'สร้างบัญชีพนักงาน'}
          </button>
        </form>

        <div className="invite-bulk-panel" style={{ marginTop: 28, padding: 18, border: '1px solid #dbe3ee', borderRadius: 12, maxWidth: 820 }}>
          <h4 style={{ marginTop: 0 }}>เพิ่มพนักงานหลายคนพร้อมกัน</h4>
          <p className="description">
            กรอกข้อมูลแยกเป็นรายคนในไฟล์ตัวอย่าง โดยกำหนดชื่อ นามสกุล แผนก ตำแหน่ง และบทบาทได้แตกต่างกันในแต่ละแถว
            ระบบจะสร้างแผนกที่ยังไม่มีให้อัตโนมัติ และนำเข้าบทบาทเพื่อใช้จัดสายบังคับบัญชา
          </p>
          <form onSubmit={handleBulkInviteEmployees}>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="ไฟล์ CSV รายชื่อพนักงาน"
              onChange={(event) => setBulkEmployeeFile(event.target.files?.[0] || null)}
              disabled={bulkEmployeeBusy}
            />
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
              <button type="submit" className="refresh-button" disabled={bulkEmployeeBusy || !bulkEmployeeFile}>
                {bulkEmployeeBusy ? 'กำลังเพิ่มรายชื่อ...' : 'นำเข้าพนักงานจาก CSV'}
              </button>
              <button type="button" className="secondary-button" onClick={() => {
                const csv = [
                  'first_name,last_name,department,position',
                  'สมชาย,ใจดี,คลังสินค้า,เจ้าหน้าที่คลัง',
                  'สมหญิง,รักงาน,บัญชี,,',
                  'วิชัย,ตั้งใจ,คลังสินค้า,หัวหน้าสโตร์',
                ].join('\r\n');
                // UTF-8 BOM เป็น byte จริง เพื่อให้ Excel เปิดภาษาไทยได้ถูกต้อง
                const utf8Bom = new Uint8Array([0xEF, 0xBB, 0xBF]);
                const blob = new Blob([utf8Bom, csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = 'employee-import-template.csv';
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
              }}>ดาวน์โหลดไฟล์ตัวอย่าง CSV</button>
            </div>
          </form>
          <small className="description" style={{ display: 'block', marginTop: 10 }}>
            นำเข้าเป็นทะเบียนพนักงานแยกจากบัญชีเข้าสู่ระบบ ไม่สร้างบัญชี Login;
            นามสกุลและตำแหน่งเว้นว่างได้ ระบบจะสร้างแผนกจากไฟล์ให้อัตโนมัติ และใช้บทบาท requester/approver จัดสายบังคับบัญชา
          </small>
          {bulkEmployeeStatus && <p className="message" style={{ whiteSpace: 'pre-wrap' }}>{bulkEmployeeStatus}</p>}
        </div>

        <div className="parts-panel" style={{ marginTop: 22 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>ทะเบียนพนักงานทั้งหมด ({employeeDirectory.length} คน)</h3>
            <button type="button" className="secondary-button" onClick={loadEmployeeDirectory} disabled={employeeDirectoryLoading}>
              {employeeDirectoryLoading ? 'กำลังโหลด...' : 'รีเฟรชรายชื่อ'}
            </button>
          </div>
          {employeeDirectoryError && <p className="error-message">{employeeDirectoryError}</p>}
          {employeeDirectoryLoading ? <p className="description">กำลังโหลดทะเบียนพนักงาน...</p> : (
            <div className="table-wrap" style={{ overflowX: 'auto', marginTop: 14 }}> <table className="data-table stack-table" style={{ width: '100%' }}> <thead><tr><th>ลำดับ</th><th>ชื่อ-นามสกุล</th><th>แผนก</th><th>ตำแหน่ง</th><th>บทบาท</th><th>สถานะ</th></tr></thead>
                <tbody>
                  {employeeDirectory.map((employee, index) => {
                    const department = departments.find((item) => String(item.id) === String(employee.department_id));
                    return <tr key={employee.id}>
                      <td data-label="ลำดับ">{index + 1}</td>
                      <td data-label="ชื่อ-นามสกุล">{employee.full_name || `${employee.first_name || ''} ${employee.last_name || ''}`.trim()}</td>
                      <td data-label="แผนก">{department?.name || '-'}</td>
                      <td data-label="ตำแหน่ง">{employee.position || '-'}</td>
                      <td data-label="บทบาท">{({ requester: 'ผู้ขอเบิก', approver: 'หัวหน้า/ผู้อนุมัติ', store_head: 'หัวหน้าคลัง', admin: 'ผู้ดูแลระบบ' }[employee.role] || 'ผู้ขอเบิก')}</td>
                      <td data-label="สถานะ">{employee.is_active ? 'ปฏิบัติงาน' : 'ไม่ปฏิบัติงาน'}</td>
                    </tr>;
                  })}
                  {!employeeDirectory.length && <tr><td colSpan="6" className="empty-state">ยังไม่มีรายชื่อพนักงานในทะเบียน</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {inviteMessage && (
          <p className="message">{inviteMessage}</p>
        )}

        {inviteError && (
          <p className="error-message">{inviteError}</p>
        )}
      </section>
    </>
  );
}
