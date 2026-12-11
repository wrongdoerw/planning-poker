import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Prevents Vite's built-in static middleware from crashing with
 * "URI malformed" on broken percent-encoded paths like /room/%E0%A4%A.
 */
function safeMalformedUriPlugin(): Plugin {
  return {
    name: 'safe-malformed-uri',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url) {
          try {
            decodeURI(req.url);
          } catch {
            res.statusCode = 302;
            res.setHeader('Location', '/');
            res.end();
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [safeMalformedUriPlugin(), react(), tailwindcss()],
  server: {
    port: 5173,
    fs: {
      allow: ['..'],
    },
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:3001',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
