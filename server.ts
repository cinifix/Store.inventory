import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { requireAuth, type AuthenticatedRequest } from './server/auth';
import {
  purgeExpiredActivityLogs,
  purgeExpiredArchives,
  registerSseClient,
} from './server/db';
import { adminRouter } from './server/routes/adminRoutes';
import { authRouter } from './server/routes/authRoutes';
import { dashboardRouter } from './server/routes/dashboardRoutes';
import { financeRouter } from './server/routes/financeRoutes';
import { productsRouter } from './server/routes/productsRoutes';

async function startServer() {
  const purgeExpiredLogs = () => {
    try {
      const deletedCount = purgeExpiredActivityLogs();
      if (deletedCount > 0) {
        console.info(`Activity log retention removed ${deletedCount} event(s) older than 15 days.`);
      }
    } catch (error) {
      console.error('Activity log retention cleanup failed:', error);
    }
  };

  // Purge on startup and check daily, so entries older than 15 days are removed
  // even if the server was offline when they passed the retention limit.
  purgeExpiredLogs();
  const activityLogRetentionTimer = setInterval(purgeExpiredLogs, 24 * 60 * 60 * 1000);
  activityLogRetentionTimer.unref();

  const purgeExpiredArchiveRecords = () => {
    try {
      const deletedCount = purgeExpiredArchives();
      if (deletedCount > 0) {
        console.info(`Archive retention permanently removed ${deletedCount} record(s) past two months.`);
      }
    } catch (error) {
      console.error('Archive retention cleanup failed:', error);
    }
  };

  // Archive snapshots and their source records expire after two calendar months.
  purgeExpiredArchiveRecords();
  const archiveRetentionTimer = setInterval(
    purgeExpiredArchiveRecords,
    24 * 60 * 60 * 1000
  );
  archiveRetentionTimer.unref();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // API routes
  app.use('/api/auth', authRouter);
  app.use('/api/products', productsRouter);
  app.use('/api/finance', financeRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api', adminRouter);

  // Real-time Server-Sent Events stream for live multi-user sync
  app.get('/api/events', requireAuth, (req: AuthenticatedRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = crypto.randomUUID();
    const user = req.user!;

    const send = (event: string, payload: unknown) => {
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    send('connected', { ts: Date.now() });

    const unregister = registerSseClient({
      id: clientId,
      userId: user.id,
      role: user.role,
      send,
    });

    const heartbeat = setInterval(() => {
      res.write(`: keepalive\n\n`);
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unregister();
    });
  });

  // Keep unknown API paths from falling through to the SPA HTML response.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log('Atelier Stock & Ledger server is ready:');
    console.log(`  Local:   http://localhost:${port}`);

    const networkAddresses = Object.values(os.networkInterfaces())
      .flatMap((interfaces) => interfaces ?? [])
      .filter((info) => info.family === 'IPv4' && !info.internal)
      .map((info) => info.address);

    if (networkAddresses.length === 0) {
      console.log('  Network: no external IPv4 address found');
      return;
    }

    networkAddresses.forEach((address) => {
      console.log(`  Network: http://${address}:${port}`);
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
