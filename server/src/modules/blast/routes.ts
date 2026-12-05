import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BlastRadius, PrHistory } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import type { BlastLog } from './ports.js';

/**
 * M4 — Blast radius (index read, no model call) and prior PRs.
 *   GET /pulls/:id/blast   → BlastRadius
 *   GET /pulls/:id/history → PrHistory (local git log + GitHub PR metadata; [] on any failure)
 */
export default async function blastRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = app.container.blastService;

  app.get(
    '/pulls/:id/blast',
    { schema: { params: IdParams, response: { 200: BlastRadius } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getBlast(workspaceId, req.params.id, requestBlastLog(req.log));
    },
  );

  app.get(
    '/pulls/:id/history',
    { schema: { params: IdParams, response: { 200: PrHistory } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getHistory(workspaceId, req.params.id);
    },
  );
}

/** The blast use case's log surface over the request logger. */
function requestBlastLog(logger: FastifyBaseLogger): BlastLog {
  return { info: (fields, msg) => logger.info(fields, msg) };
}
