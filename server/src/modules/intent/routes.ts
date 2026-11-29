import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import type { IntentLog } from './ports.js';

/**
 * M3 — PR intent.
 *   GET  /pulls/:id/intent             → PrIntentResponse ({ intent: null } until derived)
 *   POST /pulls/:id/intent/recalculate → PrIntentRecalculateResponse (re-reads the PR
 *        title/body from GitHub, re-runs the classifier; no review run)
 */
export default async function intentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = app.container.intentService;

  app.get('/pulls/:id/intent', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.params.id);
  });

  // Tight per-route limit: each call can make a GitHub fetch + an LLM call.
  app.post(
    '/pulls/:id/intent/recalculate',
    { schema: { params: IdParams }, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.recalculate(workspaceId, req.params.id, requestIntentLog(req.log, req.params.id));
    },
  );
}

/** The intent step's log surface over the request logger (no run, so no Live Log). */
function requestIntentLog(logger: FastifyBaseLogger, prId: string): IntentLog {
  const log = logger.child({ prId, feature: 'intent_recalculate' });
  return {
    info: (msg) => log.info(msg),
    tool: (msg) => log.info(msg),
    result: (msg) => log.info(msg),
    error: (msg) => log.warn(msg),
    step: async (label, fn) => {
      const start = Date.now();
      try {
        return await fn();
      } finally {
        log.info(`${label} (${Date.now() - start}ms)`);
      }
    },
  };
}
