import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  PORT,
  directusUrl,
  directusAdminToken,
  updateProjectSettingsData,
} from './config.ts';
import { directusFetch, probeDirectusConnection, isDirectusCircuitOpen } from './directus/client.ts';
import {
  ensureDirectusTenants,
  ensureDirectusPersonnel,
  syncAllCustomersFollowupFromReports,
  syncDirectusTenantSettings,
  repairMismatchedCustomerTenants,
  syncDirectusTenantMemberships,
  syncDirectusSubscriptionPlans,
  syncDirectusDiscountCodes,
} from './directus/sync.ts';
import { rateLimiter } from './middlewares/rateLimit.middleware.ts';
import { checkInactivePersonnel } from './middlewares/auth.middleware.ts';
import { subscriptionGuard } from './middlewares/subscriptionGuard.middleware.ts';

import authRoutes from './routes/auth.routes.ts';
import personnelRoutes from './routes/personnel.routes.ts';
import customerRoutes from './routes/customers.routes.ts';
import reportRoutes from './routes/reports.routes.ts';
import coldLeadRoutes from './routes/coldLeads.routes.ts';
import leaveRequestRoutes from './routes/leaveRequests.routes.ts';
import advanceRequestRoutes from './routes/advanceRequests.routes.ts';
import tenantRoutes from './routes/tenants.routes.ts';
import adminReportRoutes, { startAdminReportAutoSubmitScheduler } from './routes/adminReports.routes.ts';
import analyticsRoutes from './routes/analytics.routes.ts';
import contactRoutes from './routes/contacts.routes.ts';
import systemRoutes from './routes/system.routes.ts';
import payrollRoutes from './routes/payroll.routes.ts';
import payrollAdjustmentsRoutes from './routes/payrollAdjustments.routes.ts';
import searchRoutes from './routes/search.routes.ts';
import billingRoutes from './routes/billing.routes.ts';
import businessTypesRoutes from './routes/businessTypes.routes.ts';
import presenceRoutes from './routes/presence.routes.ts';
import performanceMigrationRoutes from './routes/performanceMigration.routes.ts';
import crmMigrationRoutes from './routes/crmMigration.routes.ts';
import consultationRoutes from './routes/consultation.routes.ts';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();

// 1. Direct unmetered healthcheck endpoints for Coolify / Docker container probes
app.get(['/health', '/api/health'], (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    directusConnected: Boolean(directusUrl && directusAdminToken && !isDirectusCircuitOpen()),
  });
});

app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));
app.use(rateLimiter);

// Block inactive personnel and enforce tenant subscription status/module gates
app.use(checkInactivePersonnel);
app.use(subscriptionGuard);

// Static serve avatars and persistent uploads with zero delay
const publicAvatarsDir = path.resolve(process.cwd(), 'public/assets/avatars');
const publicUploadsDir = path.resolve(process.cwd(), 'public/uploads');
if (fs.existsSync(publicAvatarsDir)) {
  app.use('/assets/avatars', express.static(publicAvatarsDir, { maxAge: '7d' }));
}
if (fs.existsSync(publicUploadsDir)) {
  app.use('/uploads', express.static(publicUploadsDir, { maxAge: '7d' }));
}

// Mount all modular API routers
app.use('/api/auth', authRoutes);
app.use('/api', authRoutes);
app.use(authRoutes);
app.use('/api/personnel', personnelRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/customer-reports', reportRoutes);
app.use('/customer-reports', reportRoutes);
app.use('/api/reports', reportRoutes);
app.use('/reports', reportRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/contacts', contactRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use(analyticsRoutes);
app.use(coldLeadRoutes);
app.use(leaveRequestRoutes);
app.use(advanceRequestRoutes);
app.use(adminReportRoutes);
app.use(systemRoutes);
app.use(payrollRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/payroll', payrollRoutes);
app.use(payrollAdjustmentsRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/search', searchRoutes);
app.use('/search', searchRoutes);
app.use(businessTypesRoutes);
app.use(presenceRoutes);
app.use('/api/migration', performanceMigrationRoutes);
app.use('/migration', performanceMigrationRoutes);
app.use('/api/migration', crmMigrationRoutes);
app.use('/migration', crmMigrationRoutes);
app.use('/api/consultation-requests', consultationRoutes);
app.use('/consultation-requests', consultationRoutes);


export async function startServer() {
  // 1. Mount frontend handler (Vite in dev, static dist in production)
  const candidateDistDirs = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(__dirname, 'dist'),
    path.resolve(__dirname, '../dist'),
    path.resolve(__dirname, '../../dist'),
  ];
  const distPath = candidateDistDirs.find(
    (p) => fs.existsSync(p) && fs.existsSync(path.resolve(p, 'index.html'))
  );
  const hasDist = Boolean(distPath);

  if (process.env.NODE_ENV === 'production') {
    if (hasDist && distPath) {
      console.log(`[Production] Serving pre-compiled frontend assets from ${distPath}`);
      const assetsPath = path.resolve(distPath, 'assets');
      if (fs.existsSync(assetsPath)) {
        app.use('/assets', express.static(assetsPath, {
          maxAge: '1y',
          immutable: true,
        }));
      }
      app.use(express.static(distPath));
      app.get('*', (req, res, next) => {
        if (
          req.path.startsWith('/api') ||
          req.path.startsWith('/assets') ||
          req.path === '/health' ||
          req.path === '/bff-status'
        ) {
          return next();
        }
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    } else {
      console.warn('Production build dist folder not found! Providing graceful fallback response.');
      app.get('/', (req, res) => {
        res.status(200).send('AlphaDesk CRM Server is operational. Building client bundle...');
      });
    }
  } else {
    // In development (AI Studio), mount Vite middleware non-blockingly so dev server binds port 3000 immediately
    let viteInstance: any = null;
    const viteInitPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true, allowedHosts: true, hmr: false },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteInstance = vite;
        console.log('Vite development middleware mounted successfully.');
        return vite;
      })
      .catch((viteErr: any) => {
        console.warn('Vite development middleware could not be loaded:', viteErr?.message || viteErr);
        return null;
      });

    app.use(async (req, res, next) => {
      if (viteInstance) {
        return viteInstance.middlewares(req, res, next);
      }
      try {
        const vite = await viteInitPromise;
        if (vite) {
          return vite.middlewares(req, res, next);
        }
      } catch (err) {
        console.error('Error delegating request to Vite middleware:', err);
      }
      next();
    });
  }

  // 2. Bind HTTP server to port 3000 immediately for instant container/AI Studio readiness
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT} (0.0.0.0)`);
    console.log(
      `BFF Mode: ${
        directusUrl && !isDirectusCircuitOpen() ? 'Online Database Connected' : 'Offline In-Memory Mode'
      }`
    );
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use by another process.`);
    } else {
      console.error('Server socket error encountered:', err);
    }
  });

  // 3. Directus synchronization in the background without blocking the HTTP listen socket
  if (directusUrl && directusAdminToken) {
    probeDirectusConnection(2000)
      .then((isDirectusOnline) => {
        if (isDirectusOnline) {
          console.log('Directus database reachable. Initializing data sync in background...');
          ensureDirectusTenants()
            .then(() => syncDirectusTenantSettings())
            .then(() => ensureDirectusPersonnel())
            .then(() => syncDirectusTenantMemberships())
            .then(() => syncDirectusSubscriptionPlans())
            .then(() => syncDirectusDiscountCodes())
            .then(() => repairMismatchedCustomerTenants())
            .then(async () => {
              try {
                const resp = await directusFetch('/items/project_settings').catch(() => null);
                if (resp?.data) {
                  const item = Array.isArray(resp.data) ? resp.data[0] : resp.data;
                  if (item) {
                    updateProjectSettingsData(item);
                  }
                }
              } catch {}
            })
            .then(() => syncAllCustomersFollowupFromReports())
            .catch((err) => console.warn('Database initialization warning:', err?.message || err));
        } else {
          console.log('⚡ Directus server is unreachable or offline. Running immediately in In-Memory Fallback Mode (zero lag).');
        }
      })
      .catch((err) => console.warn('Directus probe error:', err?.message || err));
  }

  // 4. Start automatic 22:00 Asia/Tehran closing & final submission scheduler for daily report drafts
  startAdminReportAutoSubmitScheduler();

  // Graceful termination for Docker / Coolify stop signals
  const handleShutdown = (signal: string) => {
    console.log(`${signal} received. Closing HTTP server gracefully...`);
    server.close(() => {
      console.log('HTTP server closed successfully.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));

  return server;
}
