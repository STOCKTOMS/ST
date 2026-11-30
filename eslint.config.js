import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'docs']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      // โค้ดนี้โหลดข้อมูลจาก Supabase ด้วยการเรียก loader (async) ใน useEffect แล้ว setState หลังได้ผล
      // ซึ่งเป็นรูปแบบปกติ กฎนี้ของ react-hooks v7 จับเกินจริง จึงปิดไว้
      'react-hooks/set-state-in-effect': 'off',
      // เป็นกฎเรื่อง Fast Refresh ตอนพัฒนาเท่านั้น (ไม่กระทบ production)
      'react-refresh/only-export-components': 'off',
    },
  },
])
