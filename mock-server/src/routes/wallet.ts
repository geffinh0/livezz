import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { Ledger } from '../ledger/ledger.js';
import type { State } from '../state.js';

// GET /v1/wallet (ECO01; plano 1d: formato completo, só bônus movimenta). ADR 0013.
export function registerWalletRoutes(app: FastifyInstance, auth: AuthService, getState: () => State) {
  app.get('/v1/wallet', { preHandler: requireAuth(auth) }, async (req) => {
    if (!req.auth) throw new Error('auth ausente');
    return new Ledger(getState().ledger).walletOf(req.auth.user.id);
  });
}
