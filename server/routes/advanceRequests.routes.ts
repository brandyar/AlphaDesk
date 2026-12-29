import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  advanceRequestsData,
  personnelData,
  projectSettingsData,
} from '../config.ts';
import { directusFetch, directusFetchAllPages } from '../directus/client.ts';
import { getRequestUser, matchesTenant } from '../middlewares/auth.middleware.ts';
import { sendIppanelSmsPattern, sendTenantAdminsSmsPattern, getPersonnelFullName } from '../services/sms.service.ts';
import { resolvePersonnelId, getSafeDirectusPersonnelForeignKey, resolveDirectusTenantId } from '../directus/sync.ts';
import { normalizePersianString } from '../services/phoneNormalizer.ts';
import { SalaryAdvanceRequest } from '../types.ts';
import { extractPersonnelBankAccounts } from './personnel.routes.ts';

const router = Router();

// GET /api/advance-requests & /advance-requests
const getAdvanceRequestsHandler = async (req: Request, res: Response) => {
  const { userId, personnelId, isAdmin, userName, tenantId } = getRequestUser(req);
  let list: SalaryAdvanceRequest[] = [];

  if (directusUrl && directusAdminToken) {
    try {
      const resp = await directusFetchAllPages('/items/advance_requests?sort=-date_created');
      if (resp && Array.isArray(resp.data)) {
        list = resp.data.map((r: any) => ({
          ...r,
          id: String(r.id),
          personnel_id: typeof r.personnel_id === 'object' && r.personnel_id !== null ? String(r.personnel_id.id) : String(r.personnel_id || ''),
          personnel_name: r.personnel_name || (typeof r.personnel_id === 'object' && r.personnel_id !== null ? (r.personnel_id.name || r.personnel_id.first_name) : 'کارشناس شرکت')
        }));
      }
    } catch (err: any) {
      console.warn('Directus advance_requests fetch warning:', err.message);
    }
  } else {
    // In offline mode without Directus connection, use in-memory store
    list = [...advanceRequestsData];
  }

  if (tenantId && tenantId !== 'all') {
    list = list.filter((r: any) => matchesTenant(r.tenant_id, tenantId));
  }

  const currentP = personnelData.find((p) => p.id === personnelId || (userId && p.user_id === userId));
  const canViewAllAdvances = isAdmin || Boolean(currentP?.permissions?.can_approve_advances);

  if (!canViewAllAdvances) {
    const normUser = normalizePersianString(userName);
    const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
    const rawUid = cleanPId.replace(/^p-/, '');
    const cleanUId = userId ? String(userId).trim().toLowerCase() : '';

    list = list.filter((r) => {
      const rPId = String(r.personnel_id || '').trim().toLowerCase();
      const rawRPId = rPId.replace(/^p-/, '');
      const normPName = normalizePersianString(r.personnel_name);
      const matchName = normUser && normPName && (normPName === normUser || normPName.includes(normUser) || normUser.includes(normPName));

      return (
        (cleanPId && (rPId === cleanPId || rawRPId === rawUid)) ||
        (cleanUId && (rPId === cleanUId || rawRPId === rawUid)) ||
        Boolean(matchName)
      );
    });
  }

  // Enrich legacy requests missing bank info with the colleague's primary saved bank account
  list = list.map((r) => {
    if (r.bank_card_number || r.iban) return r;
    const matchedP = personnelData.find(
      (p) =>
        (r.personnel_id && (String(p.id) === String(r.personnel_id) || String(p.user_id || '') === String(r.personnel_id))) ||
        (r.personnel_name && normalizePersianString(p.name) === normalizePersianString(r.personnel_name))
    );
    if (!matchedP) return r;
    const accounts = extractPersonnelBankAccounts(matchedP);
    const primary = accounts.find((a) => a.is_default) || accounts[0];
    if (!primary) return r;
    return {
      ...r,
      bank_card_number: primary.card_number || null,
      iban: primary.iban || primary.account_number || null,
    };
  });

  res.json(list);
};

router.get('/api/advance-requests', getAdvanceRequestsHandler);
router.get('/advance-requests', getAdvanceRequestsHandler);

// POST /api/advance-requests
router.post('/api/advance-requests', async (req: Request, res: Response) => {
  const payload = req.body;
  const { userId, personnelId, userName, tenantId } = getRequestUser(req);
  const newId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const rawPId = payload.personnel_id || personnelId || userId;
  const resolved = await resolvePersonnelId(rawPId, payload.personnel_name || userName);
  let targetPersonnelId = resolved.personnelId;
  let targetPersonnelName = resolved.personnelName || payload.personnel_name || userName || 'کارشناس شرکت';

  if (!targetPersonnelId) {
    const pMatch = personnelData.find(p => p.name === targetPersonnelName || p.id === rawPId) || personnelData[0];
    if (pMatch?.id) targetPersonnelId = pMatch.id;
  }

  const targetTenantId = payload.tenant_id || tenantId || 'default';
  const resolvedTenantNum = resolveDirectusTenantId(targetTenantId);

  let isoNeededDate: string | null = null;
  if (payload.needed_date) {
    isoNeededDate = payload.needed_date.includes('T') ? payload.needed_date : `${payload.needed_date}T00:00:00.000Z`;
  }

  const applicantP = personnelData.find(
    (p) =>
      (targetPersonnelId && (String(p.id) === String(targetPersonnelId) || String(p.user_id || '') === String(targetPersonnelId))) ||
      (targetPersonnelName && normalizePersianString(p.name) === normalizePersianString(targetPersonnelName))
  );
  const savedBankAccounts = extractPersonnelBankAccounts(applicantP);
  const cleanSubmittedCard = String(payload.bank_card_number || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[^0-9]/g, '')
    .slice(0, 16);
  const cleanSubmittedIban = String(payload.iban || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 34);

  let finalBankCard: string | null = cleanSubmittedCard || null;
  let finalIban: string | null = cleanSubmittedIban || null;

  // Enforce strict selection from pre-defined accounts when the colleague has 2+ saved bank accounts
  if (savedBankAccounts.length >= 2) {
    const matchedAccount = savedBankAccounts.find((acc) => {
      const accCard = acc.card_number || '';
      const accIban = (acc.iban || acc.account_number || '').toUpperCase();
      const cardMatch = cleanSubmittedCard && accCard && cleanSubmittedCard === accCard;
      const ibanMatch = cleanSubmittedIban && accIban && cleanSubmittedIban === accIban;
      return Boolean(cardMatch || ibanMatch);
    });
    if (!matchedAccount) {
      return res.status(400).json({
        error: 'INVALID_BANK_ACCOUNT',
        message: 'لطفاً یکی از شماره کارت‌ها / شماره حساب‌های ثبت‌شده خود را برای واریز انتخاب نمایید.',
      });
    }
    finalBankCard = matchedAccount.card_number || null;
    finalIban = matchedAccount.iban || matchedAccount.account_number || null;
  } else if (savedBankAccounts.length === 1 && !finalBankCard && !finalIban) {
    finalBankCard = savedBankAccounts[0].card_number || null;
    finalIban = savedBankAccounts[0].iban || savedBankAccounts[0].account_number || null;
  }

  const newRequest: SalaryAdvanceRequest = {
    id: newId,
    tenant_id: targetTenantId,
    personnel_id: targetPersonnelId || 'p-1',
    personnel_name: targetPersonnelName,
    amount: Number(payload.amount) || 0,
    target_month: payload.target_month || '',
    needed_date: isoNeededDate,
    reason: payload.reason || '',
    bank_card_number: finalBankCard,
    iban: finalIban,
    status: 'pending',
    approved_amount: null,
    manager_note: null,
    reviewed_by: null,
    reviewed_at: null,
    date_created: nowIso
  };

  let applicantPhone = '';
  const applicantInfo = await getPersonnelFullName(targetPersonnelId || rawPId, targetPersonnelName);
  const applicantFullName = applicantInfo.fullName || targetPersonnelName;
  if (applicantInfo.phone) {
    applicantPhone = applicantInfo.phone;
  } else if (applicantP?.phone) {
    applicantPhone = applicantP.phone;
  }

  if (projectSettingsData.addvance_request_pattern) {
    const nameParts = applicantFullName.trim().split(' ');
    const fName = nameParts[0] || 'همکار';
    const lName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : 'گرامی';
    const now = new Date();
    const jalaliDate = now.toLocaleDateString('fa-IR');
    const amountStr = String(newRequest.amount || 0);

    const advVars = {
      name: applicantFullName,
      fullName: applicantFullName,
      user_name: applicantFullName,
      personnel_name: applicantFullName,
      family: lName,
      first_name: fName,
      mobile: applicantPhone || 'نامشخص',
      phone: applicantPhone || 'نامشخص',
      amount: amountStr,
      requested_amount: amountStr,
      target_month: newRequest.target_month || '-',
      needed_date: payload.needed_date || jalaliDate,
      reason: newRequest.reason || '-'
    };

    if (applicantPhone) {
      sendIppanelSmsPattern(applicantPhone, projectSettingsData.addvance_request_pattern, advVars)
        .catch(e => console.warn('Advance request SMS to applicant error:', e.message));
    }
    sendTenantAdminsSmsPattern(targetTenantId, projectSettingsData.addvance_request_pattern, advVars, {
      excludePhones: [applicantPhone],
    }).catch(e => console.warn('Advance request SMS to admin error:', e.message));
  }

  if (directusUrl && directusAdminToken) {
    try {
      const safeDirectusPersonnelId = await getSafeDirectusPersonnelForeignKey(targetPersonnelId, targetPersonnelName);

      const directusAdvancePayload: any = {
        personnel_id: safeDirectusPersonnelId,
        personnel_name: targetPersonnelName,
        amount: Number(payload.amount) || 0,
        target_month: payload.target_month || '',
        needed_date: isoNeededDate,
        reason: payload.reason || '',
        bank_card_number: finalBankCard,
        iban: finalIban,
        status: 'pending',
        approved_amount: null,
        manager_note: null,
        reviewed_by: null,
        reviewed_at: null,
        date_created: nowIso,
        tenant_id: resolvedTenantNum
      };

      let created = await directusFetch('/items/advance_requests', {
        method: 'POST',
        body: JSON.stringify(directusAdvancePayload)
      }).catch(async (primaryErr: any) => {
        if (primaryErr.message && (primaryErr.message.includes('foreign key') || primaryErr.message.includes('FOREIGN_KEY') || primaryErr.message.includes('personnel_id') || primaryErr.message.includes('tenant_id'))) {
          return await directusFetch('/items/advance_requests', {
            method: 'POST',
            body: JSON.stringify({
              ...directusAdvancePayload,
              personnel_id: null,
              tenant_id: 1
            })
          });
        }
        throw primaryErr;
      });

      if (created?.data) {
        const savedItem: SalaryAdvanceRequest = {
          ...created.data,
          id: String(created.data.id),
          personnel_id: targetPersonnelId || (created.data.personnel_id ? String(created.data.personnel_id) : 'p-1'),
          personnel_name: created.data.personnel_name || targetPersonnelName,
          tenant_id: targetTenantId
        };
        advanceRequestsData.unshift(savedItem);
        return res.status(201).json(savedItem);
      }
    } catch (err: any) {
      if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
        console.warn('[Directus advance_requests POST notice, using local fallback]:', err.message);
      }
    }
  }

  advanceRequestsData.unshift(newRequest);
  res.status(201).json(newRequest);
});

// PATCH /api/advance-requests/:id
router.patch('/api/advance-requests/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status, approved_amount, manager_note } = req.body;
  const { userName, isAdmin, userRole, personnelId, userId } = getRequestUser(req);

  const currentP = personnelData.find(p => p.id === personnelId);
  const canApprove = isAdmin || userRole === 'admin' || userRole === 'sales_manager' || currentP?.permissions?.can_approve_advances;
  if (!canApprove) {
    return res.status(403).json({ error: 'شما دسترسی لازم برای تایید یا رد درخواست‌های مساعده را ندارید.' });
  }

  const reviewerInfo = await getPersonnelFullName(personnelId || userId, userName);
  const reviewerFullName = reviewerInfo.fullName || userName || 'مدیر سیستم';

  const nowIso = new Date().toISOString();
  const updatePayload = {
    status: status || 'pending',
    approved_amount: approved_amount !== undefined ? Number(approved_amount) : null,
    manager_note: manager_note || null,
    reviewed_by: reviewerFullName,
    reviewed_at: nowIso
  };

  let targetReq = advanceRequestsData.find(r => String(r.id) === String(id));
  if (!targetReq && directusUrl && directusAdminToken) {
    try {
      const dReq = await directusFetch(`/items/advance_requests/${id}`).catch(() => null);
      if (dReq?.data) {
        targetReq = {
          ...dReq.data,
          id: String(dReq.data.id),
          personnel_id: typeof dReq.data.personnel_id === 'object' && dReq.data.personnel_id !== null ? dReq.data.personnel_id.id : String(dReq.data.personnel_id || ''),
          personnel_name: dReq.data.personnel_name || 'کارشناس شرکت'
        };
      }
    } catch {}
  }

  const nextStatus = status || 'pending';
  const statusChanged = targetReq ? targetReq.status !== nextStatus : false;

  if (targetReq && statusChanged) {
    const applicantInfo = await getPersonnelFullName(targetReq.personnel_id, targetReq.personnel_name);
    const applicantFullName = applicantInfo.fullName || targetReq.personnel_name;
    const applicantP = personnelData.find(p => p.id === targetReq!.personnel_id || p.user_id === targetReq!.personnel_id || p.name === targetReq!.personnel_name);
    const applicantPhone = applicantInfo.phone || applicantP?.phone;

    let patternToUse = '';
    if (status === 'approved') {
      patternToUse = projectSettingsData.addvance_accept_pattern || '';
    } else if (status === 'rejected') {
      patternToUse = projectSettingsData.addvance_reject_pattern || '';
    }

    if (patternToUse) {
      const nameParts = (applicantFullName || '').trim().split(' ');
      const fName = nameParts[0] || 'همکار';
      const lName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : 'گرامی';
      const now = new Date();
      const jalaliDate = now.toLocaleDateString('fa-IR');

      const statusVars = {
        name: applicantFullName,
        fullName: applicantFullName,
        user_name: applicantFullName,
        personnel_name: applicantFullName,
        family: lName,
        first_name: fName,
        mobile: applicantPhone || 'نامشخص',
        phone: applicantPhone || 'نامشخص',
        requested_amount: String(targetReq.amount || 0),
        approved_amount: String(approved_amount ?? targetReq.amount ?? 0),
        amount: String(approved_amount ?? targetReq.amount ?? 0),
        target_month: targetReq.target_month || '-',
        needed_date: targetReq.needed_date || jalaliDate,
        manager_note: manager_note || (status === 'approved' ? 'تایید شد' : 'رد شد'),
        reviewed_by: reviewerFullName
      };

      if (applicantPhone) {
        sendIppanelSmsPattern(applicantPhone, patternToUse, statusVars)
          .catch(e => console.warn('Advance request status SMS error:', e.message));
      }
      sendTenantAdminsSmsPattern(targetReq.tenant_id || 'default', patternToUse, statusVars, {
        excludePhones: [applicantPhone],
      }).catch(e => console.warn('Advance status SMS to admin warning:', e.message));
    }
  }

  if (directusUrl && directusAdminToken) {
    try {
      const updated = await directusFetch(`/items/advance_requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(updatePayload)
      });
      if (updated?.data) {
        const itemWithStrId = {
          ...updated.data,
          id: String(updated.data.id),
          personnel_name: updated.data.personnel_name || targetReq?.personnel_name,
          personnel_id: targetReq?.personnel_id || (updated.data.personnel_id ? String(updated.data.personnel_id) : 'p-1'),
          tenant_id: targetReq?.tenant_id || 'default'
        };
        const idx = advanceRequestsData.findIndex(r => String(r.id) === String(id));
        if (idx >= 0) advanceRequestsData[idx] = { ...advanceRequestsData[idx], ...itemWithStrId };
        else advanceRequestsData.unshift(itemWithStrId);
        return res.json(itemWithStrId);
      }
    } catch (err: any) {
      console.warn('Directus advance_requests PATCH error:', err.message);
    }
  }

  const idx = advanceRequestsData.findIndex(r => String(r.id) === String(id));
  if (idx >= 0) {
    advanceRequestsData[idx] = { ...advanceRequestsData[idx], ...updatePayload };
    return res.json(advanceRequestsData[idx]);
  }

  res.status(404).json({ error: 'درخواست مساعده یافت نشد' });
});

// DELETE /api/advance-requests/:id
router.delete('/api/advance-requests/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { userId, personnelId, isAdmin } = getRequestUser(req);

  if (directusUrl && directusAdminToken) {
    try {
      await directusFetch(`/items/advance_requests/${id}`, { method: 'DELETE' });
    } catch {}
  }

  const idx = advanceRequestsData.findIndex(r => r.id === id);
  if (idx >= 0) {
    const item = advanceRequestsData[idx];
    if (!isAdmin && item.personnel_id !== personnelId && item.personnel_id !== userId) {
      return res.status(403).json({ error: 'شما اجازه حذف این درخواست را ندارید.' });
    }
    advanceRequestsData.splice(idx, 1);
    return res.json({ success: true });
  }

  res.json({ success: true });
});

export default router;
