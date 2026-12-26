import { Component } from 'react';

/**
 * กันหน้าเดียวพังแล้วลากทั้งแอปไปด้วย: ถ้าหน้าที่เปิดอยู่ error ตอนแสดงผล จะเห็นข้อความแจ้งในพื้นที่เนื้อหา
 * เมนูข้าง/แถบบนยังใช้ได้ กด "ลองใหม่" หรือเปลี่ยนไปหน้าอื่น (resetKey เปลี่ยน) แล้วระบบกลับมาแสดงตามปกติ
 */
export default class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  // เปลี่ยนหน้า (resetKey ใหม่) → ล้าง error เดิม
  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey };
    return null;
  }

  componentDidCatch(error, info) {
    console.error('Page render error:', error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const detail = import.meta.env.PROD ? '' : error?.message || String(error);
    return (
      <section className="parts-panel" role="alert">
        <h3>หน้านี้แสดงผลไม่สำเร็จ</h3>
        <p>
          เกิดข้อผิดพลาดที่ไม่คาดคิดในหน้านี้ หน้าอื่นยังใช้งานได้ตามปกติ
          กด "ลองใหม่" หรือเลือกเมนูอื่น หากยังพบปัญหาให้แจ้งผู้ดูแลระบบ
        </p>
        {detail && <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{detail}</pre>}
        <button type="button" className="refresh-button" onClick={() => {
          // โหลดไฟล์ของหน้าไม่สำเร็จ (มักเกิดหลังอัปเดตเว็บ) ต้องโหลดเว็บใหม่จึงหาย
          if (/dynamically imported module|module script/i.test(error?.message)) window.location.reload();
          else this.setState({ error: null });
        }}>
          ลองใหม่
        </button>
      </section>
    );
  }
}
