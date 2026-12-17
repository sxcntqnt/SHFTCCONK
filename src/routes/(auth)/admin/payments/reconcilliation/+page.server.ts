import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { ACTOR_TYPES } from '$lib/features/auth/contexts/context.template';
import { withProfileContext } from '$lib/server/pg';
import { logger } from '$lib/utils/logger';

type ReconciliationAction = 'claim' | 'resolve' | 'unrecoverable';

const allowedActions = new Set<ReconciliationAction>([
  'claim',
  'resolve',
  'unrecoverable',
]);

function resolveActiveSuperAdminActor(
  userState: App.Locals['userState'],
) {
  if (!userState) {
    return {
      ok: false as const,
      status: 403,
      message: 'An active SUPER_ADMIN context is required.',
    };
  }

  const activeSuperAdmin = userState.activeContexts.find(
    (context) =>
      context.type === ACTOR_TYPES.SUPER_ADMIN &&
      context.status === 'active',
  );

  if (!activeSuperAdmin) {
    return {
      ok: false as const,
      status: 403,
      message: 'An active SUPER_ADMIN context is required.',
    };
  }

  const actor = userState.actors.find(
    (candidate) => candidate.id === activeSuperAdmin.actorId,
  );

  if (
    !actor ||
    actor.type !== ACTOR_TYPES.SUPER_ADMIN ||
    actor.status !== 'active'
  ) {
    return {
      ok: false as const,
      status: 403,
      message: 'The active SUPER_ADMIN actor could not be verified.',
    };
  }

  return {
    ok: true as const,
    actor,
  };
}

export const load: PageServerLoad = async ({ locals }) => {
  const { userState, profileId } = locals;

  if (!userState) {
    throw redirect(303, '/login');
  }

  if (!profileId) {
    logger.warn('[admin:payment-reconciliation:load] Missing active profileId');
    throw error(401, 'No active profile context');
  }

  const adminCheck = resolveActiveSuperAdminActor(userState);
  if (!adminCheck.ok) {
    logger.warn(
      '[admin:payment-reconciliation:load] Non-super-admin access attempt',
      { profileId, status: adminCheck.status },
    );
    throw error(adminCheck.status, 'Super Admin access required');
  }

  try {
    return await withProfileContext(profileId, async (tx) => {
      const [records, countRows] = await Promise.all([
        tx`
          SELECT
            r.id,
            r.payment_id,
            r.reason,
            r.status,
            r.attempts,
            r.last_error,
            r.metadata,
            r.created_at,
            r.updated_at,
            r.resolved_at,

            p.booking_id,
            p.checkout_request_id,
            p.merchant_request_id,
            p.amount,
            p.phone,
            p.status AS payment_status,
            p.mpesa_receipt,
            p.result_code,
            p.result_desc,
            p.created_at AS payment_created_at,
            p.completed_at

          FROM public.booking_payment_reconciliation AS r
          INNER JOIN public.booking_payments AS p
            ON p.id = r.payment_id

          ORDER BY
            CASE r.status
              WHEN 'pending' THEN 1
              WHEN 'investigating' THEN 2
              WHEN 'unrecoverable' THEN 3
              WHEN 'resolved' THEN 4
              ELSE 5
            END,
            r.created_at ASC

          LIMIT 100
        `,

        tx`
          SELECT
            COUNT(*) FILTER (WHERE status = 'pending')::integer
              AS pending,
            COUNT(*) FILTER (WHERE status = 'investigating')::integer
              AS investigating,
            COUNT(*) FILTER (WHERE status = 'resolved')::integer
              AS resolved,
            COUNT(*) FILTER (WHERE status = 'unrecoverable')::integer
              AS unrecoverable,
            COUNT(*)::integer AS total
          FROM public.booking_payment_reconciliation
        `,
      ]);

      const counts = countRows[0] ?? {
        pending: 0,
        investigating: 0,
        resolved: 0,
        unrecoverable: 0,
        total: 0,
      };

      logger.debug('[admin:payment-reconciliation:load] Loaded queue', {
        profileId,
        actorId: adminCheck.actor.id,
        returnedRecords: records.length,
        counts,
      });

      return {
        records: records.map((record) => ({
          id: record.id,
          paymentId: record.payment_id,
          bookingId: record.booking_id,
          reason: record.reason,
          amount: Number(record.amount),
          receipt: record.mpesa_receipt,
          checkoutRequestId: record.checkout_request_id,
          merchantRequestId: record.merchant_request_id,
          phone: record.phone,
          status: record.status,
          paymentStatus: record.payment_status,
          resultCode: record.result_code,
          resultDesc: record.result_desc,
          attempts: record.attempts,
          lastError: record.last_error,
          metadata: record.metadata,
          createdAt: record.created_at,
          updatedAt: record.updated_at,
          resolvedAt: record.resolved_at,
          paymentCreatedAt: record.payment_created_at,
          completedAt: record.completed_at,
        })),
        counts,
        total: counts.total,
      };
    });
  } catch (cause) {
    logger.error(
      '[admin:payment-reconciliation:load] Queue load failed',
      { profileId, actorId: adminCheck.actor.id, cause },
    );
    throw error(500, 'Unable to load payment reconciliation queue');
  }
};

export const actions: Actions = {
  transition: async ({ request, locals }) => {
    const profileId = locals.profileId;
    const userState = locals.userState;

    if (!profileId || !userState) {
      logger.warn(
        '[admin:payment-reconciliation:transition] Unauthenticated transition attempt',
        { profileId },
      );
      return fail(401, {
        success: false,
        message: 'Authentication required.',
      });
    }

    const adminCheck = resolveActiveSuperAdminActor(userState);
    if (!adminCheck.ok) {
      logger.warn(
        '[admin:payment-reconciliation:transition] Unauthorized transition attempt',
        { profileId, status: adminCheck.status },
      );
      return fail(adminCheck.status, {
        success: false,
        message: adminCheck.message,
      });
    }

    const { actor } = adminCheck;
    const formData = await request.formData();

    const reconciliationId = String(
      formData.get('reconciliationId') ?? '',
    ).trim();

    const action = String(formData.get('action') ?? '')
      .trim() as ReconciliationAction;

    const note = String(formData.get('note') ?? '').trim();

    if (!reconciliationId) {
      logger.debug(
        '[admin:payment-reconciliation:transition] Missing reconciliationId',
        { profileId, actorId: actor.id },
      );
      return fail(400, {
        success: false,
        message: 'Reconciliation record ID is required.',
      });
    }

    if (!allowedActions.has(action)) {
      logger.debug(
        '[admin:payment-reconciliation:transition] Invalid action',
        { profileId, actorId: actor.id, reconciliationId, action },
      );
      return fail(400, {
        success: false,
        message: 'Invalid reconciliation action.',
      });
    }

    if (!note) {
      logger.debug(
        '[admin:payment-reconciliation:transition] Missing investigation note',
        { profileId, actorId: actor.id, reconciliationId, action },
      );
      return fail(400, {
        success: false,
        message: 'An investigation note is required.',
      });
    }

    if (note.length > 4000) {
      logger.debug(
        '[admin:payment-reconciliation:transition] Note exceeded max length',
        { profileId, actorId: actor.id, reconciliationId, noteLength: note.length },
      );
      return fail(400, {
        success: false,
        message: 'Investigation notes cannot exceed 4000 characters.',
      });
    }

    try {
      const result = await withProfileContext(
        profileId,
        async (tx) => {
          const rows = await tx`
            select public.transition_booking_payment_reconciliation(
              ${reconciliationId}::uuid,
              ${action},
              ${note},
              ${actor.id}::uuid,
              ${profileId}::uuid
            ) as result
          `;

          return rows[0]?.result;
        },
      );

      logger.info(
        '[admin:payment-reconciliation:transition] Transition succeeded',
        {
          profileId,
          actorId: actor.id,
          reconciliationId,
          action,
        },
      );

      return {
        success: true,
        result,
        message: `Reconciliation record ${action} successful.`,
      };
    } catch (err) {
      logger.error(
        '[admin:payment-reconciliation:transition] Transition failed',
        {
          profileId,
          actorId: actor.id,
          reconciliationId,
          action,
          err,
        },
      );

      const message =
        err instanceof Error
          ? err.message
          : 'Unable to update reconciliation record.';

      return fail(409, {
        success: false,
        message,
      });
    }
  },
};
