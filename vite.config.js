import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/algainp-microled-s1/',  // ← Matches your GitHub repo name
})
