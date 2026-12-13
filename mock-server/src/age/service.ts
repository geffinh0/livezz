import { randomUUID } from 'node:crypto';
import { subjectHmac } from '../auth/crypto.js';
import type { AuthService } from '../auth/service.js';
import type { AuthUser } from '../auth/store.js';
import type { ConnectorRegistry } from '../connectors/registry.js';
import { ApiError } from '../http/errors.js';
import { ageOn, secondsUntilNextDay, todayIn } from '../profile/rules.js';
import type { Hub } from '../realtime/hub.js';
import type { State } from '../state.js';

export type AgeMethod = 'estimativa_facial' | 'documento';
export type AgeSessionStatus = 'pendente' | 'aprovado' | 'reprovado' | 'expirado';
export type AgeReason = 'precisa_documento' | 'divergencia_data' | 'reprovado_provedor';

/** VerificacaoIdade (DATABASE.md). A data do documento nunca é gravada. */
export interface AgeSession {
  id: string;
  userId: string;
  deviceId: string;
  ip: string;
  day: string; // dia no fuso do tenant (limite diário)
  method: AgeMethod;
  providerSessionId: string | null;
  redirectUrl: string | null;
  status: AgeSessionStatus;
  reason: AgeReason | null;
  inReview: boolean;
  estimatedAge: number | null;
  subjectHmac: string | null;
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
}

/** ConfigVerificacaoIdade (Q-67, Q-71, Q-78; editável pelo comprador, ADM19). */
export interface AgeConfig {
  sessionsPerDay: number;
  /** Por IP (CGNAT junta muita gente no mesmo IP). */
  sessionsPerIpPerDay: number;
  sessionValidityMinutes: number;
  minEstimatedAge: number;
}

export interface AgeStore {
  sessions: AgeSession[];
}

export const defaultAgeConfig = (): AgeConfig => ({
  sessionsPerDay: 3,
  sessionsPerIpPerDay: 30,
  sessionValidityMinutes: 30,
  minEstimatedAge: 21,
});
export const createAgeStore = (): AgeStore => ({ sessions: [] });

const ADULT = 18;

/** Verificação forte de idade (ENT09). Resultado só pelo servidor (webhook + getResult). */
export class AgeVerificationService {
  constructor(
    private readonly getState: () => State,
    private readonly auth: AuthService,
    private readonly connectors: ConnectorRegistry,
    private readonly hub: Hub,
    private readonly clock: () => number = Date.now,
  ) {}

  private get state() {
    return this.getState();
  }

  private enabled() {
    return this.state.config.flags.ageVerification === true && this.connectors.ageVerification() !== null;
  }

  /** Marca como expiradas as sessões pendentes vencidas (sessão abandonada, Q-71). */
  private expire(userId: string) {
    const now = this.clock();
    for (const s of this.state.age.sessions) {
      if (s.userId === userId && s.status === 'pendente' && !s.inReview && s.expiresAt < now) {
        s.status = 'expirado';
        s.updatedAt = now;
        const u = this.state.auth.users.get(userId);
        if (u?.ageStatus === 'pendente') u.ageStatus = 'nao_verificada';
        this.hub.emit({ userId }, 'age.verification.updated', { status: 'expirado' });
      }
    }
  }

  private latest(userId: string) {
    return this.state.age.sessions.filter((s) => s.userId === userId).at(-1);
  }

  view(userId: string) {
    this.expire(userId);
    const s = this.latest(userId);
    if (!s) return { status: 'nao_iniciada' as const };
    return {
      status: s.status,
      ...(s.reason ? { reason: s.reason } : {}),
      ...(s.inReview ? { inReview: true } : {}),
      method: s.method,
      updatedAt: new Date(s.updatedAt).toISOString(),
    };
  }

  async start(user: AuthUser, deviceId: string, ip: string, method: AgeMethod) {
    if (!this.enabled()) throw new ApiError(403, 'funcionalidade_desligada');
    this.expire(user.id);
    if (user.ageStatus === 'verificada') throw new ApiError(409, 'conflito', { reason: 'ja_verificada' });
    const mine = this.state.age.sessions.filter((s) => s.userId === user.id);
    if (mine.some((s) => s.inReview)) throw new ApiError(409, 'conflito', { reason: 'em_revisao' });
    const now = this.clock();
    // Sessão pendente é reaproveitada (não custa outra no provedor).
    const open = mine.find((s) => s.status === 'pendente' && !s.inReview && s.expiresAt >= now);
    if (open) {
      // Pedido simultâneo: espera a abertura que já está em andamento (não gasta outra tentativa).
      const pendingStart = this.inFlight.get(open.id);
      if (pendingStart) return pendingStart;
      if (open.providerSessionId) return this.created(open);
    }
    // Limite diário por usuário, aparelho e IP, contado no início (Q-67); dia no fuso do tenant.
    const day = todayIn(this.state.tenant.timezone, new Date(now));
    const cfg = this.state.ageConfig;
    const today = this.state.age.sessions.filter((s) => s.day === day);
    if (
      today.filter((s) => s.userId === user.id).length >= cfg.sessionsPerDay ||
      today.filter((s) => s.deviceId === deviceId).length >= cfg.sessionsPerDay ||
      today.filter((s) => s.ip === ip).length >= cfg.sessionsPerIpPerDay
    ) {
      throw new ApiError(
        429,
        'limite_excedido',
        {},
        {
          'Retry-After': String(secondsUntilNextDay(this.state.tenant.timezone, new Date(now))),
        },
      );
    }
    // Reserva a vaga ANTES de chamar o provedor (sem corrida no limite).
    const session: AgeSession = {
      id: `av_${randomUUID()}`,
      userId: user.id,
      deviceId,
      ip,
      day,
      method,
      providerSessionId: null,
      redirectUrl: null,
      status: 'pendente',
      reason: null,
      inReview: false,
      estimatedAge: null,
      subjectHmac: null,
      createdAt: now,
      expiresAt: now + cfg.sessionValidityMinutes * 60_000,
      updatedAt: now,
    };
    this.state.age.sessions.push(session);
    const opening = this.openAtProvider(session, user, method);
    this.inFlight.set(session.id, opening);
    try {
      return await opening;
    } finally {
      this.inFlight.delete(session.id);
    }
  }

  private readonly inFlight = new Map<string, Promise<ReturnType<AgeVerificationService['created']>>>();

  private async openAtProvider(session: AgeSession, user: AuthUser, method: AgeMethod) {
    const connector = this.connectors.ageVerification();
    let p: { sessionId: string; redirectUrl: string } | null = null;
    try {
      if (connector) p = await connector.startSession({ userId: user.id, method });
    } catch (err) {
      // Só o tipo do erro vai para o log (nunca dados da pessoa).
      console.warn(`[age] provedor falhou ao abrir a sessão: ${(err as Error)?.name ?? 'erro'}`);
    }
    if (!p) {
      // Falha do provedor não gasta a tentativa do dia: desfaz a reserva.
      const i = this.state.age.sessions.indexOf(session);
      if (i >= 0) this.state.age.sessions.splice(i, 1);
      throw connector ? new ApiError(500, 'erro_interno') : new ApiError(403, 'funcionalidade_desligada');
    }
    session.providerSessionId = p.sessionId;
    session.redirectUrl = p.redirectUrl;
    user.ageStatus = 'pendente';
    return this.created(session);
  }

  private created(s: AgeSession) {
    return {
      id: s.id,
      status: s.status,
      expiresAt: new Date(s.expiresAt).toISOString(),
      redirectUrl: s.redirectUrl,
    };
  }

  /** Webhook do provedor: assinatura conferida, resultado buscado com getResult. */
  async webhook(headers: Record<string, string | string[] | undefined>, body: unknown) {
    const connector = this.connectors.ageVerification();
    if (!connector) throw new ApiError(404, 'nao_encontrado');
    const providerSessionId = connector.verifyCallback(headers, body);
    if (!providerSessionId) throw new ApiError(401, 'nao_autenticado');
    const session = this.state.age.sessions.find((s) => s.providerSessionId === providerSessionId);
    if (!session) throw new ApiError(404, 'nao_encontrado');
    const result = await connector.getResult(providerSessionId);
    // ---- síncrono daqui em diante (uso único) ----
    const now = this.clock();
    if (session.status !== 'pendente' || session.inReview) return; // já decidido
    if (session.expiresAt < now) {
      this.expire(session.userId);
      return; // resultado depois de expirar é ignorado
    }
    if (result.status === 'pendente') return;
    const user = this.state.auth.users.get(session.userId);
    if (!user) return;
    const today = todayIn(this.state.tenant.timezone, new Date(now));
    session.estimatedAge = result.estimatedAge;
    session.subjectHmac = result.subjectId ? subjectHmac(result.subjectId) : null;
    session.updatedAt = now;
    const docAge = result.documentBirthDate ? ageOn(result.documentBirthDate, today) : null;
    const decide = (
      status: AgeSessionStatus,
      reason: AgeReason | null,
      userStatus: AuthUser['ageStatus'],
    ) => {
      session.status = status;
      session.reason = reason;
      user.ageStatus = userStatus;
    };
    // 1) Menor (por qualquer sinal) → congela (ENT10).
    if (
      result.adult === false ||
      (result.estimatedAge !== null && result.estimatedAge < ADULT) ||
      (docAge !== null && docAge < ADULT)
    ) {
      decide('reprovado', null, 'menor_bloqueado');
      this.auth.freezeMinor(user, session.deviceId);
    } else if (result.status === 'reprovado') {
      decide('reprovado', 'reprovado_provedor', 'reprovada');
    } else if (
      result.adult !== true ||
      (session.method === 'estimativa_facial' ? result.estimatedAge === null : !result.documentBirthDate)
    ) {
      // Falha fechada: "aprovado" sem sinal de idade do método vai para a revisão da equipe.
      decide('pendente', null, 'pendente');
      session.inReview = true;
    } else if (
      session.method === 'estimativa_facial' &&
      result.estimatedAge !== null &&
      result.estimatedAge < this.state.ageConfig.minEstimatedAge
    ) {
      // 2) Estimativa abaixo da margem (Q-78): precisa de documento.
      decide('reprovado', 'precisa_documento', 'nao_verificada');
    } else if (result.documentBirthDate && user.birthDate && result.documentBirthDate !== user.birthDate) {
      // 3) Data diferente da declarada (Q-70): revisão, sem novas tentativas (Q-75).
      decide('reprovado', 'divergencia_data', 'reprovada');
      session.inReview = true;
    } else if (session.subjectHmac && this.subjectSeenElsewhere(session.subjectHmac, user.id)) {
      // 4) Mesma pessoa já vista em outra conta (inclusive banida/excluída): revisão.
      decide('pendente', null, 'pendente');
      session.inReview = true;
    } else {
      decide('aprovado', null, 'verificada');
      user.verifiedSubjectHmac = session.subjectHmac;
      // RN-31: a pessoa verificada passa a marcar as concessões que esta conta já recebeu.
      if (session.subjectHmac) {
        for (const g of this.state.rewards.grants.filter((x) => x.userId === user.id)) {
          const key = `${g.kind}|sujeito_verificado|${session.subjectHmac}`;
          if (!this.state.rewards.identifiers.has(key)) this.state.rewards.identifiers.set(key, g.id);
        }
      }
    }
    this.hub.emit({ userId: user.id }, 'age.verification.updated', {
      status: session.status,
      ...(session.reason ? { reason: session.reason } : {}),
    });
  }

  private subjectSeenElsewhere(subjectHmac: string, userId: string) {
    for (const u of this.state.auth.users.values())
      if (u.id !== userId && u.verifiedSubjectHmac === subjectHmac) return true;
    return this.state.age.sessions.some((s) => s.userId !== userId && s.subjectHmac === subjectHmac);
  }

  /** SÓ MOCK: a sessão do provedor → declarada (para a página fake montar o desfecho). */
  providerSession(providerSessionId: string) {
    const s = this.state.age.sessions.find((x) => x.providerSessionId === providerSessionId);
    return s ? { session: s, user: this.state.auth.users.get(s.userId) } : null;
  }
}

/** TRA01/portal (ENT09): com a verificação ligada, só quem foi aprovado. */
export function requireAgeVerified(state: State, user: AuthUser) {
  if (state.config.flags.ageVerification !== true) return;
  if (user.ageStatus !== 'verificada') {
    throw new ApiError(403, 'verificacao_idade_necessaria', { status: user.ageStatus });
  }
}
