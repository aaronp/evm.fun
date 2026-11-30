import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  base: './',
  publicDir: '../web/public', // soljson + OpenZeppelin sources, built by packages/web/build.ts
  plugins: [react()],
  // the @mychain packages' exports give dist to anything but bun: build them from source, as the tests run them
  resolve: { alias: [{ find: /^@mychain\/(signer|wallet-local|wallet-window)$/, replacement: fileURLToPath(new URL('../$1/src/index.ts', import.meta.url)) }] },
  // As packages/web: pre-bundling breaks revm-wasm's new URL('../wasm/revm.wasm', import.meta.url).
  optimizeDeps: { exclude: ['revm-wasm'] },
  worker: { format: 'es' },
  build: { outDir: 'dist', target: 'es2022' },
})
