import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { requireAuth, type AuthenticatedRequest } from './server/auth';
import { registerSseClient } from './server/db';
import { adminRouter } from './server/routes/adminRoutes';
import { authRouter } from './server/routes/authRoutes';
import { dashboardRouter } from './server/routes/dashboardRoutes';
import { financeRouter } from './server/routes/financeRoutes';
import { productsRouter } from './server/routes/productsRoutes';

async function startServer() {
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
    console.log(`Atelier Stock & Ledger server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
