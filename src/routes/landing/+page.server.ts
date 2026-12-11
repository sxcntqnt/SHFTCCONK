// src/routes/landing/+page.server.ts
import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
  interestSchema,
  type InterestErrors,
  type InterestMessage,
  type InterestSuccess
} from '$lib/security/interest.schema';
import { verifyTurnstile } from '$lib/security/verifyTurnstile';
import { rateLimit } from '$lib/security/ratelimit';
import { preventDuplicate } from '$lib/security/dedupe';
import { logSecurityEvent } from '$lib/utils/logger';
import { CrmError, createInterestLead, findLeadsByEmail } from '$lib/server/crm';
import type { Actions } from './$types';

export const actions = {
  default: async ({ request, fetch, getClientAddress }) => {
    const ip = getClientAddress();
    const formData = await request.formData();

    // 1. Honeypot: real visitors never see or fill this field. Pretend success so bots learn nothing.
    if (formData.get('website')) {
      return { success: true, name: '' } satisfies InterestSuccess;
    }

    // 2. Rate limiting
    if (!(await rateLimit(ip))) {
      return fail(429, {
        message: 'Too many requests. Please try again shortly.'
      } satisfies InterestMessage);
    }

    // 3. Cloudflare Turnstile
    const token = formData.get('cf-turnstile-response')?.toString() ?? '';
    let captchaValid = false;
    try {
      captchaValid = await verifyTurnstile(token, ip);
    } catch {
      logSecurityEvent('INVALID_RECAPTCHA', {
        provider: 'turnstile',
        ip,
        reason: 'verification_error'
      });
    }
    if (!captchaValid) {
      return fail(400, {
        message: 'Security verification failed. Please try again.'
      } satisfies InterestMessage);
    }

    // 4. Validate
    const parsed = interestSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) {
      logSecurityEvent('VALIDATION_FAILURE', { ip });
      return fail(400, {
        errors: z.flattenError(parsed.error).fieldErrors
      } satisfies InterestErrors);
    }
    const data = parsed.data; // trimmed, email lowercased, optional fields default to ""
    const ok = { success: true, name: data.full_name } satisfies InterestSuccess;

    // 5. Duplicate protection. A rapid repeat looks like success, so the form can't be used
    // to check who has already signed up.
    if (!(await preventDuplicate(ip, data.email))) return ok;

    // 6. Create the lead in BottleCRM
    try {
      // A repeat signup shouldn't create a second lead. If the duplicate check itself fails,
      // fail open and create anyway: Compare and merge in the CRM can clean up later.
      const existing = await findLeadsByEmail(data.email, fetch).catch((err) => {
        console.warn('CRM duplicate check failed, creating anyway', err);
        return [];
      });

      if (existing.length === 0) await createInterestLead(data, ip, fetch);
    } catch (err) {
      if (err instanceof CrmError) {
        logSecurityEvent('CRM_ERROR', { ip, status: err.status, body: err.body });
      } else {
        logSecurityEvent('CRM_ERROR', { ip, error: String(err) });
      }
      return fail(503, {
        message: 'We could not send that just now. Please try again.'
      } satisfies InterestMessage);
    }

    return ok;
  }
} satisfies Actions;
