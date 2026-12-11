import { createAppServer } from './app';

const PORT = Number(process.env.PORT) || 3001;

const server = createAppServer();

server.httpServer.listen(PORT, () => {
  console.log(`[server] Planning Poker running on http://localhost:${PORT}`);
  if (server.clientDistDir) {
    console.log(`[server] serving static client from ${server.clientDistDir}`);
  }
});

const shutdown = async () => {
  console.log('[server] shutting down...');
  await server.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
