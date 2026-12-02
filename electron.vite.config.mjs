import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import glsl from 'vite-plugin-glsl'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        // The MCP server ships beside the app and shares the same service code.
        input: { index: resolve('src/main/index.js'), mcp: resolve('src/mcp/server.js') }
      }
    }
  },
  preload: {},
  renderer: {
    plugins: [react(), glsl()],
    define: { PROCESS_ENV: JSON.stringify({ WORKERS_CI_COMMIT_SHA: 'iv-studio', WORKERS_CI_BRANCH: 'local' }) },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          'mesh2motion/index': resolve('src/renderer/mesh2motion/index.html'),
          'mesh2motion/create': resolve('src/renderer/mesh2motion/create.html'),
          'mesh2motion/retarget/index': resolve('src/renderer/mesh2motion/retarget/index.html'),
          'mesh2motion/composer/index': resolve('src/renderer/mesh2motion/composer/index.html')
        }
      }
    }
  }
})
