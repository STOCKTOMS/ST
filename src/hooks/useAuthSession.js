import { useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';

// สถานะการเข้าสู่ระบบ: โหลดเซสชันตอนเปิดแอป และติดตามการเปลี่ยนแปลง (ล็อกอิน/ออก/ต่ออายุ token)
// ย้ายมาจาก MainApp ใน App.jsx โดยไม่เปลี่ยนตรรกะ
//   user    = ผู้ใช้ปัจจุบัน (null = ยังไม่ล็อกอิน)
//   loading = true ระหว่างตรวจเซสชันครั้งแรก
//   error   = ข้อความแสดงบนหน้า Login เมื่อตรวจเซสชันไม่สำเร็จ
export default function useAuthSession() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (!active) return;

        if (sessionError) {
          setError('ตรวจสอบสถานะเข้าสู่ระบบไม่สำเร็จ');
        } else {
          setUser(data.session?.user ?? null);
        }
      } catch (err) {
        console.error('Load session error:', err);
        if (active) setError('เชื่อมต่อ Supabase ไม่สำเร็จ');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setUser(session?.user ?? null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return { user, loading, error, clearError: () => setError('') };
}
