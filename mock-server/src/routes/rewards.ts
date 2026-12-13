import { Type, type Static } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { ApiError } from '../http/errors.js';
import { Ledger } from '../ledger/ledger.js';
import { RewardsService } from '../rewards/service.js';
import type { State } from '../state.js';

// Plano 1d (docs/API.md): POST /v1/rewards/claim e POST /v1/me/phone-offer/dismiss.
const ClaimBody = Type.Object(
  { kind: Type.Union([Type.Literal('welcome'), Type.Literal('phone_link')]) },
  { additionalProperties: false },
);
const KEY = /^[A-Za-z0-9_-]{8,128}$/;

export function registerRewardsRoutes(
  app: FastifyInstance,
  auth: AuthService,
  rewards: RewardsService,
  getState: () => State,
) {
  const gated = requireAuth(auth);

  app.post<{ Body: Static<typeof ClaimBody> }>(
    '/v1/rewards/claim',
    { schema: { body: ClaimBody }, preHandler: gated },
    async (req, reply) => {
      if (!req.auth) throw new Error('auth ausente');
      const { user, session } = req.auth;
      const key = req.headers['idempotency-key'];
      if (typeof key !== 'string' || !KEY.test(key)) {
        throw new ApiError(400, 'validacao', { field: 'Idempotency-Key' });
      }
      // Daqui até gravar: tudo síncrono (sem await), sem corrida (ADR 0013).
      const record = new Ledger(getState().ledger).idempotent(user.id, 'rewards.claim', key);
      const hash = RewardsService.requestHash(req.body);
      const saved = record.get();
      if (saved) {
        if (saved.requestHash !== hash) throw new ApiError(409, 'conflito', { reason: 'idempotencia' });
        return reply.status(saved.status).send(saved.body);
      }
      try {
        const body = rewards.claim(req.body.kind, user, session);
        record.save(hash, 200, body);
        return reply.status(200).send(body);
      } catch (e) {
        // Só respostas definitivas são gravadas (ADR 0013): 429/5xx não.
        if (e instanceof ApiError && e.status === 409 && e.details.reason === 'ja_recebido') {
          record.save(hash, 409, { error: { code: 'conflito', details: e.details } });
        }
        throw e;
      }
    },
  );

  app.post('/v1/me/phone-offer/dismiss', { preHandler: gated }, async (req, reply) => {
    if (!req.auth) throw new Error('auth ausente');
    req.auth.user.phoneOfferSeenAt ??= new Date().toISOString();
    return reply.status(204).send();
  });
}
