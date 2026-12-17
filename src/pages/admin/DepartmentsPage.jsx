import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { PAGE_TITLES } from '../../lib/core/pageMeta.js';
import { PageHeading } from '../../components/common/PageHeading.jsx';

/**
 * จัดการแผนก (เฉพาะ admin): เพิ่ม / แก้ชื่อ / ปิด-เปิดใช้งาน
 * - รายการแผนกและสถานะโหลดอยู่ที่ MainApp (ฟอร์มเชิญพนักงานใช้ร่วม) หน้านี้รับมาแสดงและเรียก onRefresh หลังบันทึก
 * - state ของฟอร์ม/การแก้ไข/ข้อความ อยู่ในหน้านี้เอง เปิดหน้าใหม่แล้วเริ่มสะอาดเสมอ
 */
export default function DepartmentsPage({ departments, loading, loadError, isAdmin, onRefresh, onNavigate }) {
  const handleDepartmentRefresh = onRefresh;
  const [departmentName, setDepartmentName] = useState('');
  const [departmentMessage, setDepartmentMessage] = useState('');
  const [departmentError, setDepartmentError] = useState('');
  const [departmentSubmitting, setDepartmentSubmitting] = useState(false);
  const [departmentEditingId, setDepartmentEditingId] = useState(null);
  const [departmentEditForm, setDepartmentEditForm] = useState({ name: '' });
  const [departmentSavingEdit, setDepartmentSavingEdit] = useState(false);
  const [departmentDeactivatingId, setDepartmentDeactivatingId] = useState(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const keyword = search.trim().toLocaleLowerCase('th-TH');
  const shown = departments.filter((d) =>
    (status === 'all' || (status === 'active') === Boolean(d.is_active))
    && String(d.name || '').toLocaleLowerCase('th-TH').includes(keyword));
  const activeCount = departments.filter((d) => d.is_active).length;

  // ข้อผิดพลาดจากการกดปุ่มในหน้านี้ มาก่อนข้อผิดพลาดตอนโหลดรายการ
  const shownError = departmentError || loadError;

  // เดิมการรีเฟรชล้างข้อความผิดพลาดค้างด้วย (ตอนโหลดใหม่) จึงคงพฤติกรรมเดิมไว้
  function handleRefreshClick() {
    setDepartmentError('');
    handleDepartmentRefresh();
  }

  // --------------------------------------------------
  // 8. เพิ่มแผนก
  // --------------------------------------------------
  async function handleAddDepartment(event) {
    event.preventDefault();
    setDepartmentMessage('');
    setDepartmentError('');

    if (!isAdmin) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์เพิ่มแผนก');
      return;
    }

    const name = departmentName.trim();

    if (!name) {
      setDepartmentError('กรุณากรอกชื่อแผนก');
      return;
    }

    setDepartmentSubmitting(true);

    try {
      const { error } = await supabase
.from('departments')
.insert({
  name,
  is_active: true,
});

      if (error) throw error;

      setDepartmentName('');
      setDepartmentMessage('เพิ่มแผนกสำเร็จ');
      handleDepartmentRefresh();
    } catch (err) {
      console.error('Add department error:', err);

      if (err?.code === '23505') {
setDepartmentError(
  'ชื่อแผนกนี้มีอยู่แล้ว กรุณาตรวจสอบชื่อแผนก'
);
      } else {
setDepartmentError(
  `เพิ่มแผนกไม่สำเร็จ: ${
    err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'
  }`
);
      }
    } finally {
      setDepartmentSubmitting(false);
    }
  }

  function startDepartmentEdit(department) {
    setDepartmentEditingId(department.id);
    setDepartmentEditForm({
      name: department.name || '',
    });
    setDepartmentMessage('');
    setDepartmentError('');
  }

  function cancelDepartmentEdit() {
    setDepartmentEditingId(null);
    setDepartmentEditForm({ name: '' });
    setDepartmentError('');
  }

  // --------------------------------------------------
  // 9. แก้ไขแผนก
  // --------------------------------------------------
  async function handleSaveDepartmentEdit() {
    if (!isAdmin || !departmentEditingId) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์แก้ไขแผนก');
      return;
    }

    const name = departmentEditForm.name.trim();

    if (!name) {
      setDepartmentError('กรุณากรอกชื่อแผนก');
      return;
    }

    setDepartmentSavingEdit(true);
    setDepartmentError('');
    setDepartmentMessage('');

    try {
      const { error } = await supabase
.from('departments')
.update({ name })
.eq('id', departmentEditingId);

      if (error) throw error;

      setDepartmentEditingId(null);
      setDepartmentEditForm({ name: '' });
      setDepartmentMessage('บันทึกการแก้ไขแผนกสำเร็จ');
      handleDepartmentRefresh();
    } catch (err) {
      console.error('Update department error:', err);

      if (err?.code === '23505') {
setDepartmentError(
  'ชื่อแผนกนี้มีอยู่แล้ว กรุณาตรวจสอบชื่อแผนก'
);
      } else {
setDepartmentError(
  `แก้ไขแผนกไม่สำเร็จ: ${
    err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'
  }`
);
      }
    } finally {
      setDepartmentSavingEdit(false);
    }
  }

  // --------------------------------------------------
  // 10. ปิดใช้งานแผนก
  // --------------------------------------------------
  async function handleDeactivateDepartment(department) {
    if (!isAdmin) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์ปิดใช้งานแผนก');
      return;
    }

    if (!department.is_active) {
      setDepartmentError('แผนกนี้ปิดใช้งานอยู่แล้ว');
      return;
    }

    const confirmed = window.confirm(
      `ต้องการปิดใช้งานแผนก "${department.name}" ใช่หรือไม่?\n\nข้อมูลแผนกจะไม่ถูกลบออกจากฐานข้อมูล`
    );

    if (!confirmed) return;

    setDepartmentDeactivatingId(department.id);
    setDepartmentError('');
    setDepartmentMessage('');

    try {
      const { data, error } = await supabase
.from('departments')
.update({ is_active: false })
.eq('id', department.id)
.select('id, name, is_active');

      if (error) throw error;

      if (!data || data.length === 0) {
throw new Error(
  'ไม่มีข้อมูลที่ถูกแก้ไข กรุณาตรวจสอบสิทธิ์ RLS'
);
      }

      if (departmentEditingId === department.id) {
cancelDepartmentEdit();
      }

      setDepartmentMessage(
`ปิดใช้งานแผนก "${department.name}" สำเร็จ`
      );

      handleDepartmentRefresh();
    } catch (err) {
      console.error('Deactivate department error:', err);

      setDepartmentError(
`ปิดใช้งานแผนกไม่สำเร็จ: ${
  err?.message ||
  'กรุณาตรวจสอบสิทธิ์ RLS และข้อมูลที่เชื่อมโยงกับแผนก'
}`
      );
    } finally {
      setDepartmentDeactivatingId(null);
    }
  }

  // --------------------------------------------------
  // 11. เปิดใช้งานแผนก
  // --------------------------------------------------
  async function handleActivateDepartment(department) {
    if (!isAdmin) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์เปิดใช้งานแผนก');
      return;
    }

    if (department.is_active) {
      setDepartmentError('แผนกนี้เปิดใช้งานอยู่แล้ว');
      return;
    }

    const confirmed = window.confirm(
      `ต้องการเปิดใช้งานแผนก "${department.name}" ใช่หรือไม่?`
    );

    if (!confirmed) return;

    setDepartmentDeactivatingId(department.id);
    setDepartmentError('');
    setDepartmentMessage('');

    try {
      const { data, error } = await supabase
.from('departments')
.update({ is_active: true })
.eq('id', department.id)
.select('id, name, is_active');

      if (error) throw error;

      if (!data || data.length === 0) {
throw new Error(
  'ไม่มีข้อมูลที่ถูกแก้ไข กรุณาตรวจสอบสิทธิ์ RLS'
);
      }

      setDepartmentMessage(
`เปิดใช้งานแผนก "${department.name}" สำเร็จ`
      );

      handleDepartmentRefresh();
    } catch (err) {
      console.error('Activate department error:', err);

      setDepartmentError(
`เปิดใช้งานแผนกไม่สำเร็จ: ${
  err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ใน Supabase'
}`
      );
    } finally {
      setDepartmentDeactivatingId(null);
    }
  }

  return (
    <>
      <PageHeading page="departments" title={PAGE_TITLES.departments} onNavigate={onNavigate} />

      <section className="parts-panel">
        <div className="parts-heading">
          <div>
            <h3>จัดการแผนก</h3>
          </div>

          <button
            type="button"
            className="refresh-button"
            onClick={handleRefreshClick}
            disabled={
              loading || departmentSavingEdit
            }
          >
            {loading
              ? 'กำลังโหลด...'
              : 'รีเฟรชแผนก'}
          </button>
        </div>

        <form
          onSubmit={handleAddDepartment}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <label
            htmlFor="department-name"
            style={{ margin: 0, whiteSpace: 'nowrap' }}
          >
            ชื่อแผนก
          </label>

          <input
            id="department-name"
            className="search-input"
            style={{ flex: '1 1 240px', width: 'auto', margin: 0 }}
            value={departmentName}
            onChange={(event) =>
              setDepartmentName(event.target.value)
            }
            placeholder="กรอกชื่อแผนก"
            maxLength={150}
            required
          />

          <button
            type="submit"
            className="refresh-button"
            disabled={departmentSubmitting}
          >
            {departmentSubmitting
              ? 'กำลังเพิ่ม...'
              : 'เพิ่มแผนก'}
          </button>
        </form>

        {departmentMessage && (
          <p className="message">{departmentMessage}</p>
        )}

        {shownError && (
          <p className="error-message">
            {shownError}
          </p>
        )}

        {loading ? (
          <p className="empty-state">
            กำลังโหลดแผนก...
          </p>
        ) : (
          <>
          <div className="list-tools">
            <input type="search" className="search-input" aria-label="ค้นหาแผนก" placeholder="ค้นหาชื่อแผนก" value={search} onChange={(event) => setSearch(event.target.value)} />
            {[['all', 'ทั้งหมด', departments.length], ['active', 'ใช้งานอยู่', activeCount], ['inactive', 'ปิดแล้ว', departments.length - activeCount]].map(([key, label, count]) => (
              <button key={key} type="button" className="chip" aria-pressed={status === key} onClick={() => setStatus(key)}>{label} {count}</button>
            ))}
          </div>
          <div className="table-wrap table-wrap-sticky">
            <table className="parts-table">
              <thead>
                <tr>
                  <th>ชื่อแผนก</th>
                  <th>สถานะ</th>
                  <th>จัดการ</th>
                </tr>
              </thead>

              <tbody>
                {shown.map((department) => {
                  const editing =
                    departmentEditingId === department.id;

                  const deactivating =
                    departmentDeactivatingId === department.id;

                  return (
                    <tr key={department.id}>
                      <td>
                        {editing ? (
                          <input
                            className="search-input inline-edit-input"
                            aria-label="ชื่อแผนก"
                            value={departmentEditForm.name}
                            onChange={(event) =>
                              setDepartmentEditForm(
                                (current) => ({
                                  ...current,
                                  name: event.target.value,
                                })
                              )
                            }
                            maxLength={150}
                            autoFocus
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') handleSaveDepartmentEdit();
                              if (event.key === 'Escape') cancelDepartmentEdit();
                            }}
                          />
                        ) : (
                          department.name
                        )}
                      </td>

                      <td>
                        {department.is_active
                          ? 'เปิดใช้งาน'
                          : 'ปิดใช้งาน'}
                      </td>

                      <td className="action-cell">
                        {editing ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={
                                handleSaveDepartmentEdit
                              }
                              disabled={departmentSavingEdit}
                            >
                              {departmentSavingEdit
                                ? 'กำลังบันทึก...'
                                : 'บันทึก'}
                            </button>

                            <button
                              type="button"
                              className="btn btn-neutral"
                              onClick={cancelDepartmentEdit}
                              disabled={departmentSavingEdit}
                            >
                              ยกเลิก
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="refresh-button"
                              onClick={() =>
                                startDepartmentEdit(
                                  department
                                )
                              }
                              disabled={
                                departmentSavingEdit ||
                                deactivating
                              }
                            >
                              แก้ไข
                            </button>

                            {department.is_active ? (
                              <button
                                type="button"
                                className="danger-button"
                                onClick={() =>
                                  handleDeactivateDepartment(
                                    department
                                  )
                                }
                                disabled={
                                  deactivating ||
                                  departmentSavingEdit
                                }
                              >
                                {deactivating
                                  ? 'กำลังดำเนินการ...'
                                  : 'ปิดใช้งาน'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="refresh-button"
                                onClick={() =>
                                  handleActivateDepartment(
                                    department
                                  )
                                }
                                disabled={
                                  deactivating ||
                                  departmentSavingEdit
                                }
                              >
                                {deactivating
                                  ? 'กำลังดำเนินการ...'
                                  : 'เปิดใช้งาน'}
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {departments.length === 0 &&
                  !shownError && (
                    <tr>
                      <td
                        colSpan="3"
                        className="empty-state"
                      >
                        ยังไม่มีข้อมูลแผนก
                      </td>
                    </tr>
                  )}
                {departments.length > 0 && shown.length === 0 && (
                  <tr><td colSpan="3" className="empty-state">ไม่พบแผนกที่ตรงกับการค้นหา</td></tr>
                )}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </>
  );
}
