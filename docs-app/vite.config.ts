import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const api = 'http://127.0.0.1:' + (process.env.API_PORT || 4100)
export default defineConfig({
  root: 'client',
  publicDir: 'public',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { port: 4173, proxy: { '/api': api, '/f/': api, '/v1': api, '/live': { target: api.replace('http', 'ws'), ws: true } } },
})
