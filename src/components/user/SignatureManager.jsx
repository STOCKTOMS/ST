import Icon from '../common/Icon.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { formatDateTime } from '../request/RequestDocument.jsx';

const CANVAS_W = 600;
const CANVAS_H = 220;
const OUTPUT_MAX_W = 360;
const OUTPUT_MAX_H = 140;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_DATA_LENGTH = 280000; // ต้องไม่เกิน check ใน SQL (300,000)
const INK = '#1e3a8a';

const ROLE_LABELS = {
  admin: 'ผู้ดูแลระบบ',
  requester: 'ผู้รับของหรือคืนของ',
  approver: 'ผู้อนุมัติใบเบิก',
  store_head: 'ผู้อนุมัติจ่ายของหรือรับคืน',
};

// บทบาทที่เลิกใช้แล้ว: ไม่แสดงและกรองไม่ได้ (ตรงกับหน้า ข้อมูลผู้ใช้งาน)
const RETIRED_ROLES = ['viewer', 'storekeeper'];

const ROLE_OPTIONS = [
  { value: 'requester', label: 'ผู้รับของหรือคืนของ' },
  { value: 'approver', label: 'ผู้อนุมัติใบเบิก' },
  { value: 'store_head', label: 'ผู้อนุมัติจ่ายของหรือรับคืน' },
  { value: 'admin', label: 'ผู้ดูแลระบบ' },
];

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}

/** ตัดขอบว่างรอบลายเซ็น แล้วย่อให้ไม่เกินขนาดที่กำหนด → data URL (PNG โปร่งใส) */
function exportTrimmed(sourceCanvas) {
  const ctx = sourceCanvas.getContext('2d');
  const { width, height } = sourceCanvas;
  const { data } = ctx.getImageData(0, 0, width, height);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null; // ว่างเปล่า

  const pad = 6;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const scale = Math.min(1, OUTPUT_MAX_W / cropW, OUTPUT_MAX_H / cropH);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(cropW * scale));
  out.height = Math.max(1, Math.round(cropH * scale));
  const outCtx = out.getContext('2d');
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(sourceCanvas, minX, minY, cropW, cropH, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

/** วาดรูปที่อัปโหลดลง canvas ขนาดมาตรฐาน (ทำพื้นขาวให้โปร่งใสได้) */
function drawUploadedImage(canvas, image, removeWhite) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);

  if (removeWhite) {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = imageData.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      // ประเมินความใกล้สีขาวแยกจากความสว่าง เพื่อเอาพื้นหลังขาว/เทาอ่อนออก
      // แต่ยังเก็บเส้นหมึกสีน้ำเงินหรือสีดำไว้
      const whiteness = Math.min(r, g, b);
      const spread = Math.max(r, g, b) - whiteness;
      if (whiteness >= 242 && spread <= 28) {
        px[i + 3] = 0;
      } else if (whiteness > 190 && spread <= 45) {
        px[i + 3] = Math.round(px[i + 3] * (242 - whiteness) / 52);
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพนี้ได้'));
    };
    image.src = url;
  });
}

export default function SignatureManager({
  isAdmin = false,
  onSignatureChange,
  // โหมดผู้ดูแลระบบจัดการลายเซ็นแทนพนักงาน: ระบุ managedUserId (มีบัญชีเข้าสู่ระบบ)
  // หรือ managedDirectoryId (อยู่ในทะเบียนพนักงานแต่ไม่มีบัญชี) อย่างใดอย่างหนึ่ง
  managedUserId = '',
  managedDirectoryId = '',
  managedUserName = '',
}) {
  const managed = Boolean(managedUserId || managedDirectoryId);
  const managedLabel = managedUserName || 'พนักงานคนนี้';
  const showAdminOverview = isAdmin && !managed;
  const [userId, setUserId] = useState('');
  const [current, setCurrent] = useState(null); // { signature_data, updated_at }
  const [loading, setLoading] = useState(true);
  const [loadedOk, setLoadedOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState('');
  const [pageMessage, setPageMessage] = useState('');

  const [mode, setMode] = useState('draw'); // draw | upload
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef(null);
  const [hasInk, setHasInk] = useState(false);
  const [removeWhite, setRemoveWhite] = useState(true);
  const [uploadName, setUploadName] = useState('');

  const [adminRows, setAdminRows] = useState([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminBusyId, setAdminBusyId] = useState('');
  const [adminDepartments, setAdminDepartments] = useState([]);
  const [adminSearch, setAdminSearch] = useState('');
  const [adminDepartmentFilter, setAdminDepartmentFilter] = useState('all'); // all | none | <department id>
  const [adminRoleFilter, setAdminRoleFilter] = useState('all'); // all | none | <role>
  const [adminStatusFilter, setAdminStatusFilter] = useState('all'); // all | signed | unsigned

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
    setUploadName('');
  }, []);

  // แจ้งหน้าหลักทุกครั้งที่สถานะลายเซ็นเปลี่ยน (มี → ปลดล็อกระบบ / ลบ → ล็อกระบบ)
  useEffect(() => {
    if (loadedOk && !managed) onSignatureChange?.(Boolean(current));
  }, [current, loadedOk, managed, onSignatureChange]);

  const loadMine = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      let query;
      if (managedDirectoryId) {
        setUserId('');
        query = supabase
          .from('employee_directory_signatures')
          .select('signature_data, updated_at')
          .eq('employee_directory_id', managedDirectoryId);
      } else {
        let targetId = managedUserId;
        if (!targetId) {
          const { data: auth, error: authError } = await supabase.auth.getUser();
          if (authError || !auth?.user) throw new Error('กรุณาเข้าสู่ระบบใหม่');
          targetId = auth.user.id;
        }
        setUserId(targetId);
        query = supabase
          .from('user_signatures')
          .select('signature_data, updated_at')
          .eq('user_id', targetId);
      }
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      setCurrent(data || null);
      setLoadedOk(true);
    } catch (error) {
      console.error('Load signature error:', error);
      setPageError(
        `โหลดลายเซ็นไม่สำเร็จ: ${errorText(error)} (ตรวจสอบว่ารัน migration ของตารางลายเซ็นแล้ว)`
      );
    } finally {
      setLoading(false);
    }
  }, [managedUserId, managedDirectoryId]);

  const loadAdminRows = useCallback(async () => {
    if (!showAdminOverview) return;
    setAdminLoading(true);
    try {
      const [
        profilesResult,
        signaturesResult,
        departmentsResult,
        rolesResult,
        directoryResult,
        directorySignaturesResult,
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('user_id, full_name, position, is_active, department_id, employee_code, departments(name)')
          .order('full_name', { ascending: true }),
        supabase.from('user_signatures').select('user_id, signature_data, updated_at'),
        supabase.from('departments').select('id, name, is_active').order('name', { ascending: true }),
        supabase.from('user_roles').select('user_id, role'),
        supabase
          .from('employee_directory')
          .select('id, employee_code, first_name, last_name, full_name, department_id, position, role, is_active')
          .order('full_name', { ascending: true }),
        supabase.from('employee_directory_signatures').select('employee_directory_id, signature_data, updated_at'),
      ]);
      if (profilesResult.error) throw profilesResult.error;
      if (signaturesResult.error) throw signaturesResult.error;
      if (departmentsResult.error) throw departmentsResult.error;
      if (rolesResult.error) throw rolesResult.error;

      // ทะเบียนพนักงานเป็นส่วนเสริม: ถ้าโหลดไม่ได้ ยังแสดงผู้ใช้ที่มีบัญชีได้ตามเดิม
      if (directoryResult.error) console.error('Load employee directory error:', directoryResult.error);
      if (directorySignaturesResult.error) {
        console.error('Load directory signatures error:', directorySignaturesResult.error);
      }
      const directory = directoryResult.error ? [] : directoryResult.data ?? [];
      const directorySignatures = directorySignaturesResult.error ? [] : directorySignaturesResult.data ?? [];

      const departments = departmentsResult.data ?? [];
      const departmentNameById = Object.fromEntries(
        departments.map((department) => [String(department.id), department.name])
      );
      const signatureByUser = new Map(
        (signaturesResult.data ?? []).map((row) => [String(row.user_id), row])
      );
      const signatureByDirectory = new Map(
        directorySignatures.map((row) => [String(row.employee_directory_id), row])
      );
      const rolesByUser = new Map();
      (rolesResult.data ?? []).forEach((item) => {
        const key = String(item.user_id);
        rolesByUser.set(key, [...(rolesByUser.get(key) || []), item.role]);
      });

      // จับคู่ทะเบียนกับบัญชีด้วย employee_code เท่านั้น (เหมือนหน้า ข้อมูลผู้ใช้งาน)
      const directoryByCode = new Map();
      directory.forEach((employee) => {
        const code = String(employee.employee_code || '').trim().toLowerCase();
        if (code) directoryByCode.set(code, [...(directoryByCode.get(code) || []), employee]);
      });
      const matchedDirectoryIds = new Set();

      const accountRows = (profilesResult.data ?? []).map((profile) => {
        const code = String(profile.employee_code || '').trim().toLowerCase();
        const matches = code ? directoryByCode.get(code) || [] : [];
        const directoryRecord = matches.length === 1 ? matches[0] : null;
        if (directoryRecord) matchedDirectoryIds.add(String(directoryRecord.id));

        const userSignature = signatureByUser.get(String(profile.user_id)) || null;
        const directorySignature = directoryRecord
          ? signatureByDirectory.get(String(directoryRecord.id)) || null
          : null;
        const signature = userSignature || directorySignature;
        const departmentId = profile.department_id || directoryRecord?.department_id || null;

        return {
          key: `user-${profile.user_id}`,
          user_id: profile.user_id,
          directory_id: directoryRecord?.id ?? null,
          hasAccount: true,
          full_name: profile.full_name || directoryRecord?.full_name || '',
          position: profile.position || directoryRecord?.position || '',
          department_id: departmentId,
          departmentName: profile.departments?.name || departmentNameById[String(departmentId)] || '',
          is_active: profile.is_active !== false,
          roles: (rolesByUser.get(String(profile.user_id)) || []).filter((role) => !RETIRED_ROLES.includes(role)),
          signatureData: signature?.signature_data || '',
          signedAt: signature?.updated_at || null,
          signatureSource: userSignature ? 'user' : directorySignature ? 'directory' : '',
        };
      });

      // พนักงานในทะเบียนที่ยังไม่มีบัญชีเข้าสู่ระบบ (ผู้ดูแลระบบเพิ่มลายเซ็นให้ได้)
      const directoryOnlyRows = directory
        .filter((employee) => !matchedDirectoryIds.has(String(employee.id)))
        .map((employee) => {
          const signature = signatureByDirectory.get(String(employee.id)) || null;
          return {
            key: `directory-${employee.id}`,
            user_id: null,
            directory_id: employee.id,
            hasAccount: false,
            full_name:
              employee.full_name || `${employee.first_name || ''} ${employee.last_name || ''}`.trim(),
            position: employee.position || '',
            department_id: employee.department_id || null,
            departmentName: departmentNameById[String(employee.department_id)] || '',
            is_active: employee.is_active !== false,
            roles: employee.role && !RETIRED_ROLES.includes(employee.role) ? [employee.role] : [],
            signatureData: signature?.signature_data || '',
            signedAt: signature?.updated_at || null,
            signatureSource: signature ? 'directory' : '',
          };
        });

      setAdminDepartments(departments);
      setAdminRows([...accountRows, ...directoryOnlyRows]);
    } catch (error) {
      console.error('Load signature overview error:', error);
      setPageError(`โหลดสถานะลายเซ็นของผู้ใช้ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setAdminLoading(false);
    }
  }, [showAdminOverview]);

  useEffect(() => {
    loadMine();
    loadAdminRows();
  }, [loadMine, loadAdminRows]);

  // เตรียม canvas ครั้งแรก
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
  }, [mode, loading]);

  /* ---------- วาดลายเซ็น ---------- */
  const pointFromEvent = (event) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDraw = (event) => {
    if (saving) return;
    event.preventDefault();
    canvasRef.current.setPointerCapture?.(event.pointerId);
    drawingRef.current = true;
    const point = pointFromEvent(event);
    lastPointRef.current = point;

    const ctx = canvasRef.current.getContext('2d');
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(point.x, point.y, 1.6, 0, Math.PI * 2);
    ctx.fill();
    setHasInk(true);
  };

  const moveDraw = (event) => {
    if (!drawingRef.current) return;
    event.preventDefault();
    const ctx = canvasRef.current.getContext('2d');
    const point = pointFromEvent(event);
    const last = lastPointRef.current || point;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastPointRef.current = point;
  };

  const endDraw = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  /* ---------- อัปโหลดรูป ---------- */
  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPageError('');
    setPageMessage('');

    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setPageError('รองรับเฉพาะไฟล์รูปภาพ PNG, JPG หรือ WebP');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setPageError('ไฟล์ใหญ่เกินไป (ไม่เกิน 3 MB)');
      return;
    }
    try {
      const image = await loadImage(file);
      const canvas = canvasRef.current;
      drawUploadedImage(canvas, image, removeWhite);
      canvas.__source = image;
      setUploadName(file.name);
      setHasInk(true);
    } catch (error) {
      setPageError(errorText(error));
    }
  };

  const toggleRemoveWhite = (checked) => {
    setRemoveWhite(checked);
    const canvas = canvasRef.current;
    if (mode === 'upload' && canvas?.__source) drawUploadedImage(canvas, canvas.__source, checked);
  };

  /* ---------- บันทึก / ลบ ---------- */
  const save = async () => {
    if (saving) return;
    setPageError('');
    setPageMessage('');

    if (!managedDirectoryId && !userId) {
      setPageError('ยังโหลดข้อมูลผู้ใช้ไม่เสร็จ กรุณารอสักครู่แล้วลองใหม่');
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || !hasInk) {
      setPageError('กรุณาเซ็นชื่อหรืออัปโหลดรูปลายเซ็นก่อนบันทึก');
      return;
    }
    const dataUrl = exportTrimmed(canvas);
    if (!dataUrl) {
      setPageError('ไม่พบลายเซ็นในภาพ กรุณาลองใหม่');
      return;
    }
    if (dataUrl.length > MAX_DATA_LENGTH) {
      setPageError('ไฟล์ลายเซ็นใหญ่เกินไป กรุณาใช้ภาพที่เรียบง่ายกว่านี้');
      return;
    }
    if (
      !window.confirm(
        managed
          ? `ยืนยันบันทึกลายเซ็นแทน ${managedLabel} หรือไม่?\n(เอกสารที่ลงนามไปแล้วจะไม่เปลี่ยน)`
          : 'ยืนยันบันทึกลายเซ็นนี้หรือไม่?\nลายเซ็นจะถูกใส่ในเอกสารที่คุณอนุมัติหรือจ่ายวัสดุหลังจากนี้ (เอกสารที่ลงนามไปแล้วจะไม่เปลี่ยน)'
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      const stamp = new Date().toISOString();
      const { error } = managedDirectoryId
        ? await supabase
            .from('employee_directory_signatures')
            .upsert(
              { employee_directory_id: managedDirectoryId, signature_data: dataUrl, updated_at: stamp },
              { onConflict: 'employee_directory_id' }
            )
        : await supabase
            .from('user_signatures')
            .upsert(
              { user_id: userId, signature_data: dataUrl, updated_at: stamp },
              { onConflict: 'user_id' }
            );
      if (error) throw error;
      setPageMessage('บันทึกลายเซ็นเรียบร้อยแล้ว');
      clearCanvas();
      await loadMine();
      await loadAdminRows();
    } catch (error) {
      console.error('Save signature error:', error);
      setPageError(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const removeMine = async () => {
    if (!current || saving) return;
    if (!managedDirectoryId && !userId) return;
    if (
      !window.confirm(
        managed
          ? `ลบลายเซ็นของ ${managedLabel} หรือไม่?`
          : 'ลบลายเซ็นของคุณหรือไม่?\nหากไม่มีลายเซ็น คุณจะใช้งานระบบส่วนอื่นไม่ได้จนกว่าจะเพิ่มลายเซ็นใหม่'
      )
    ) {
      return;
    }
    setSaving(true);
    setPageError('');
    setPageMessage('');
    try {
      const { error } = managedDirectoryId
        ? await supabase.from('employee_directory_signatures').delete().eq('employee_directory_id', managedDirectoryId)
        : await supabase.from('user_signatures').delete().eq('user_id', userId);
      if (error) throw error;
      setPageMessage('ลบลายเซ็นแล้ว');
      await loadMine();
      await loadAdminRows();
    } catch (error) {
      console.error('Delete signature error:', error);
      setPageError(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  // ---- ตัวกรองสถานะลายเซ็นของผู้ใช้ (ผู้ดูแลระบบ) เหมือนหน้า ข้อมูลผู้ใช้งาน ----
  const getAdminRoles = (row) => row.roles || [];

  const adminSearchText = adminSearch.trim().toLowerCase();

  const filteredAdminRows = adminRows.filter((row) => {
    const rowRoles = getAdminRoles(row);
    const values = [
      row.full_name || '',
      row.position || '',
      row.departmentName || '',
      rowRoles.map((role) => ROLE_LABELS[role] || role).join(' '),
    ];
    const matchesSearch = values.some((value) => String(value).toLowerCase().includes(adminSearchText));
    const matchesDepartment =
      adminDepartmentFilter === 'all' ||
      (adminDepartmentFilter === 'none' && !row.department_id) ||
      String(row.department_id) === adminDepartmentFilter;
    const matchesRole =
      adminRoleFilter === 'all' ||
      (adminRoleFilter === 'none' && rowRoles.length === 0) ||
      rowRoles.includes(adminRoleFilter);
    const matchesStatus =
      adminStatusFilter === 'all' ||
      (adminStatusFilter === 'signed' && Boolean(row.signedAt)) ||
      (adminStatusFilter === 'unsigned' && !row.signedAt);
    return matchesSearch && matchesDepartment && matchesRole && matchesStatus;
  });

  const adminSignedCount = adminRows.filter((row) => row.signedAt).length;
  const adminUnsignedCount = adminRows.length - adminSignedCount;

  // จำนวนผู้ใช้ในแต่ละแผนก/บทบาท (นับจากผู้ใช้ทั้งหมด) ไว้แสดงในตัวเลือก
  const adminDepartmentCounts = {};
  let adminNoDepartmentCount = 0;
  adminRows.forEach((row) => {
    if (!row.department_id) {
      adminNoDepartmentCount += 1;
    } else {
      const key = String(row.department_id);
      adminDepartmentCounts[key] = (adminDepartmentCounts[key] || 0) + 1;
    }
  });

  // ผู้ใช้ 1 คนอาจมีหลายบทบาท จึงนับซ้ำได้
  const adminRoleCounts = {};
  let adminNoRoleCount = 0;
  adminRows.forEach((row) => {
    const rowRoles = getAdminRoles(row);
    if (rowRoles.length === 0) {
      adminNoRoleCount += 1;
    } else {
      rowRoles.forEach((role) => {
        adminRoleCounts[role] = (adminRoleCounts[role] || 0) + 1;
      });
    }
  });

  const adminDepartmentOptions = [...adminDepartments]
    .filter((department) => department.is_active !== false || adminDepartmentCounts[String(department.id)] > 0)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'th'));

  const adminHasActiveFilter =
    adminSearch.trim() !== '' ||
    adminDepartmentFilter !== 'all' ||
    adminRoleFilter !== 'all' ||
    adminStatusFilter !== 'all';

  const clearAdminFilters = () => {
    setAdminSearch('');
    setAdminDepartmentFilter('all');
    setAdminRoleFilter('all');
    setAdminStatusFilter('all');
  };

  const adminRemove = async (row) => {
    if (!isAdmin || adminBusyId) return;
    if (!window.confirm(`ลบลายเซ็นของ ${row.full_name || 'ผู้ใช้นี้'} หรือไม่?\nผู้ใช้ต้องเพิ่มลายเซ็นใหม่ก่อนอนุมัติ`)) return;
    setAdminBusyId(row.key);
    setPageError('');
    setPageMessage('');
    try {
      const { error } =
        row.signatureSource === 'directory'
          ? await supabase.from('employee_directory_signatures').delete().eq('employee_directory_id', row.directory_id)
          : await supabase.from('user_signatures').delete().eq('user_id', row.user_id);
      if (error) throw error;
      setPageMessage('ลบลายเซ็นของผู้ใช้แล้ว');
      await loadAdminRows();
      if (row.user_id && row.user_id === userId) await loadMine();
    } catch (error) {
      console.error('Admin delete signature error:', error);
      setPageError(errorText(error));
    } finally {
      setAdminBusyId('');
    }
  };

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <section className="parts-panel" style={{ padding: 20 }}>
        <div className="parts-heading">
          <div>
            <h3>{managed ? `ลายเซ็นของ ${managedLabel}` : 'จัดการลายเซ็น'}</h3>
            <p className="description">
              {managed
                ? 'ผู้ดูแลระบบเพิ่ม เปลี่ยน หรือลบลายเซ็นแทนพนักงานคนนี้ (ไม่กระทบลายเซ็นของคุณเอง)'
                : 'เพิ่มลายเซ็นของคุณเพื่อใช้ลงนามอัตโนมัติเมื่อสร้างใบเบิก อนุมัติ หรือจ่ายวัสดุ ลายเซ็นของแต่ละคนใช้ได้เฉพาะบัญชีของตนเอง'}
            </p>
          </div>
        </div>

        {pageError && <p className="error-message" role="alert">{pageError}</p>}
        {pageMessage && <p className="message" role="status">{pageMessage}</p>}

        {loading ? (
          <p className="empty-state">กำลังโหลด...</p>
        ) : (
          <div style={{ display: 'grid', gap: 18 }}>
            {/* ลายเซ็นปัจจุบัน */}
            <div style={{ padding: 16, border: '1px solid #dbe3ee', borderRadius: 10, background: '#fff' }}>
              <strong>ลายเซ็นปัจจุบัน</strong>
              {current ? (
                <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
                  <div style={{ padding: 10, border: '1px dashed #94a3b8', borderRadius: 8, background: '#fff' }}>
                    <img src={current.signature_data} alt="ลายเซ็นปัจจุบัน" style={{ display: 'block', maxWidth: 260, maxHeight: 110 }} />
                  </div>
                  <div style={{ fontSize: 13, color: '#667487' }}>
                    อัปเดตล่าสุด: {formatDateTime(current.updated_at)}
                    <div style={{ marginTop: 8 }}>
                      <button type="button" className="text-action" onClick={removeMine} disabled={saving}>
                        ลบลายเซ็น
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="description" style={{ marginTop: 8 }}>
                  {managed
                    ? 'ยังไม่มีลายเซ็นของพนักงานคนนี้'
                    : 'ยังไม่มีลายเซ็น — ต้องเพิ่มลายเซ็นก่อน จึงจะใช้งานระบบส่วนอื่นได้'}
                </p>
              )}
            </div>

            {/* เพิ่ม/เปลี่ยนลายเซ็น */}
            <div style={{ padding: 16, border: '1px solid #dbe3ee', borderRadius: 10, background: '#fff', display: 'grid', gap: 12 }}>
              <strong>{current ? 'เปลี่ยนลายเซ็น' : 'เพิ่มลายเซ็น'}</strong>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className={`page-tab${mode === 'draw' ? ' active' : ''}`} onClick={() => { setMode('draw'); clearCanvas(); }} disabled={saving}>
                  <Icon name="edit-3" size={16} /> เซ็นบนหน้าจอ
                </button>
                <button type="button" className={`page-tab${mode === 'upload' ? ' active' : ''}`} onClick={() => { setMode('upload'); clearCanvas(); }} disabled={saving}>
                  <Icon name="upload" size={16} /> อัปโหลดรูปลายเซ็น
                </button>
              </div>

              {mode === 'upload' && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFile} disabled={saving} />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#334155' }}>
                    <input type="checkbox" checked={removeWhite} onChange={(e) => toggleRemoveWhite(e.target.checked)} disabled={saving} />
                    ทำพื้นหลังสีขาวให้โปร่งใส (แนะนำสำหรับลายเซ็นบนกระดาษขาว)
                  </label>
                  {uploadName && <small style={{ color: '#667487' }}>ไฟล์: {uploadName}</small>}
                </div>
              )}

              <div style={{ border: '2px dashed #94a3b8', borderRadius: 10, background: '#fff', position: 'relative', maxWidth: CANVAS_W }}>
                <canvas
                  ref={canvasRef}
                  width={CANVAS_W}
                  height={CANVAS_H}
                  onPointerDown={mode === 'draw' ? startDraw : undefined}
                  onPointerMove={mode === 'draw' ? moveDraw : undefined}
                  onPointerUp={mode === 'draw' ? endDraw : undefined}
                  onPointerCancel={mode === 'draw' ? endDraw : undefined}
                  onPointerLeave={mode === 'draw' ? endDraw : undefined}
                  style={{
                    display: 'block',
                    width: '100%',
                    height: 'auto',
                    aspectRatio: `${CANVAS_W} / ${CANVAS_H}`,
                    touchAction: 'none',
                    cursor: mode === 'draw' ? 'crosshair' : 'default',
                  }}
                  aria-label="พื้นที่เซ็นลายเซ็น"
                />
                {!hasInk && (
                  <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#94a3b8', pointerEvents: 'none', fontSize: 14 }}>
                    {mode === 'draw' ? 'ใช้เมาส์ นิ้ว หรือปากกาเซ็นที่นี่' : 'เลือกไฟล์รูปลายเซ็น'}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-primary"
         type="button"
         onClick={save}
         disabled={saving || !hasInk} >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกลายเซ็น'}
                </button>
                <button type="button" className="refresh-button" onClick={clearCanvas} disabled={saving || !hasInk}>
                  ล้าง
                </button>
              </div>

              <p className="description" style={{ fontSize: 12, margin: 0 }}>
                {managed
                  ? 'ลายเซ็นจะถูกคัดลอกลงเอกสารตอนที่พนักงานลงนามจริง การเปลี่ยนลายเซ็นภายหลังจะไม่กระทบเอกสารที่ลงนามไปแล้ว'
                  : 'ลายเซ็นจะถูกคัดลอกลงเอกสารตอนที่คุณลงนามจริง การเปลี่ยนลายเซ็นภายหลังจะไม่กระทบเอกสารที่ลงนามไปแล้ว'}
              </p>
            </div>
          </div>
        )}
      </section>

      {showAdminOverview && (
        <section className="parts-panel" style={{ padding: 20 }}>
          <div className="parts-heading">
            <div>
              <h3>สถานะลายเซ็นของผู้ใช้ (ผู้ดูแลระบบ)</h3>
              <p className="description">
                รวมผู้ใช้ที่มีบัญชีและพนักงานในทะเบียนที่ยังไม่มีบัญชี ดูได้ว่าใครมีลายเซ็นแล้วพร้อมตัวอย่างลายเซ็น และลบลายเซ็นได้ (เช่น กรณีพนักงานลาออก) ส่วนการเพิ่มหรือเปลี่ยนลายเซ็นแทนผู้อื่นทำได้ที่หน้า ข้อมูลผู้ใช้งาน
              </p>
            </div>
            <button type="button" className="refresh-button" onClick={loadAdminRows} disabled={adminLoading}>
              {adminLoading ? 'กำลังโหลด...' : 'รีเฟรช'}
            </button>
          </div>
          <style>{`
            .sig-admin-filters {
              display: grid;
              grid-template-columns: minmax(140px, 220px) minmax(0, 1fr);
              align-items: center;
              gap: 12px 20px;
              max-width: 820px;
              margin-bottom: 12px;
            }
            .sig-admin-filters label { margin: 0; font-weight: 600; text-align: left; }
            .sig-admin-filters .search-input { margin: 0; }
            @media (max-width: 640px) {
              .sig-admin-filters { grid-template-columns: 1fr; }
            }
          `}</style>

          <div className="sig-admin-filters">
            <label htmlFor="sig-admin-search">ค้นหาผู้ใช้งาน</label>
            <input
              id="sig-admin-search"
              type="search"
              className="search-input"
              placeholder="ค้นหาชื่อ แผนก หรือบทบาท"
              value={adminSearch}
              onChange={(event) => setAdminSearch(event.target.value)}
            />

            <label htmlFor="sig-admin-department-filter">กรองตามแผนก</label>
            <select
              id="sig-admin-department-filter"
              className="search-input"
              value={adminDepartmentFilter}
              onChange={(event) => setAdminDepartmentFilter(event.target.value)}
            >
              <option value="all">ทุกแผนก ({adminRows.length} คน)</option>
              {adminDepartmentOptions.map((department) => (
                <option key={department.id} value={String(department.id)}>
                  {department.name} ({adminDepartmentCounts[String(department.id)] || 0} คน)
                  {department.is_active === false ? ' (ปิดใช้งาน)' : ''}
                </option>
              ))}
              <option value="none">ไม่ระบุแผนก ({adminNoDepartmentCount} คน)</option>
            </select>

            <label htmlFor="sig-admin-status-filter">กรองตามสถานะลายเซ็น</label>
            <select
              id="sig-admin-status-filter"
              className="search-input"
              value={adminStatusFilter}
              onChange={(event) => setAdminStatusFilter(event.target.value)}
            >
              <option value="all">ทั้งหมด ({adminRows.length} คน)</option>
              <option value="signed">มีลายเซ็นแล้ว ({adminSignedCount} คน)</option>
              <option value="unsigned">ยังไม่มีลายเซ็น ({adminUnsignedCount} คน)</option>
            </select>

            <label htmlFor="sig-admin-role-filter">กรองตามบทบาท</label>
            <select
              id="sig-admin-role-filter"
              className="search-input"
              value={adminRoleFilter}
              onChange={(event) => setAdminRoleFilter(event.target.value)}
            >
              <option value="all">ทุกบทบาท</option>
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} ({adminRoleCounts[option.value] || 0} คน)
                </option>
              ))}
              <option value="none">ยังไม่ได้กำหนดบทบาท ({adminNoRoleCount} คน)</option>
            </select>
          </div>

          <p className="description">
            พบผู้ใช้งาน {filteredAdminRows.length} รายการ (มีลายเซ็นแล้ว {adminSignedCount} จาก {adminRows.length} คน)
            {adminDepartmentFilter !== 'all' && (
              <>
                {' '}
                ในแผนก{' '}
                {adminDepartmentFilter === 'none'
                  ? 'ที่ไม่ระบุแผนก'
                  : adminDepartments.find((d) => String(d.id) === adminDepartmentFilter)?.name || '-'}
              </>
            )}
            {adminRoleFilter !== 'all' && (
              <>
                {' '}
                บทบาท{' '}
                {adminRoleFilter === 'none' ? 'ที่ยังไม่ได้กำหนด' : ROLE_LABELS[adminRoleFilter] || adminRoleFilter}
              </>
            )}
            {adminHasActiveFilter && (
              <>
                {' '}
                <button type="button" className="refresh-button" onClick={clearAdminFilters}>
                  ล้างตัวกรอง
                </button>
              </>
            )}
          </p>

          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>ชื่อ–นามสกุล</th>
                  <th>ตำแหน่ง</th>
                  <th>แผนก</th>
                  <th>บทบาท</th>
                  <th>บัญชีเข้าสู่ระบบ</th>
                  <th>ลายเซ็น</th>
                  <th>อัปเดตล่าสุด</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredAdminRows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      {row.full_name || '—'}
                      {!row.is_active && <small style={{ color: '#94a3b8' }}> (ปิดใช้งาน)</small>}
                    </td>
                    <td>{row.position || '—'}</td>
                    <td>{row.departmentName || '—'}</td>
                    <td>
                      {row.roles.length > 0
                        ? row.roles.map((role) => ROLE_LABELS[role] || role).join(', ')
                        : '—'}
                    </td>
                    <td style={{ color: row.hasAccount ? '#047857' : '#92400e' }}>
                      {row.hasAccount ? 'มีบัญชี' : 'ยังไม่มีบัญชี'}
                    </td>
                    <td>
                      {row.signedAt ? (
                        <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
                          <span style={{ color: '#047857', fontWeight: 600 }}>มีแล้ว</span>
                          {row.signatureData && (
                            <img
                              src={row.signatureData}
                              alt={`ลายเซ็นของ ${row.full_name || 'ผู้ใช้'}`}
                              style={{ maxWidth: 110, maxHeight: 44, border: '1px dashed #cbd5e1', borderRadius: 6, background: '#fff', padding: 2 }}
                            />
                          )}
                        </div>
                      ) : (
                        <span style={{ color: '#b91c1c', fontWeight: 600 }}>ยังไม่มี</span>
                      )}
                    </td>
                    <td>{row.signedAt ? formatDateTime(row.signedAt) : '—'}</td>
                    <td>
                      {row.signedAt && (
                        <button type="button" className="text-action" onClick={() => adminRemove(row)} disabled={adminBusyId === row.key}>
                          {adminBusyId === row.key ? 'กำลังลบ...' : 'ลบลายเซ็น'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredAdminRows.length === 0 && (
                  <tr>
                    <td colSpan="8" className="empty-state">{adminLoading ? 'กำลังโหลด...' : adminRows.length > 0 ? 'ไม่พบข้อมูลที่ตรงกับตัวกรอง' : 'ไม่พบข้อมูลผู้ใช้'}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
