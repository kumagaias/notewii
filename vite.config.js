import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.NOTEWII_API_TARGET ?? 'http://127.0.0.1:4174';
const appPort = Number(process.env.NOTEWII_APP_PORT ?? 5173);
if (!Number.isInteger(appPort) || appPort < 1 || appPort > 65535) {
  throw new Error('NOTEWII_APP_PORT must be a port from 1 to 65535.');
}

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: appPort,
    strictPort: true,
    proxy: {
      '/api': apiTarget,
    },
  },
  preview: {
    host: '127.0.0.1',
    port: appPort,
    strictPort: true,
    proxy: {
      '/api': apiTarget,
    },
  },
});
