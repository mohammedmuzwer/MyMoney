import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Practice server only (`npm run dev:emulator`): when the app is opened from a
// phone on the Wi-Fi, it reaches the local Firebase emulators through this dev
// server, so the emulators themselves stay on this computer only.
const AUTH_EMULATOR = 'http://127.0.0.1:9099'
const FIRESTORE_EMULATOR = 'http://127.0.0.1:8080'
const emulatorProxy = {
  '/identitytoolkit.googleapis.com': AUTH_EMULATOR,
  '/securetoken.googleapis.com': AUTH_EMULATOR,
  '/emulator': AUTH_EMULATOR,
  '/google.firestore.v1.Firestore': FIRESTORE_EMULATOR,
  '/v1/projects': FIRESTORE_EMULATOR,
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: '/wealthos/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
  },
  server: mode === 'emulator' ? { proxy: emulatorProxy } : {},
}))
