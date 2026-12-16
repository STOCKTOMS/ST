import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';
import { setActivityListener } from '../lib/core/activityLog.js';

// การแจ้งเตือน (ปุ่มกระดิ่งมุมขวาบน) — ย้ายมาจาก App.jsx ไม่เปลี่ยนตรรกะ
// - ทุกการกระทำที่สำเร็จจะถูกบันทึกลงตาราง user_notifications (เก็บเป็นประวัติถาวร)
// - ตัวเลขบนกระดิ่ง = จำนวนที่ยังไม่ได้อ่าน (is_read = false)
// - เปิดเมนูแจ้งเตือน = อ่านแล้ว ตัวเลขหาย แต่รายการและประวัติยังอยู่
// แต่ละรายการ: { id, text, category, time, read, targetPage, refId }
export const NOTIF_PANEL_LIMIT = 20;

/**
 * @param {{ userId: string|null|undefined, onLiveRefresh?: () => void }} options
 *   onLiveRefresh: เรียกเมื่อมีแจ้งเตือนใหม่จากฐานข้อมูล (trigger) ให้หน้าที่เปิดอยู่โหลดรายการใหม่
 */
export default function useNotifications({ userId, onLiveRefresh }) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [newNotifIds, setNewNotifIds] = useState(() => new Set());
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef(null);
  const notifOpenRef = useRef(false);
  const userIdRef = useRef(null);
  const pushRef = useRef(null);
  const liveRefreshRef = useRef(onLiveRefresh);

  async function pushNotification(text, category = 'info') {
    const currentUserId = userIdRef.current;
    if (!currentUserId || !text) return;

    // ถ้าเมนูเปิดอยู่ ถือว่าผู้ใช้เห็นแล้ว
    const readNow = notifOpenRef.current;
    const tempId = `tmp-${Date.now()}-${Math.random()}`;

    setNotifications((current) =>
      [{ id: tempId, text, category, time: new Date(), read: readNow }, ...current].slice(
        0,
        NOTIF_PANEL_LIMIT
      )
    );
    if (!readNow) setUnreadCount((count) => count + 1);

    try {
      const { data, error } = await supabase
        .from('user_notifications')
        .insert({ user_id: currentUserId, message: text, category, is_read: readNow })
        .select('id')
        .single();

      if (error) throw error;

      if (data?.id) {
        setNotifications((current) =>
          current.map((item) => (item.id === tempId ? { ...item, id: data.id } : item))
        );
      }
    } catch (err) {
      console.warn('Save notification failed:', err);
    }
  }

  // เก็บค่าล่าสุดไว้ใน ref (อัปเดตหลังเรนเดอร์ ไม่ใช่ระหว่างเรนเดอร์) ให้ callback/ตัวดักจับ activityLog อ่านได้
  useEffect(() => {
    notifOpenRef.current = notifOpen;
    userIdRef.current = userId ?? null;
    pushRef.current = pushNotification;
    liveRefreshRef.current = onLiveRefresh;
  });

  // โหลดการแจ้งเตือนล่าสุด + จำนวนที่ยังไม่ได้อ่านจากฐานข้อมูล แล้วแจ้ง "เข้าสู่ระบบสำเร็จ" หนึ่งครั้งต่อการเข้าสู่ระบบ
  useEffect(() => {
    if (!userId) return undefined;

    let active = true;

    async function initNotifications() {
      try {
        const [listResult, countResult] = await Promise.all([
          supabase
            .from('user_notifications')
            .select('id, message, category, created_at, is_read, target_page, ref_id')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(NOTIF_PANEL_LIMIT),
          supabase
            .from('user_notifications')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId)
            .eq('is_read', false),
        ]);

        if (!active) return;

        if (!listResult.error) {
          setNotifications(
            (listResult.data ?? []).map((row) => ({
              id: row.id,
              text: row.message,
              category: row.category,
              time: new Date(row.created_at),
              read: row.is_read !== false,
              targetPage: row.target_page || null,
              refId: row.ref_id || null,
            }))
          );
        }

        if (!countResult.error) setUnreadCount(countResult.count ?? 0);
      } catch (err) {
        console.error('Load notifications error:', err);
      }

      if (!active) return;

      try {
        if (sessionStorage.getItem('toms_login_notified') === userId) return;
        sessionStorage.setItem('toms_login_notified', userId);
      } catch {
        // ใช้งาน sessionStorage ไม่ได้ ให้แจ้งเตือนตามปกติ
      }

      pushRef.current?.('เข้าสู่ระบบสำเร็จ', 'login');
    }

    initNotifications();

    // รับเหตุการณ์เพิ่ม/แก้ไข/ลบทั้งหมดจาก activityLog.js
    setActivityListener(({ message, category }) => {
      pushRef.current?.(message, category);
    });

    return () => {
      active = false;
      setActivityListener(null);
    };
  }, [userId]);

  // รับแจ้งเตือนที่ฐานข้อมูลสร้างให้ผู้ใช้นี้ (trigger) แบบเรียลไทม์ ไม่ต้องรีเฟรชหน้า
  // แถวที่ฝั่งเว็บสร้างเองไม่มี target_page จึงถูกข้าม (กันแจ้งซ้ำ)
  useEffect(() => {
    if (!userId) return undefined;

    const channel = supabase
      .channel(`user-notifications-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new;
          if (!row?.target_page) return;

          const openNow = notifOpenRef.current;
          // ให้หน้าอนุมัติ/จ่าย/รับคืนที่เปิดอยู่โหลดรายการใหม่
          liveRefreshRef.current?.();
          setNotifications((current) => {
            if (current.some((item) => item.id === row.id)) return current;
            return [
              {
                id: row.id,
                text: row.message,
                category: row.category,
                time: new Date(row.created_at),
                read: openNow,
                targetPage: row.target_page,
                refId: row.ref_id || null,
              },
              ...current,
            ].slice(0, NOTIF_PANEL_LIMIT);
          });

          if (openNow) {
            // เมนูเปิดอยู่ = ผู้ใช้เห็นแล้ว
            supabase
              .from('user_notifications')
              .update({ is_read: true })
              .eq('id', row.id)
              .then(({ error }) => {
                if (error) console.warn('Mark notification read failed:', error);
              });
          } else {
            setUnreadCount((count) => count + 1);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  function openNotifications() {
    const unreadIds = notifications.filter((item) => !item.read).map((item) => item.id);
    setNewNotifIds(new Set(unreadIds));
    setNotifOpen(true);
    setNotifications((current) => current.map((item) => ({ ...item, read: true })));
    setUnreadCount(0);

    if (userId) {
      supabase
        .from('user_notifications')
        .update({ is_read: true })
        .eq('user_id', userId)
        .eq('is_read', false)
        .then(({ error }) => {
          if (error) console.warn('Mark notifications read failed:', error);
        });
    }
  }

  // เปิดเมนู = อ่านแล้ว (ตัวเลขหาย) / ปิดเมนู = รายการยังอยู่เหมือนเดิม
  function toggleNotifications() {
    if (notifOpen) {
      setNotifOpen(false);
    } else {
      openNotifications();
    }
  }

  function closeNotifications() {
    setNotifOpen(false);
  }

  // ล้างทั้งหมดตอนออกจากระบบ
  function resetNotifications() {
    setNotifications([]);
    setUnreadCount(0);
    setNotifOpen(false);
  }

  // ปิดเมนูแจ้งเตือนเมื่อคลิกข้างนอกหรือกด Esc
  useEffect(() => {
    if (!notifOpen) return undefined;

    function closePanel() {
      setNotifOpen(false);
    }

    function handlePointerDown(event) {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        closePanel();
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') closePanel();
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen]);

  return {
    notifications,
    unreadCount,
    newNotifIds,
    notifOpen,
    notifRef,
    pushNotification,
    toggleNotifications,
    closeNotifications,
    resetNotifications,
  };
}
