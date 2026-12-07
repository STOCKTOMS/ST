import { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles/index.css';
import ToastHost from './components/common/ToastHost.jsx';

const boxStyle = {
  maxWidth: 820,
  margin: '40px auto',
  padding: 20,
  border: '1px solid #fecaca',
  background: '#fef2f2',
  color: '#7f1d1d',
  borderRadius: 10,
  textAlign: 'left',
  fontFamily: 'inherit',
};

function ErrorView({ title, error }) {
  const message = import.meta.env.PROD
    ? 'เกิดข้อผิดพลาดที่ไม่คาดคิด'
    : error?.message || String(error);
  const stack = import.meta.env.PROD ? '' : error?.stack || '';
  return (
    <div style={boxStyle} role="alert">
      <h2 style={{ marginTop: 0, color: '#991b1b' }}>{title}</h2>
      <p style={{ whiteSpace: 'pre-wrap', fontWeight: 600 }}>{message}</p>
      {stack && (
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: 280, overflow: 'auto' }}>
          {stack}
        </pre>
      )}
      <p style={{ fontSize: 13 }}>
        {import.meta.env.PROD
          ? 'กรุณารีเฟรชหน้าเว็บ หากยังพบปัญหาให้แจ้งผู้ดูแลระบบ'
          : 'ส่งข้อความด้านบนนี้ให้ผู้พัฒนาเพื่อแก้ไข หรือกด F12 เพื่อดู Console'}
      </p>
    </div>
  );
}

// จับ error ระหว่างเรนเดอร์ แทนที่จะปล่อยให้หน้าขาว
class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('App render error:', error, info?.componentStack);
  }

  render() {
    if (this.state.error) {
      return <ErrorView title="เกิดข้อผิดพลาดระหว่างแสดงหน้าเว็บ" error={this.state.error} />;
    }
    return this.props.children;
  }
}

const root = createRoot(document.getElementById('root'));
// โหลด App แบบ dynamic เพื่อให้เห็นข้อความ error กรณีไฟล์หาย/ชื่อ import ไม่ตรง
import('./App.jsx')
  .then(({ default: App }) => {
    // โหลด push.js (ซึ่งพึ่ง supabase) หลัง App เพื่อไม่ให้ error ตอนโหลดทำให้หน้าขาว
    import('./lib/notify/push.js').then((m) => m.registerServiceWorker()).catch(() => {});
    root.render(
      <StrictMode>
        <ErrorBoundary>
          <BrowserRouter>
            <App />
          </BrowserRouter>
          <ToastHost />
        </ErrorBoundary>
      </StrictMode>
    );
  })
  .catch((error) => {
    console.error('Failed to load App:', error);
    root.render(<ErrorView title="โหลดแอปไม่สำเร็จ (ไฟล์ขาดหายหรือ import ไม่ถูกต้อง)" error={error} />);
  });
