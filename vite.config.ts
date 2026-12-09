import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 純前端：照片只存在使用者瀏覽器（IndexedDB），不呼叫任何 AI 或外部 API。
export default defineConfig({
  plugins: [react()],
});
