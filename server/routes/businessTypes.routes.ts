import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  latestAccessToken,
} from '../config.ts';
import { directusFetch, directusFetchAllPages } from '../directus/client.ts';
import { getRequestUser, matchesTenant } from '../middlewares/auth.middleware.ts';
import { resolveDirectusTenantId } from '../directus/sync.ts';
import { normalizePersianString } from '../services/phoneNormalizer.ts';
import { DEFAULT_BUSINESS_TYPES, BusinessTypeOption } from '../../src/data/businessTypes.ts';

const router = Router();

interface StoredBusinessType {
  id: string;
  name: string;
  category: string;
  tenant_id?: string | null;
  created_by?: string | null;
  date_created?: string;
  is_custom?: boolean;
}

// In-memory custom store (fallback when Directus collection is not created yet or offline)
const memoryCustomBusinessTypes: StoredBusinessType[] = [];

// Lightweight cache for Directus business_types reads
let cachedDirectusItems: StoredBusinessType[] | null = null;
let cachedAtMs = 0;
const CACHE_TTL_MS = 60 * 1000;

function hasDirectusAccess(): boolean {
  return Boolean(directusUrl && (directusAdminToken || latestAccessToken));
}

function cleanBusinessTypeName(raw: any): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c+/g, '\u200c')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidBusinessTypeName(name: string): { valid: boolean; error?: string } {
  if (!name || name.length < 2) {
    return { valid: false, error: 'عنوان شغل / زمینه فعالیت باید حداقل ۲ کاراکتر باشد.' };
  }
  if (name.length > 80) {
    return { valid: false, error: 'عنوان شغل / زمینه فعالیت نمی‌تواند بیشتر از ۸۰ کاراکتر باشد.' };
  }
  if (/[<>]/.test(name)) {
    return { valid: false, error: 'عنوان شغل شامل کاراکترهای غیرمجاز است.' };
  }
  return { valid: true };
}

async function fetchDirectusBusinessTypes(forceRefresh = false): Promise<StoredBusinessType[]> {
  if (!hasDirectusAccess()) return [];
  if (!forceRefresh && cachedDirectusItems && Date.now() - cachedAtMs < CACHE_TTL_MS) {
    return cachedDirectusItems;
  }

  try {
    const res = await directusFetchAllPages('/items/business_types?sort=name');
    if (res && Array.isArray(res.data)) {
      const mapped: StoredBusinessType[] = res.data
        .filter((row: any) => row && typeof row.name === 'string' && row.name.trim())
        .map((row: any) => ({
          id: String(row.id),
          name: cleanBusinessTypeName(row.name),
          category: (typeof row.category === 'string' && row.category.trim()) || 'سفارشی',
          tenant_id:
            typeof row.tenant_id === 'object' && row.tenant_id !== null
              ? String(row.tenant_id.id ?? '')
              : row.tenant_id !== undefined && row.tenant_id !== null
              ? String(row.tenant_id)
              : null,
          created_by: row.created_by ? String(row.created_by) : null,
          date_created: row.date_created,
          is_custom: true,
        }));
      cachedDirectusItems = mapped;
      cachedAtMs = Date.now();
      return mapped;
    }
  } catch (err: any) {
    // Gracefully handle missing Directus collection (403/404) without breaking the customer modal
    const msg = String(err?.message || '').toLowerCase();
    if (!msg.includes('404') && !msg.includes('403') && !msg.includes('forbidden')) {
      console.warn('[BusinessTypes] Directus fetch warning:', err?.message || err);
    }
  }
  return cachedDirectusItems || [];
}

async function getMergedBusinessTypesForTenant(tenantId: string): Promise<BusinessTypeOption[]> {
  const directusRows = await fetchDirectusBusinessTypes();
  const seenKeys = new Map<string, BusinessTypeOption>();

  // 1. Seed with comprehensive default catalog
  for (const item of DEFAULT_BUSINESS_TYPES) {
    const key = normalizePersianString(item.name);
    if (key && !seenKeys.has(key)) {
      seenKeys.set(key, { ...item, is_custom: false });
    }
  }

  // 2. Merge Directus records scoped to global (tenant_id null) or current tenant
  for (const row of directusRows) {
    if (row.tenant_id && tenantId && tenantId !== 'all' && !matchesTenant(row.tenant_id, tenantId)) {
      continue;
    }
    const key = normalizePersianString(row.name);
    if (!key) continue;
    if (!seenKeys.has(key)) {
      seenKeys.set(key, {
        id: row.id,
        name: row.name,
        category: row.category || 'سفارشی',
        is_custom: true,
      });
    }
  }

  // 3. Merge in-memory custom additions scoped to current tenant
  for (const row of memoryCustomBusinessTypes) {
    if (row.tenant_id && tenantId && tenantId !== 'all' && !matchesTenant(row.tenant_id, tenantId)) {
      continue;
    }
    const key = normalizePersianString(row.name);
    if (!key) continue;
    if (!seenKeys.has(key)) {
      seenKeys.set(key, {
        id: row.id,
        name: row.name,
        category: row.category || 'سفارشی',
        is_custom: true,
      });
    }
  }

  return Array.from(seenKeys.values());
}

// GET /api/business-types
router.get('/api/business-types', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }

  try {
    let list = await getMergedBusinessTypesForTenant(reqUser.tenantId || 'default');

    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (rawSearch) {
      const q = normalizePersianString(rawSearch);
      list = list.filter((item) => {
        if (normalizePersianString(item.name).includes(q)) return true;
        if (normalizePersianString(item.category).includes(q)) return true;
        if (Array.isArray(item.keywords)) {
          return item.keywords.some((kw) => normalizePersianString(kw).includes(q));
        }
        return false;
      });
    }

    return res.json(list);
  } catch (err: any) {
    console.warn('[BusinessTypes] GET error:', err?.message || err);
    return res.json(DEFAULT_BUSINESS_TYPES);
  }
});

// POST /api/business-types
router.post('/api/business-types', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }

  const cleanName = cleanBusinessTypeName(req.body?.name);
  const validation = isValidBusinessTypeName(cleanName);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error });
  }

  const rawCategory = cleanBusinessTypeName(req.body?.category);
  const safeCategory =
    rawCategory && rawCategory.length <= 50 && !/[<>]/.test(rawCategory)
      ? rawCategory
      : 'سفارشی';

  const targetTenantId =
    reqUser.tenantId && reqUser.tenantId !== 'all' ? reqUser.tenantId : 'default';

  // Prevent duplicates (check built-in catalog + Directus + in-memory)
  const existingList = await getMergedBusinessTypesForTenant(targetTenantId);
  const normalizedTarget = normalizePersianString(cleanName);
  const duplicate = existingList.find(
    (item) => normalizePersianString(item.name) === normalizedTarget
  );
  if (duplicate) {
    return res.status(200).json(duplicate);
  }

  const newId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const newItem: StoredBusinessType = {
    id: newId,
    name: cleanName,
    category: safeCategory,
    tenant_id: targetTenantId,
    created_by: reqUser.userName || reqUser.personnelId || reqUser.userId || null,
    date_created: nowIso,
    is_custom: true,
  };

  let savedToDirectus = false;
  if (hasDirectusAccess()) {
    const directusPayload: Record<string, any> = {
      id: newId,
      name: cleanName,
      category: safeCategory,
      tenant_id: resolveDirectusTenantId(targetTenantId),
      created_by: newItem.created_by,
      date_created: nowIso,
    };

    try {
      const created = await directusFetch('/items/business_types', {
        method: 'POST',
        body: JSON.stringify(directusPayload),
      });
      if (created?.data?.id) {
        newItem.id = String(created.data.id);
      }
      savedToDirectus = true;
      cachedDirectusItems = null; // invalidate cache so all users see it immediately
    } catch (firstErr: any) {
      // Fallback: if Directus collection only has minimal columns (e.g. just `name` and auto-increment `id`), retry minimally
      try {
        const minimalCreated = await directusFetch('/items/business_types', {
          method: 'POST',
          body: JSON.stringify({ name: cleanName }),
        });
        if (minimalCreated?.data?.id) {
          newItem.id = String(minimalCreated.data.id);
        }
        savedToDirectus = true;
        cachedDirectusItems = null;
      } catch (minErr: any) {
        console.warn(
          '[BusinessTypes] Could not persist to Directus business_types (using in-memory fallback):',
          minErr?.message || firstErr?.message
        );
      }
    }
  }

  // Always keep in memory fallback so the new option is immediately selectable even before Directus collection is created
  memoryCustomBusinessTypes.push(newItem);

  return res.status(201).json({
    id: newItem.id,
    name: newItem.name,
    category: newItem.category,
    is_custom: true,
    persisted_to_directus: savedToDirectus,
  });
});

export default router;
