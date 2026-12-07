import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import type { BriefLog } from './ports.js';

/**
 * M5 — PR Brief.
 *   GET  /pulls/:id/brief → PrBriefResponse (DB only, `{ brief: null }` until generated)
 *   POST /pulls/:id/brief → PrBriefResponse (synchronous: one model call, stored with the
 *        head SHA; a concurrent POST for the same PR joins the running generation)
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = app.container.briefService;

  app.get('/pulls/:id/brief', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.params.id);
  });

  // One paid LLM call per request → same limit as intent recalculate (NFR-5, AC-19).
  app.post(
    '/pulls/:id/brief',
    { schema: { params: IdParams }, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.generate(workspaceId, req.params.id, requestBriefLog(req.log, req.params.id));
    },
  );
}

/** The brief's log surface over the request logger (no run, so no Live Log). */
function requestBriefLog(logger: FastifyBaseLogger, prId: string): BriefLog {
  const log = logger.child({ prId, feature: 'pr_brief' });
  return {
    info: (fields, msg) => log.info(fields, msg),
    warn: (fields, msg) => log.warn(fields, msg),
  };
}
