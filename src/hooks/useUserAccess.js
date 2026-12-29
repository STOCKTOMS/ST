import { useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';
import { ROLE_DISPLAY_LABELS, ROLE_DISPLAY_ORDER } from '../lib/core/pageMeta.js';

// สิทธิ์และข้อมูลของผู้ใช้ที่ล็อกอินอยู่: บทบาท, ชื่อ-นามสกุล, รายการแผนก
// และบังคับเปลี่ยนรหัสผ่านที่ผู้ดูแลตั้งให้ (ทุกครั้งที่เปิดแอป)
// ย้ายมาจาก MainApp ใน App.jsx
// หมายเหตุ: สิทธิ์ที่ได้จากที่นี่ใช้ซ่อน/แสดงเมนูฝั่งหน้าเว็บเท่านั้น ไม่ใช่การป้องกันจริง (ดู docs/known-gaps.md หัวข้อ 1)
export default function useUserAccess(user) {
  const [departments, setDepartments] = useState([]);
  const [departmentLoading, setDepartmentLoading] = useState(false);
  const [departmentError, setDepartmentError] = useState('');
  const [departmentReloadKey, setDepartmentReloadKey] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isStoreHead, setIsStoreHead] = useState(false);
  const [isApprover, setIsApprover] = useState(false);
  const [userFullName, setUserFullName] = useState('');
  const [userRoleLabel, setUserRoleLabel] = useState('');
  // ผูกกับ id ไม่ใช่ตัว object: Supabase ส่ง user object ใหม่ทุกครั้งที่ token ต่ออายุหรือกลับมาที่แท็บ
  // ถ้าผูกกับ object จะยิงคิวรีบทบาท/โปรไฟล์/แผนกซ้ำและกะพริบสถานะโหลดโดยไม่จำเป็น
  const userId = user?.id;
  // id ของผู้ใช้ที่โหลดบทบาทเสร็จแล้ว (สำเร็จหรือไม่ก็ตาม) ก่อนหน้านั้นห้ามสรุปว่า "ไม่มีสิทธิ์"
  const [accessUserId, setAccessUserId] = useState('');

  useEffect(() => {
    if (!userId) {
      setDepartments([]);
      setIsAdmin(false);
      setIsStoreHead(false);
      setIsApprover(false);
      // ล้างชื่อ/บทบาทด้วย ไม่งั้นคนถัดไปที่ล็อกอินในเครื่องเดียวกันเห็นชื่อคนก่อนหน้าจนกว่าโหลดเสร็จ
      setUserFullName('');
      setUserRoleLabel('');
      setDepartmentError('');
      setDepartmentLoading(false);
      return;
    }

    let active = true;

    async function load() {
      setDepartmentLoading(true);
      setDepartmentError('');

      try {
        const { data: roleData, error: roleError } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', userId);

        if (roleError) throw roleError;
        if (!active) return;

        const roleValues = (roleData ?? []).map((item) => item.role);
        const admin = roleValues.includes('admin');

        setIsAdmin(admin);
        // หัวหน้าสโตร์ (store_head) เท่านั้นที่จ่ายของ/รับคืนได้ (นอกจาก admin)
        // บทบาท store_head แสดงชื่อว่า "ผู้อนุมัติจ่ายของหรือรับคืน" (storekeeper เลิกใช้แล้ว)
        setIsStoreHead(roleValues.includes('store_head'));
        setIsApprover(
          roleValues.includes('approver') || roleValues.includes('department_approver')
        );
        setAccessUserId(userId);

        // ชื่อ-นามสกุลและบทบาทสำหรับแสดงในเมนูซ้ายล่าง (ถ้าโหลดไม่ได้ จะไม่ขัดขวางส่วนอื่น)
        const topRole = ROLE_DISPLAY_ORDER.find((role) => roleValues.includes(role));
        setUserRoleLabel(topRole ? ROLE_DISPLAY_LABELS[topRole] : '');

        const { data: ownProfile } = await supabase
          .from('profiles')
          .select('full_name, must_change_password')
          .eq('user_id', userId)
          .maybeSingle();

        if (!active) return;
        setUserFullName(ownProfile?.full_name?.trim() || '');

        // บังคับเปลี่ยนรหัสผ่านที่ผู้ดูแลตั้งให้ ทุกครั้งที่เปิดแอป (เดิมบังคับแค่ตอนกดล็อกอิน เปิดหน้าอื่นข้ามได้)
        // ธงจะถูกล้างโดย trigger ในฐานข้อมูลเมื่อเปลี่ยนรหัสสำเร็จ (20261113_security_hardening.sql)
        // ตัวกันวนซ้ำ: ถ้าเปลี่ยนรหัสสำเร็จในเซสชันนี้แล้ว จะไม่เด้งกลับอีก
        if (ownProfile?.must_change_password === true) {
          let changed = false;
          try { changed = sessionStorage.getItem('toms_pw_changed') === '1'; } catch { /* ใช้ sessionStorage ไม่ได้ */ }
          if (!changed) {
            window.location.assign('/set-password?force=1');
            return;
          }
        }

        let query = supabase
          .from('departments')
          .select('id, name, is_active')
          .order('name', { ascending: true });

        if (!admin) query = query.eq('is_active', true);

        const { data, error } = await query;

        if (error) throw error;
        if (!active) return;

        setDepartments(data ?? []);
      } catch (err) {
        console.error('Load departments error:', err);
        if (active) {
          setAccessUserId(userId);
          setDepartmentError(
            `โหลดแผนกไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ใน Supabase'}`
          );
        }
      } finally {
        if (active) setDepartmentLoading(false);
      }
    }

    load();

    return () => {
      active = false;
    };
  }, [userId, departmentReloadKey]);

  return {
    departments,
    setDepartments,
    departmentLoading,
    departmentError,
    clearDepartmentError: () => setDepartmentError(''),
    reloadDepartments: () => setDepartmentReloadKey((current) => current + 1),
    accessReady: Boolean(userId) && accessUserId === userId,
    isAdmin,
    isStoreHead,
    isApprover,
    userFullName,
    userRoleLabel,
  };
}
