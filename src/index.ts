import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { sequelize } from './models';
import { initSocket } from './realtime/socket';
import { startTableSessionAutoCloseJob } from './services/tableSessionAutoClose';

async function main(): Promise<void> {
  await sequelize.authenticate();
  // eslint-disable-next-line no-console
  console.log('Database connection established.');

  const app = createApp();
  const httpServer = http.createServer(app);
  initSocket(httpServer);
  startTableSessionAutoCloseJob();

  httpServer.listen(env.port, () => {
    // eslint-disable-next-line no-console
    console.log(`DineFlow API listening on http://localhost:${env.port} (env: ${env.nodeEnv})`);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start server:', err);
  process.exit(1);
});
