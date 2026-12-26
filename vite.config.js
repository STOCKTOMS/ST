import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        // -v2: เปลี่ยนชื่อไฟล์ทั้งชุด ให้เครื่องที่เคยจำไฟล์ผิดไว้โหลดใหม่
        entryFileNames: 'assets/[name]-[hash]-v2.js',
        chunkFileNames: 'assets/[name]-[hash]-v2.js',
        assetFileNames: 'assets/[name]-[hash]-v2[extname]',
        // แยกไลบรารีที่ไม่ค่อยเปลี่ยนออกจากโค้ดแอป: deploy เวอร์ชันใหม่แล้วผู้ใช้โหลดซ้ำเฉพาะโค้ดแอป
        // (ไฟล์ vendor ชื่อ hash เดิม ยังอยู่ในแคชเบราว์เซอร์/service worker) — ยังโหลดพร้อมกันได้ ไม่เป็นทอด ๆ
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
  },
})
