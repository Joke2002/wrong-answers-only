import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = 'http://localhost:3000';
export default defineConfig({
  plugins: [react(), tailwind()],
  server: { port: 5173, fs: { allow: ['..'] }, proxy: { '/api': server, '/socket.io': { target: server, ws: true } } },
});
