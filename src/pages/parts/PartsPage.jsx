import { useCallback, useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { PageHeading } from '../../components/common/PageHeading.jsx';
import PartSearchBox from '../../components/stock/PartSearchBox.jsx';
import { usePartStock } from '../../components/stock/PartStockInfo.jsx';
import { getCategoryCode, loadAllActiveParts } from '../../lib/stock/parts.js';
import {
  getPartSearchVersion,
  loadPartSearchAliases,
  matchesPart,
  subscribePartSearch,
} from '../../lib/stock/partSearch.js';

export const PARTS_PAGE_SIZE = 20;

/**
 * หน้า "รายการสินค้า" (แยกออกจาก App.jsx)
 * โหลดรายการสินค้าเอง (ใช้แคชร่วมของ loadAllActiveParts) ไม่ต้องรับ state จาก MainApp
 * ประเภทหลักและตัวเลือกสินค้าคำนวณจากรายการที่โหลดแล้วด้วย useMemo (ไม่ใช้ effect + state หลายตัวเหมือนเดิม)
 */
export default function PartsPage({ onNavigate }) {
  const [allParts, setAllParts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedPartId, setSelectedPartId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  // ชื่อพ้องโหลดแยกหลังเปิดแอป: พอโหลดเสร็จให้คำนวณผลค้นหาใหม่
  const aliasVersion = useSyncExternalStore(subscribePartSearch, getPartSearchVersion);
  useEffect(() => {
    loadPartSearchAliases();
  }, []);
  const deferredSearch = useDeferredValue(search);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loadAllActiveParts({ force: reloadKey > 0 })
      .then((data) => {
        if (active) setAllParts(data);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Load parts error:', err);
        setError(`โหลดรายการสินค้าไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const categories = useMemo(
    () =>
      [...new Set(allParts.map((part) => getCategoryCode(part)).filter((code) => code !== ''))].sort((a, b) =>
        a.localeCompare(b, 'th', { numeric: true })
      ),
    [allParts]
  );

  // ถ้าประเภทที่เลือกไม่มีในข้อมูลล่าสุด (เช่นหลังรีเฟรช) ให้ถือว่าไม่ได้เลือก ไม่แสดงข้อมูลเก่า
  const category = categories.includes(selectedCategory) ? selectedCategory : '';

  const productOptions = useMemo(
    () => (category ? allParts.filter((part) => getCategoryCode(part) === category) : []),
    [allParts, category]
  );
  const partId = productOptions.some((part) => part.id === selectedPartId) ? selectedPartId : '';

  const filteredParts = useMemo(() => {
    let filtered = allParts;
    if (category) filtered = productOptions;
    if (partId) filtered = filtered.filter((part) => part.id === partId);
    // ค้นหาแบบเดียวกับเมนูสร้างใบเบิก: พิมพ์หลายคำได้ ค้นได้ทั้งรหัส/ชื่อ/ชื่อไทย/ประเภทหลัก
    if (deferredSearch.trim()) filtered = filtered.filter((part) => matchesPart(part, deferredSearch));
    return filtered;
    // aliasVersion: ผลค้นหาต้องคำนวณใหม่เมื่อชื่อพ้องโหลดเสร็จ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allParts, productOptions, category, partId, deferredSearch, aliasVersion]);

  const totalCount = filteredParts.length;
  const totalPages = Math.ceil(totalCount / PARTS_PAGE_SIZE);
  const safePage = Math.min(page, Math.max(0, totalPages - 1));
  const parts = useMemo(
    () => filteredParts.slice(safePage * PARTS_PAGE_SIZE, (safePage + 1) * PARTS_PAGE_SIZE),
    [filteredParts, safePage]
  );
  const firstRecord = totalCount === 0 ? 0 : safePage * PARTS_PAGE_SIZE + 1;
  const lastRecord = Math.min((safePage + 1) * PARTS_PAGE_SIZE, totalCount);

  // ยอดคงเหลือของสินค้าที่แสดงในหน้านี้
  const { stockMap, stockError } = usePartStock(parts);

  const handleRefresh = useCallback(() => setReloadKey((current) => current + 1), []);

  function handleCategoryChange(event) {
    setSelectedCategory(event.target.value);
    setSelectedPartId('');
    setSearch('');
    setPage(0);
  }

  function handleProductChange(event) {
    setSelectedPartId(event.target.value);
    setPage(0);
  }

  // เลือกสินค้าจากช่องค้นหา → ตั้งประเภทหลักและรายการสินค้าให้อัตโนมัติ เหมือนเมนูสร้างใบเบิก
  function handlePartPick(part) {
    setSelectedCategory(getCategoryCode(part));
    setSelectedPartId(part.id);
    setSearch('');
    setPage(0);
  }

  return (
    <>
      <PageHeading page="parts" title="รายการสินค้า" onNavigate={onNavigate} />

      <section className="parts-panel">
        <div className="parts-heading">
          <div>
            <h3>รายการสินค้า</h3>
            <p>เลือกประเภทหลัก แล้วเลือกรายการสินค้าที่ต้องการ</p>
          </div>

          <button type="button" className="refresh-button" onClick={handleRefresh} disabled={loading}>
            {loading ? 'กำลังโหลด...' : 'รีเฟรช'}
          </button>
        </div>

        <div className="parts-filters">
          <label htmlFor="part-category-select">1. เลือกประเภทหลัก</label>

          <select
            id="part-category-select"
            className="search-input"
            value={category}
            disabled={loading && categories.length === 0}
            onChange={handleCategoryChange}
          >
            <option value="">
              {loading && categories.length === 0 ? 'กำลังโหลดประเภทหลัก...' : '-- แสดงสินค้าทุกประเภท --'}
            </option>
            {categories.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>

          <label htmlFor="part-product-select">2. เลือกรายการสินค้า</label>

          <select
            id="part-product-select"
            className="search-input"
            value={partId}
            disabled={!category}
            onChange={handleProductChange}
          >
            <option value="">
              {!category ? 'กรุณาเลือกประเภทหลักก่อน' : '-- แสดงสินค้าทั้งหมดในประเภทนี้ --'}
            </option>
            {productOptions.map((part) => (
              <option key={part.id} value={part.id}>
                {part.part_code} - {part.part_name}
              </option>
            ))}
          </select>

          <label htmlFor="part-search">3. ค้นหารหัสหรือชื่อสินค้า</label>

          <PartSearchBox
            id="part-search"
            parts={allParts}
            value={search}
            onChange={(text) => {
              setSearch(text);
              setPage(0);
            }}
            onPick={handlePartPick}
          />

          {category && (
            <p className="description">
              ประเภทหลัก: <strong>{category}</strong>
              {' · '}พบสินค้า {productOptions.length.toLocaleString('th-TH')} รายการ
            </p>
          )}
        </div>

        {error && <p className="error-message">{error}</p>}
        {stockError && <p className="error-message">{stockError}</p>}

        {loading && allParts.length === 0 ? (
          <p className="empty-state">กำลังโหลดรายการสินค้า...</p>
        ) : (
          <>
            <div className="table-wrap table-wrap-sticky">
              <table className="parts-table stack-table parts-list">
                <thead>
                  <tr>
                    <th>ลำดับ</th>
                    <th>รหัสสินค้า</th>
                    <th>รายละเอียดวัสดุ</th>
                    <th>หน่วยนับ</th>
                    <th>คงเหลือ</th>
                  </tr>
                </thead>

                <tbody>
                  {parts.map((part, index) => (
                    <tr key={part.id}>
                      <td data-label="ลำดับ">{safePage * PARTS_PAGE_SIZE + index + 1}</td>
                      <td data-label="รหัสสินค้า">{part.part_code}</td>
                      <td data-label="รายละเอียดวัสดุ">{part.part_name}</td>
                      <td data-label="หน่วยนับ">{part.unit || '-'}</td>
                      <td
                        data-label="คงเหลือ"
                        style={{
                          fontWeight: 700,
                          color: (stockMap[part.id]?.onHand ?? 0) <= 0 ? '#b91c1c' : undefined,
                        }}
                      >
                        {(stockMap[part.id]?.onHand ?? 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}

                  {!error && parts.length === 0 && (
                    <tr>
                      <td colSpan="5" className="empty-state">
                        ไม่พบรายการสินค้า
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <p className="table-footer">
                แสดง {firstRecord}-{lastRecord} จาก {totalCount} รายการ
              </p>

              <div className="pagination-buttons">
                <button
                  type="button"
                  className="refresh-button"
                  onClick={() => setPage(Math.max(0, safePage - 1))}
                  disabled={safePage === 0 || loading}
                >
                  ก่อนหน้า
                </button>

                <span>
                  หน้า {totalPages === 0 ? 0 : safePage + 1} / {totalPages}
                </span>

                <button
                  type="button"
                  className="refresh-button"
                  onClick={() => setPage(Math.min(Math.max(0, totalPages - 1), safePage + 1))}
                  disabled={safePage + 1 >= totalPages || loading}
                >
                  ถัดไป
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
