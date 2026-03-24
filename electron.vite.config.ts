import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'electron/main.ts') }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'electron/preload.ts') },
        output: { format: 'cjs', entryFileNames: '[name].js' }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: {
      // Split vendor chunks so each page only loads what it needs
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') },
        output: {
          manualChunks: {
            // Heavy UI library into its own chunk
            'framer':    ['framer-motion'],
            // Lucide icons into its own chunk
            'icons':     ['lucide-react'],
            // React core
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          }
        }
      },
      // Reduce chunk size warnings threshold
      chunkSizeWarningLimit: 800,
      // Minify with esbuild (default, fast) — explicit for clarity
      minify: 'esbuild',
      // Source maps off in production build (saves ~30% build time)
      sourcemap: false,
    },
    plugins: [react()],
    // Optimise deps pre-bundling — include heavy transitive deps
    optimizeDeps: {
      include: ['framer-motion', 'lucide-react', 'react-router-dom'],
    }
  }
})
