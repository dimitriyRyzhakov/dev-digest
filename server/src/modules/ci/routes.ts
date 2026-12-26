import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CiExportInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * M6 — Export to CI.
 *   GET  /agents/:id/ci/target?repo=   → CiTargetCheck (asks GitHub)
 *   POST /agents/:id/export-ci         → CiExport (`files` and `zip` never call GitHub)
 *   GET  /agents/:id/ci/installations  → CiInstallation[] (DB only)
 *   POST /ci/import                    → CiImportResult (the only GitHub read of runs)
 *   GET  /ci/runs?repo=&agent_id=      → CiRun[] (DB only, 50 newest)
 */
export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = app.container.ciService;

  app.get(
    '/agents/:id/ci/target',
    { schema: { params: IdParams, querystring: z.object({ repo: z.string().min(1) }) } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.checkTarget(workspaceId, req.params.id, req.query.repo);
    },
  );

  app.post(
    '/agents/:id/export-ci',
    { schema: { params: IdParams, body: CiExportInput } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.export(workspaceId, req.params.id, req.body);
    },
  );

  app.get('/agents/:id/ci/installations', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.installations(workspaceId, req.params.id);
  });

  app.post('/ci/import', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.import(workspaceId);
  });

  app.get(
    '/ci/runs',
    {
      schema: {
        querystring: z.object({
          repo: z.string().min(1).optional(),
          agent_id: z.string().uuid().optional(),
        }),
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.runs(workspaceId, { repo: req.query.repo, agentId: req.query.agent_id });
    },
  );
}
