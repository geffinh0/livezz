import { Type, type Static } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import type { AccountMethodsService } from '../methods/service.js';

// Plano 1d (docs/API.md): POST /me/codes, POST /me/reauth, GET/POST/DELETE /me/login-methods.
// Uniões (anyOf) sem additionalProperties:false: o Fastify remove campos ao testar
// cada formato e quebraria os seguintes. O código só lê os campos conhecidos.
const Dest = Type.String({ minLength: 3, maxLength: 254 });
const Code = Type.String({ pattern: '^\\d{6}$' });
const Id = Type.String({ minLength: 1, maxLength: 64 });
const CodeBody = Type.Union([
  Type.Object({
    purpose: Type.Literal('link'),
    type: Type.Union([Type.Literal('telefone'), Type.Literal('email')]),
    destination: Dest,
  }),
  Type.Object({ purpose: Type.Literal('reauth'), methodId: Id }),
]);
const ReauthBody = Type.Union([
  Type.Object({ password: Type.String({ minLength: 1, maxLength: 128 }) }),
  Type.Object({ methodId: Id, code: Code }),
  Type.Object({ idToken: Type.String({ minLength: 1, maxLength: 4096 }) }),
]);
const LinkBody = Type.Union([
  Type.Object({ type: Type.Literal('telefone'), destination: Dest, code: Code }),
  Type.Object({
    type: Type.Literal('email'),
    destination: Dest,
    code: Code,
    password: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  Type.Object({ type: Type.Literal('google'), idToken: Type.String({ minLength: 1, maxLength: 4096 }) }),
]);

export function registerMethodsRoutes(
  app: FastifyInstance,
  auth: AuthService,
  methods: AccountMethodsService,
) {
  const gated = requireAuth(auth);

  app.post<{ Body: Static<typeof CodeBody> }>(
    '/v1/me/codes',
    { schema: { body: CodeBody }, preHandler: gated },
    async (req) => {
      if (!req.auth) throw new Error('auth ausente');
      return methods.sendCode(req.auth.user, req.body, req.ip);
    },
  );

  app.post<{ Body: Static<typeof ReauthBody> }>(
    '/v1/me/reauth',
    { schema: { body: ReauthBody }, preHandler: gated },
    async (req, reply) => {
      if (!req.auth) throw new Error('auth ausente');
      await methods.reauth(req.auth.user, req.auth.session, req.body);
      return reply.status(204).send();
    },
  );

  app.get('/v1/me/login-methods', { preHandler: gated }, async (req) => {
    if (!req.auth) throw new Error('auth ausente');
    return methods.list(req.auth.user);
  });

  app.post<{ Body: Static<typeof LinkBody> }>(
    '/v1/me/login-methods',
    { schema: { body: LinkBody }, preHandler: gated },
    async (req, reply) => {
      if (!req.auth) throw new Error('auth ausente');
      return reply.status(201).send(await methods.link(req.auth.user, req.auth.session, req.body));
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/v1/me/login-methods/:id',
    { schema: { params: Type.Object({ id: Id }) }, preHandler: gated },
    async (req, reply) => {
      if (!req.auth) throw new Error('auth ausente');
      methods.unlink(req.auth.user, req.auth.session, req.params.id);
      return reply.status(204).send();
    },
  );
}
