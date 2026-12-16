import { describe, expect, it } from 'vitest';
import { findStalledRequests, formatWait, topRequesters } from './reportStats.js';

const req = (id, name) => ({ requester_id: id, requester: name ? { full_name: name } : null });

describe('topRequesters', () => {
  it('นับใบเบิกต่อคน เรียงมากไปน้อย', () => {
    const rows = [req('a', 'สมชาย'), req('b', 'สมหญิง'), req('a', 'สมชาย'), req('c', 'วิชัย'), req('a', 'สมชาย'), req('b', 'สมหญิง')];
    expect(topRequesters(rows).map((r) => [r.name, r.count])).toEqual([['สมชาย', 3], ['สมหญิง', 2], ['วิชัย', 1]]);
  });

  it('จำนวนเท่ากันเรียงตามชื่อ', () => {
    const rows = [req('b', 'ขวัญ'), req('a', 'กมล')];
    expect(topRequesters(rows).map((r) => r.name)).toEqual(['กมล', 'ขวัญ']);
  });

  it('ตัดตาม limit และ limit ติดลบได้ผลว่าง', () => {
    const rows = [req('a', 'A'), req('b', 'B'), req('c', 'C')];
    expect(topRequesters(rows, 2)).toHaveLength(2);
    expect(topRequesters(rows, -1)).toEqual([]);
  });

  it('ข้ามใบที่ไม่มีผู้เบิก และรับค่า null/undefined', () => {
    expect(topRequesters([{ requester_id: null }, {}, null])).toEqual([]);
    expect(topRequesters(undefined)).toEqual([]);
  });

  it('มี id แต่ไม่มีชื่อ ใช้ "ไม่ทราบชื่อ" และเติมชื่อเมื่อพบภายหลัง', () => {
    expect(topRequesters([req('a', null)])[0].name).toBe('ไม่ทราบชื่อ');
    expect(topRequesters([req('a', null), req('a', 'สมชาย')])[0]).toMatchObject({ name: 'สมชาย', count: 2 });
  });
});


const NOW = new Date('2026-12-16T12:00:00Z').getTime();
const hoursAgo = (h) => new Date(NOW - h * 36e5).toISOString();

describe('findStalledRequests', () => {
  it('รออนุมัติเกิน 48 ชม. นับจากวันที่ส่งอนุมัติ', () => {
    const rows = [
      { id: 1, status: 'pending_approval', submitted_at: hoursAgo(50) },
      { id: 2, status: 'pending_approval', submitted_at: hoursAgo(47) },
    ];
    expect(findStalledRequests(rows, { now: NOW }).map((r) => r.id)).toEqual([1]);
  });

  it('รอจ่ายของเกิน 72 ชม. นับจากวันที่อนุมัติ ไม่ใช่วันที่สร้าง', () => {
    const rows = [
      { id: 1, status: 'pending_issue', created_at: hoursAgo(500), approved_at: hoursAgo(10) },
      { id: 2, status: 'waiting_stock', created_at: hoursAgo(500), approved_at: hoursAgo(100) },
    ];
    const res = findStalledRequests(rows, { now: NOW });
    expect(res.map((r) => r.id)).toEqual([2]);
    expect(res[0].stage).toBe('issue');
  });

  it('เรียงค้างนานสุดก่อน และตัดตาม limit', () => {
    const rows = [
      { id: 'a', status: 'pending_final', submitted_at: hoursAgo(60) },
      { id: 'b', status: 'pending_department', submitted_at: hoursAgo(200) },
      { id: 'c', status: 'pending_approval', submitted_at: hoursAgo(100) },
    ];
    expect(findStalledRequests(rows, { now: NOW }).map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(findStalledRequests(rows, { now: NOW, limit: 1 }).map((r) => r.id)).toEqual(['b']);
  });

  it('ข้ามฉบับร่าง/ปิดแล้ว/จ่ายแล้ว วันที่เสีย และวันที่ในอนาคต', () => {
    const rows = [
      { id: 1, status: 'draft', created_at: hoursAgo(999) },
      { id: 2, status: 'rejected', submitted_at: hoursAgo(999) },
      { id: 3, status: 'issued', approved_at: hoursAgo(999) },
      { id: 4, status: 'pending_approval', submitted_at: 'ไม่ใช่วันที่' },
      { id: 5, status: 'pending_approval', submitted_at: hoursAgo(-5) },
      null,
    ];
    expect(findStalledRequests(rows, { now: NOW })).toEqual([]);
    expect(findStalledRequests(undefined, { now: NOW })).toEqual([]);
  });

  it('ปรับเกณฑ์เองได้ และใช้ created_at เมื่อไม่มี submitted_at', () => {
    const rows = [{ id: 1, status: 'pending_approval', created_at: hoursAgo(10) }];
    expect(findStalledRequests(rows, { now: NOW })).toEqual([]);
    expect(findStalledRequests(rows, { now: NOW, approvalHours: 8 })).toHaveLength(1);
  });
});

describe('formatWait', () => {
  it('แปลงชั่วโมงเป็นวัน/ชั่วโมง', () => {
    expect(formatWait(5.9)).toBe('5 ชม.');
    expect(formatWait(48)).toBe('2 วัน');
    expect(formatWait(50)).toBe('2 วัน 2 ชม.');
    expect(formatWait(-3)).toBe('0 ชม.');
    expect(formatWait(undefined)).toBe('0 ชม.');
  });
});
