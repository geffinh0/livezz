import { hashSecret, randomCode, sha256, verifySecret } from '../auth/crypto.js';
import { passwordProblems } from '../auth/config.js';
import { EMAIL, normalizeEmail, PHONE, type AuthService } from '../auth/service.js';
import type { AuthSession, AuthUser, LoginMethod, VerificationCode } from '../auth/store.js';
import type { ConnectorRegistry } from '../connectors/registry.js';
import { ApiError } from '../http/errors.js';
import type { State } from '../state.js';

type MethodType = LoginMethod['type'];

export type CodeRequest =
  | { purpose: 'link'; type: 'telefone' | 'email'; destination: string }
  | { purpose: 'reauth'; methodId: string };

export type ReauthRequest = { password: string } | { methodId: string; code: string } | { idToken: string };

export type LinkRequest =
  | { type: 'telefone'; destination: string; code: string }
  | { type: 'email'; destination: string; code: string; password: string }
  | { type: 'google'; idToken: string };

/** Telefone "+5511•••••1234", e-mail "a•••@dominio" (dado 🔒 mascarado). */
export function mask(m: LoginMethod): string {
  if (m.type === 'telefone') return `${m.identifier.slice(0, 3)} •••••${m.identifier.slice(-4)}`;
  if (m.type === 'email') {
    const [local = '', domain = ''] = m.identifier.split('@');
    return `${local.slice(0, 1)}•••@${domain}`;
  }
  return 'Google';
}

/**
 * Contas vinculadas (ENT15) e reautenticação recente (plano 1d, Q-73).
 * Tudo que checa e grava está no mesmo trecho síncrono (sem await no meio).
 */
export class AccountMethodsService {
  constructor(
    private readonly getState: () => State,
    private readonly auth: AuthService,
    private readonly connectors: ConnectorRegistry,
    private readonly clock: () => number = Date.now,
  ) {}

  private get store() {
    return this.getState().auth;
  }

  private methodsOf(userId: string) {
    return this.store.methods.filter((m) => m.userId === userId);
  }

  private notify(userId: string, kind: 'metodo_vinculado' | 'metodo_removido', destinations: string[]) {
    const at = new Date(this.clock()).toISOString();
    for (const destination of destinations) this.store.notices.push({ userId, destination, kind, at });
  }

  // ---------- códigos autenticados (POST /me/codes) ----------
  async sendCode(user: AuthUser, req: CodeRequest, ip: string) {
    this.auth.hitIp('send', ip);
    const cfg = this.store.config;
    const now = this.clock();
    const userKey = `codes|${user.id}`;
    const userHits = (this.store.userHits.get(userKey) ?? []).filter((t) => now - t < 3_600_000);
    if (userHits.length >= cfg.accountCodesPerUserPerHour) {
      throw new ApiError(429, 'limite_excedido', {}, { 'Retry-After': '3600' });
    }
    let type: 'telefone' | 'email';
    let destination: string;
    if (req.purpose === 'link') {
      type = req.type;
      destination = type === 'email' ? normalizeEmail(req.destination) : req.destination.trim();
      const ok = type === 'email' ? EMAIL.test(destination) : PHONE.test(destination);
      if (!ok) throw new ApiError(400, 'validacao', { field: 'destination' });
    } else {
      // O servidor usa o destino gravado do método; nunca um destino do cliente.
      const m = this.methodsOf(user.id).find((x) => x.id === req.methodId && x.type !== 'google');
      if (!m) throw new ApiError(404, 'nao_encontrado');
      type = m.type === 'email' ? 'email' : 'telefone';
      destination = m.identifier;
    }
    // RN-02 por destino (mesma contagem do login).
    const sends = (this.store.sends.get(destination) ?? []).filter((t) => now - t < 3_600_000);
    const last = sends.at(-1);
    if (
      sends.length >= cfg.codeMaxSendsPerHour ||
      (last !== undefined && now - last < cfg.codeResendSeconds * 1000)
    ) {
      throw new ApiError(429, 'limite_excedido', {}, { 'Retry-After': String(cfg.codeResendSeconds) });
    }
    sends.push(now);
    this.store.sends.set(destination, sends);
    userHits.push(now);
    this.store.userHits.set(userKey, userHits);
    const code = randomCode();
    const record: VerificationCode = {
      destination,
      purpose: req.purpose,
      userId: user.id,
      codeHash: sha256(code),
      attempts: 0,
      expiresAt: now + cfg.codeTtlSeconds * 1000,
      usedAt: null,
      passwordHash: null,
    };
    // Por (finalidade, usuário, destino): o pedido de outra pessoa não troca este código.
    this.store.codes.set(`${req.purpose}|${user.id}|${destination}`, record);
    this.store.lastCodes.set(destination, code); // SÓ MOCK (outbox)
    if (type === 'email') {
      await this.connectors.email()?.sendCode({ email: destination, code, purpose: 'login' });
    } else {
      await this.connectors
        .sms()
        ?.sendCode({ channel: 'sms', phoneE164: destination, code, locale: 'pt-BR' });
    }
    return { expiresInSeconds: cfg.codeTtlSeconds, resendInSeconds: cfg.codeResendSeconds };
  }

  /** Consome o código do usuário. Síncrono. */
  private consume(userId: string, purpose: 'link' | 'reauth', destination: string, code: string) {
    const key = `${purpose}|${userId}|${destination}`;
    const c = this.store.codes.get(key);
    const now = this.clock();
    if (!c || c.usedAt !== null || c.userId !== userId) throw new ApiError(400, 'codigo_invalido');
    if (c.expiresAt < now) {
      this.store.codes.delete(key);
      throw new ApiError(400, 'codigo_expirado');
    }
    if (c.codeHash !== sha256(code)) {
      c.attempts += 1;
      if (c.attempts >= this.store.config.codeMaxAttempts) this.store.codes.delete(key);
      throw new ApiError(400, 'codigo_invalido');
    }
    this.store.codes.delete(key);
  }

  // ---------- reautenticação ----------
  /**
   * Q-73: a sessão nova vale como prova recente, exceto `aparelho_novo` e
   * `pos_redefinicao`: aí só uma reautenticação por método diferente do usado
   * para entrar e vinculado antes da sessão.
   */
  requireRecent(session: AuthSession) {
    const now = this.clock();
    const windowMs = this.store.config.reauthWindowMinutes * 60_000;
    const strict = session.origin !== 'login';
    if (!strict && now - session.createdAt <= windowMs) return;
    if (session.reauthAt !== null && now - session.reauthAt <= windowMs) {
      if (!strict) return;
      const m = this.store.methods.find((x) => x.id === session.reauthMethodId);
      if (m && m.id !== session.entryMethodId && Date.parse(m.createdAt) < session.createdAt) return;
    }
    throw new ApiError(403, 'reautenticacao_necessaria', {
      ...(strict ? { otherMethodRequired: true, entryMethodId: session.entryMethodId } : {}),
    });
  }

  async reauth(user: AuthUser, session: AuthSession, req: ReauthRequest) {
    const lockKey = `reauth|${user.id}|${session.deviceId}`;
    this.auth.checkLock(lockKey);
    let methodId: string;
    if ('password' in req) {
      const m = this.methodsOf(user.id).find((x) => x.type === 'email' && x.passwordHash);
      const ok = m?.passwordHash ? await verifySecret(req.password, m.passwordHash) : false;
      if (!m || !ok) {
        this.auth.fail(lockKey);
        throw new ApiError(401, 'credenciais_invalidas');
      }
      methodId = m.id;
    } else if ('methodId' in req) {
      const m = this.methodsOf(user.id).find((x) => x.id === req.methodId && x.type !== 'google');
      if (!m) throw new ApiError(404, 'nao_encontrado');
      try {
        this.consume(user.id, 'reauth', m.identifier, req.code);
      } catch (e) {
        this.auth.fail(lockKey);
        throw e;
      }
      methodId = m.id;
    } else {
      // Mock: idToken "mock-google:<email>"; o sub precisa ser um Google desta conta.
      const sub = this.googleSub(req.idToken);
      const m = this.methodsOf(user.id).find((x) => x.type === 'google' && x.identifier === sub);
      if (!m) {
        this.auth.fail(lockKey);
        throw new ApiError(401, 'credenciais_invalidas');
      }
      methodId = m.id;
    }
    this.auth.clearFailures(lockKey);
    session.reauthAt = this.clock();
    session.reauthMethodId = methodId;
    // Q-73: prova por OUTRO método, já vinculado antes da sessão → o aparelho passa a ser confiável.
    const proof = this.store.methods.find((x) => x.id === methodId);
    if (
      session.origin !== 'login' &&
      proof &&
      proof.id !== session.entryMethodId &&
      Date.parse(proof.createdAt) < session.createdAt &&
      !user.trustedDeviceIds.includes(session.deviceId)
    ) {
      user.trustedDeviceIds.push(session.deviceId);
    }
  }

  private googleSub(idToken: string) {
    const m = /^mock-google:(.+)$/.exec(idToken);
    if (!m?.[1] || m[1] === 'erro' || !EMAIL.test(m[1])) throw new ApiError(401, 'credenciais_invalidas');
    return `google-${sha256(normalizeEmail(m[1])).slice(0, 16)}`;
  }

  // ---------- métodos ----------
  list(user: AuthUser) {
    return {
      items: this.methodsOf(user.id).map((m) => ({
        id: m.id,
        type: m.type,
        masked: mask(m),
        verifiedAt: m.verifiedAt,
      })),
    };
  }

  async link(user: AuthUser, session: AuthSession, req: LinkRequest) {
    this.requireRecent(session);
    // Única parte assíncrona (hash da senha) vem ANTES do trecho que checa e grava.
    let passwordHash: string | null = null;
    if (req.type === 'email') {
      const problems = passwordProblems(req.password);
      if (problems.length) throw new ApiError(400, 'validacao', { field: 'password', rules: problems });
      passwordHash = await hashSecret(req.password);
    }
    // ---- síncrono daqui em diante ----
    let type: MethodType;
    let identifier: string;
    if (req.type === 'google') {
      type = 'google';
      identifier = this.googleSub(req.idToken);
    } else {
      type = req.type;
      identifier = req.type === 'email' ? normalizeEmail(req.destination) : req.destination.trim();
      // O código vem antes de qualquer resposta sobre o destino (anti-enumeração).
      this.consume(user.id, 'link', identifier, req.code);
    }
    this.auth.assertNotBlockedIdentifier(type, identifier);
    const taken = this.store.methods.find((m) => m.type === type && m.identifier === identifier);
    if (taken) throw new ApiError(409, 'conflito', { reason: 'em_uso' });
    const previous = this.methodsOf(user.id)
      .filter((m) => m.type !== 'google')
      .map((m) => m.identifier);
    const now = new Date(this.clock()).toISOString();
    const method: LoginMethod = {
      id: `lm_${crypto.randomUUID()}`,
      createdAt: now,
      userId: user.id,
      type,
      identifier,
      passwordHash,
      verifiedAt: now,
      addedVia: 'vinculo',
    };
    this.store.methods.push(method);
    this.notify(user.id, 'metodo_vinculado', previous);
    return { id: method.id, type: method.type, masked: mask(method) };
  }

  unlink(user: AuthUser, session: AuthSession, methodId: string) {
    this.requireRecent(session);
    const mine = this.methodsOf(user.id);
    const target = mine.find((m) => m.id === methodId);
    if (!target) throw new ApiError(404, 'nao_encontrado');
    if (mine.length <= 1) throw new ApiError(409, 'conflito', { reason: 'ultimo_metodo' });
    this.store.methods = this.store.methods.filter((m) => m.id !== methodId);
    // Avisa os que ficam e o removido ("não foi você?"). Concessões de bônus ficam (Q-72).
    const notifyTo = mine.filter((m) => m.type !== 'google').map((m) => m.identifier);
    this.notify(user.id, 'metodo_removido', notifyTo);
  }
}
