import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ContextAttachmentsInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * M5 — project context module.
 *   GET  /repos/:id/context             → ProjectDocList (stored scan; no file reads)
 *   POST /repos/:id/context/refresh     → sync the clone to the default branch + rescan
 *   GET  /repos/:id/context/doc?path=   → ProjectDocPreview (only paths in the scan)
 *   GET  /agents/:id/context?repo_id=   → AgentProjectContext
 *   PUT  /agents/:id/context            → save the agent's ordered list for a repo
 *   GET  /skills/:id/context?repo_id=   → SkillProjectContext
 *   PUT  /skills/:id/context            → save the skill's ordered list for a repo
 * Every route is scoped to the caller's workspace (repo, agent, skill).
 */

const DocQuery = z.object({ path: z.string().min(1).max(4096) });
const RepoQuery = z.object({ repo_id: z.string().uuid() });
const AttachmentsBody = ContextAttachmentsInput.extend({ repo_id: z.string().uuid() });

export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = app.container.projectContextService;

  app.get('/repos/:id/context', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId, req.params.id);
  });

  app.post('/repos/:id/context/refresh', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.refresh(workspaceId, req.params.id);
  });

  app.get('/repos/:id/context/doc', { schema: { params: IdParams, querystring: DocQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.preview(workspaceId, req.params.id, req.query.path);
  });

  app.get('/agents/:id/context', { schema: { params: IdParams, querystring: RepoQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.getAgent(workspaceId, req.params.id, req.query.repo_id);
  });

  app.put('/agents/:id/context', { schema: { params: IdParams, body: AttachmentsBody } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.saveAgent(workspaceId, req.params.id, req.body);
  });

  app.get('/skills/:id/context', { schema: { params: IdParams, querystring: RepoQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.getSkill(workspaceId, req.params.id, req.query.repo_id);
  });

  app.put('/skills/:id/context', { schema: { params: IdParams, body: AttachmentsBody } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.saveSkill(workspaceId, req.params.id, req.body);
  });
}
