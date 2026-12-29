import { Request, Response, NextFunction } from 'express';
import { getRequestUser } from './auth.middleware.ts';
import {
  findTenantRecord,
  computeEffectiveSubscriptionStatus,
  checkModuleEnabled,
} from '../services/subscription.service.ts';

const EXEMPT_PREFIXES = [
  '/health',
  '/api/health',
  '/bff-status',
  '/api/bff-status',
  '/api/auth',
  '/auth',
  '/api/billing',
  '/api/consultation-requests',
  '/api/tenants',
  '/api/project-settings',
  '/api/assets',
  '/assets',
  '/uploads',
];

const MODULE_ROUTE_RULES: Array<{ prefix: string; moduleKey: string; label: string }> = [
  { prefix: '/api/payroll', moduleKey: 'payroll', label: 'حقوق و دستمزد' },
  { prefix: '/payroll', moduleKey: 'payroll', label: 'حقوق و دستمزد' },
  { prefix: '/api/analytics', moduleKey: 'analytics', label: 'گزارشات نموداری' },
  { prefix: '/api/cold-leads', moduleKey: 'cold_leads', label: 'بانک شماره‌ها' },
  { prefix: '/api/admin-reports', moduleKey: 'admin_reports', label: 'گزارش عملکرد پرسنل' },
];

export function subscriptionGuard(req: Request, res: Response, next: NextFunction) {
  const reqPath = req.path || '';

  // Only guard API requests; static/SPA paths pass straight through
  if (
    !reqPath.startsWith('/api/') &&
    !reqPath.startsWith('/payroll') &&
    !reqPath.startsWith('/customer-reports') &&
    !reqPath.startsWith('/reports') &&
    !reqPath.startsWith('/contacts')
  ) {
    return next();
  }

  if (EXEMPT_PREFIXES.some((prefix) => reqPath.startsWith(prefix))) {
    return next();
  }

  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated || reqUser.isSuperAdmin) {
    return next();
  }

  const tenantId = reqUser.tenantId;
  if (!tenantId || tenantId === 'all') {
    return next();
  }

  const tenant = findTenantRecord(tenantId);
  if (!tenant) {
    return next();
  }

  const state = computeEffectiveSubscriptionStatus(tenant);

  // Suspended organizations are blocked on all protected operations
  if (state.isSuspended) {
    return res.status(403).json({
      error: 'TENANT_SUSPENDED',
      message: state.reason || 'دسترسی این سازمان توسط مدیریت معلق شده است.',
    });
  }

  // Expired organizations are kept read-only until renewed
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  if (isMutating && !state.isWriteAllowed) {
    return res.status(402).json({
      error: 'SUBSCRIPTION_EXPIRED',
      message:
        state.reason ||
        'اشتراک سازمان شما منقضی شده است و سامانه در حالت فقط-خواندنی قرار دارد. لطفاً اشتراک خود را تمدید کنید.',
    });
  }

  // Module gating when enabled_modules is explicitly configured on tenant
  for (const rule of MODULE_ROUTE_RULES) {
    if (reqPath.startsWith(rule.prefix) && !checkModuleEnabled(tenantId, rule.moduleKey)) {
      return res.status(403).json({
        error: 'MODULE_NOT_IN_PLAN',
        message: `ماژول «${rule.label}» در پلن فعلی اشتراک سازمان شما فعال نیست. جهت استفاده لطفاً پلن خود را ارتقا دهید.`,
      });
    }
  }

  next();
}
