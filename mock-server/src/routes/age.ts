import { Type, type Static } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import type { AgeVerificationService } from '../age/service.js';
import { requireAuth } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';

// ENT09 (plano 1d, docs/API.md): verificação forte de idade e webhook do provedor.
const StartBody = Type.Object(
  { method: Type.Union([Type.Literal('estimativa_facial'), Type.Literal('documento')]) },
  { additionalProperties: false },
);

export function registerAgeRoutes(app: FastifyInstance, auth: AuthService, age: AgeVerificationService) {
  const gated = requireAuth(auth);

  app.post<{ Body: Static<typeof StartBody> }>(
    '/v1/me/age-verification',
    { schema: { body: StartBody }, preHandler: gated },
    async (req, reply) => {
      if (!req.auth) throw new Error('auth ausente');
      const r = await age.start(req.auth.user, req.auth.session.deviceId, req.ip, req.body.method);
      return reply.status(201).send(r);
    },
  );

  app.get('/v1/me/age-verification', { preHandler: gated }, async (req) => {
    if (!req.auth) throw new Error('auth ausente');
    return age.view(req.auth.user.id);
  });

  // Chamado pelo provedor (sem sessão): assinatura conferida pelo conector.
  app.post<{ Params: { provider: string } }>(
    '/v1/webhooks/age/:provider',
    { schema: { params: Type.Object({ provider: Type.String({ maxLength: 40 }) }) } },
    async (req, reply) => {
      await age.webhook(req.headers, req.body);
      return reply.status(204).send();
    },
  );
}
