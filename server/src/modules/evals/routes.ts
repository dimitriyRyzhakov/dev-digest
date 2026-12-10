import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AgentEvalCase,
  AgentEvalCaseDraft,
  AgentEvalCaseInput,
  AgentEvalCaseList,
  AgentEvalComparison,
  AgentEvalDashboard,
  AgentEvalRun,
  AgentEvalRunDetail,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EvalsService } from './service.js';

/**
 * Eval pipeline routes (thin: validate -> one service call -> reply).
 *   GET|POST        /agents/:id/eval-cases
 *   GET|PUT|DELETE  /eval-cases/:id?agent_id=   (agent_id: see report; service is agent-scoped)
 *   GET             /findings/:id/eval-draft?agent_id=
 *   POST            /agents/:id/eval-runs        (202)
 *   GET             /agents/:id/eval-runs?limit=
 *   GET             /eval-runs/:id | /eval-runs/compare?a=&b=
 *   GET             /eval/dashboard
 */

/** Case create/update carry a diff up to 1 MiB; leave headroom for JSON overhead. */
const CASE_BODY_LIMIT = 2_097_152;

const CaseAgentQuery = z.object({ agent_id: z.string().uuid() });
const DraftQuery = z.object({ agent_id: z.string().uuid().optional() });
const RunsQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(20) });
const CompareQuery = z.object({ a: z.string().uuid(), b: z.string().uuid() });
const DatasetVersionReply = z.object({ dataset_version: z.number().int() });

export default async function evalsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new EvalsService(app.container);

  // Non-fatal: no-DB boots (tests calling buildApp) must still succeed.
  try {
    await service.reapInterrupted();
  } catch (err) {
    app.log.warn(err);
  }

  app.get(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: AgentEvalCaseList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.listCases(workspaceId, req.params.id);
    },
  );

  app.post(
    '/agents/:id/eval-cases',
    {
      bodyLimit: CASE_BODY_LIMIT,
      schema: { params: IdParams, body: AgentEvalCaseInput, response: { 201: AgentEvalCase } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const result = await service.createCase(workspaceId, req.params.id, req.body);
      reply.code(201);
      return result.case;
    },
  );

  app.get(
    '/eval-cases/:id',
    { schema: { params: IdParams, querystring: CaseAgentQuery, response: { 200: AgentEvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getCase(workspaceId, req.query.agent_id, req.params.id);
    },
  );

  app.put(
    '/eval-cases/:id',
    {
      bodyLimit: CASE_BODY_LIMIT,
      schema: {
        params: IdParams,
        querystring: CaseAgentQuery,
        body: AgentEvalCaseInput,
        response: { 200: AgentEvalCase },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const result = await service.updateCase(
        workspaceId,
        req.query.agent_id,
        req.params.id,
        req.body,
      );
      return result.case;
    },
  );

  app.delete(
    '/eval-cases/:id',
    {
      schema: { params: IdParams, querystring: CaseAgentQuery, response: { 200: DatasetVersionReply } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.deleteCase(workspaceId, req.query.agent_id, req.params.id);
    },
  );

  app.get(
    '/findings/:id/eval-draft',
    {
      schema: { params: IdParams, querystring: DraftQuery, response: { 200: AgentEvalCaseDraft } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.draftFromFinding(workspaceId, req.params.id, req.query.agent_id);
    },
  );

  app.post(
    '/agents/:id/eval-runs',
    {
      schema: { params: IdParams, response: { 202: AgentEvalRun } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const run = await service.startRun(workspaceId, req.params.id);
      reply.code(202);
      return run;
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    {
      schema: { params: IdParams, querystring: RunsQuery, response: { 200: z.array(AgentEvalRun) } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.listRuns(workspaceId, req.params.id, req.query.limit);
    },
  );

  // Static segment wins over `/eval-runs/:id` in find-my-way.
  app.get(
    '/eval-runs/compare',
    { schema: { querystring: CompareQuery, response: { 200: AgentEvalComparison } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.compare(workspaceId, req.query.a, req.query.b);
    },
  );

  app.get(
    '/eval-runs/:id',
    { schema: { params: IdParams, response: { 200: AgentEvalRunDetail } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getRun(workspaceId, req.params.id);
    },
  );

  app.get(
    '/eval/dashboard',
    { schema: { response: { 200: AgentEvalDashboard } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.dashboard(workspaceId);
    },
  );
}
