import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ONBOARDING_JOB_KIND } from './constants.js';

/**
 * M5 — onboarding tour.
 *   GET  /repos/:id/onboarding           → OnboardingTourState (DB only)
 *   POST /repos/:id/onboarding/generate  → OnboardingGenerateResult
 *        202 accepted / running, 200 not_indexed, 429 over the rate limit
 * The generation itself runs as an `onboarding-generate` job (one model call).
 */

const JobPayload = z.object({ workspaceId: z.string().uuid(), repoId: z.string().uuid() });

export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = app.container.onboardingService;

  // Job handler: parse the payload, run the use case. `generate` never throws,
  // so JobRunner never retries it (a retry would be a second paid model call).
  app.container.jobs.register(ONBOARDING_JOB_KIND, async (payload) => {
    const parsed = JobPayload.safeParse(payload);
    if (!parsed.success) return;
    await service.generate(parsed.data);
  });

  app.get('/repos/:id/onboarding', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.getState(workspaceId, req.params.id);
  });

  // One paid LLM call per accepted request → same tight limit as conventions extract (AC-58).
  app.post(
    '/repos/:id/onboarding/generate',
    { schema: { params: IdParams }, config: { rateLimit: { max: 3, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const result = await service.requestGeneration(workspaceId, req.params.id);
      reply.status(result.state === 'not_indexed' ? 200 : 202);
      return result;
    },
  );
}
