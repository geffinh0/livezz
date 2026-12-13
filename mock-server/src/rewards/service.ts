import { randomUUID } from 'node:crypto';
import { hmac, sha256 } from '../auth/crypto.js';
import type { AuthSession, AuthUser } from '../auth/store.js';
import { ApiError } from '../http/errors.js';
import { Ledger } from '../ledger/ledger.js';
import { secondsUntilNextDay, todayIn } from '../profile/rules.js';
import type { Hub } from '../realtime/hub.js';
import type { State } from '../state.js';
import type { BonusKind, IdentifierKind } from './store.js';

export type ClaimKind = 'welcome' | 'phone_link';
const bonusKindOf: Record<ClaimKind, BonusKind> = { welcome: 'boas_vindas', phone_link: 'telefone' };
const reasonOf: Record<ClaimKind, string> = {
  welcome: 'bonus_boas_vindas',
  phone_link: 'recompensa_telefone',
};

/**
 * Bônus de boas-vindas (ENT13) e recompensa por vincular telefone (ENT14).
 * O servidor decide tudo no resgate (nunca pelo que estava na oferta).
 * RN-31: uma concessão por identificador (conta, aparelho, telefone, sujeito
 * verificado), com HMAC, nunca apagada (Q-69, Q-72, Q-76).
 */
export class RewardsService {
  constructor(
    private readonly getState: () => State,
    private readonly hub: Hub,
    private readonly clock: () => number = Date.now,
  ) {}

  private get state() {
    return this.getState();
  }

  /** Telefone verificado da conta, em E.164 (o mock já guarda normalizado). */
  phoneOf(userId: string): string | null {
    return (
      this.state.auth.methods.find((m) => m.userId === userId && m.type === 'telefone' && m.verifiedAt)
        ?.identifier ?? null
    );
  }

  /** Todos os telefones verificados da conta (RN-31 marca cada um). */
  private phonesOf(userId: string) {
    return this.state.auth.methods.filter(
      (m) => m.userId === userId && m.type === 'telefone' && m.verifiedAt,
    );
  }

  /** ENT14: só conta de e-mail/Google que VINCULOU telefone (nenhum telefone de cadastro). */
  private linkedPhoneOnly(userId: string) {
    const phones = this.phonesOf(userId);
    return phones.length > 0 && phones.every((m) => m.addedVia === 'vinculo');
  }

  private identifiers(user: AuthUser, deviceId: string): Array<[IdentifierKind, string]> {
    const ids: Array<[IdentifierKind, string]> = [
      ['conta', hmac(`conta:${user.id}`)],
      ['aparelho', hmac(`aparelho:${deviceId}`)],
    ];
    for (const p of this.phonesOf(user.id)) ids.push(['telefone', hmac(`telefone:${p.identifier}`)]);
    if (user.verifiedSubjectHmac) ids.push(['sujeito_verificado', user.verifiedSubjectHmac]);
    return ids;
  }

  private key(kind: ClaimKind, idKind: IdentifierKind, value: string) {
    return `${bonusKindOf[kind]}|${idKind}|${value}`;
  }

  /** Erro se não puder resgatar agora; senão o valor vigente. Síncrono. */
  private check(kind: ClaimKind, user: AuthUser, deviceId: string): number {
    const cfg = kind === 'welcome' ? this.state.economy.bonus.welcome : this.state.economy.bonus.phone;
    if (!cfg.active || cfg.coins <= 0) throw new ApiError(403, 'funcionalidade_desligada');
    if (kind === 'welcome') {
      // Q-77: só quem completou o cadastro depois de o bônus ser ligado.
      const done = user.onboardingCompletedAt;
      if (!done || !cfg.enabledAt || done < cfg.enabledAt) {
        throw new ApiError(403, 'sem_permissao', { reason: 'nao_elegivel' });
      }
    }
    // Q-62: boas-vindas só com telefone.
    if (!this.phoneOf(user.id)) throw new ApiError(403, 'sem_permissao', { reason: 'telefone_necessario' });
    // ENT14: a recompensa é por VINCULAR um telefone a uma conta de e-mail/Google
    // (não para quem criou a conta pelo telefone).
    if (kind === 'phone_link' && !this.linkedPhoneOnly(user.id)) {
      throw new ApiError(403, 'sem_permissao', { reason: 'nao_elegivel' });
    }
    if (new Ledger(this.state.ledger).hasBusinessKey(this.businessKey(kind, user))) {
      throw new ApiError(409, 'conflito', { reason: 'ja_recebido' });
    }
    // RN-31: o mesmo aparelho, telefone ou pessoa já recebeu (em qualquer conta).
    for (const [idKind, value] of this.identifiers(user, deviceId)) {
      if (this.state.rewards.identifiers.has(this.key(kind, idKind, value))) {
        throw new ApiError(403, 'sem_permissao', { reason: 'nao_elegivel' });
      }
    }
    return cfg.coins;
  }

  private businessKey(kind: ClaimKind, user: AuthUser) {
    return kind === 'welcome' ? `reward:welcome:${user.id}` : `reward:phone:${user.id}`;
  }

  /** Para `GET /me.offers` (informativo; o resgate decide de novo). */
  offers(user: AuthUser, session: AuthSession) {
    const value = (kind: ClaimKind) => {
      try {
        return { coins: this.check(kind, user, session.deviceId) };
      } catch (e) {
        if (e instanceof ApiError) return null; // não elegível agora
        throw e;
      }
    };
    const viaPhone = this.state.auth.methods.some((m) => m.userId === user.id && m.type === 'telefone');
    const { welcome, phone } = this.state.economy.bonus;
    return {
      welcomeBonus: value('welcome'),
      phoneLinkReward: value('phone_link'),
      // ENT14: oferecer vincular telefone a quem entrou por e-mail/Google, uma vez,
      // quando há recompensa ou bônus ligado; com o valor vigente da recompensa.
      phoneOffer:
        !viaPhone && user.phoneOfferSeenAt === null && (welcome.active || phone.active)
          ? { rewardCoins: phone.active && phone.coins > 0 ? phone.coins : null }
          : null,
    };
  }

  /**
   * Resgate: elegibilidade + ledger + concessão num passo só (sem await).
   * Idempotência pela chave do cliente fica na rota.
   */
  claim(kind: ClaimKind, user: AuthUser, session: AuthSession) {
    const coins = this.check(kind, user, session.deviceId);
    const ledger = new Ledger(this.state.ledger, this.clock);
    const grantId = `grant_${randomUUID()}`;
    const tx = ledger.postTransaction({
      kind: 'bonus',
      businessKey: this.businessKey(kind, user),
      referenceType: 'ConcessaoBonus',
      referenceId: grantId,
      description: reasonOf[kind],
      lines: [
        { accountId: ledger.promoIssuer().id, amount: -coins },
        { accountId: ledger.wallet(user.id, 'moeda_gratis').id, amount: coins },
      ],
      promoCap: {
        day: todayIn(this.state.tenant.timezone, new Date(this.clock())),
        cap: this.state.economy.bonus.dailyCapCoins,
        retryAfterSeconds: secondsUntilNextDay(this.state.tenant.timezone, new Date(this.clock())),
      },
    });
    this.state.rewards.grants.push({
      id: grantId,
      kind: bonusKindOf[kind],
      userId: user.id,
      coins,
      configVersion: this.state.economy.version,
      transactionId: tx.id,
      createdAt: tx.createdAt,
    });
    for (const [idKind, value] of this.identifiers(user, session.deviceId)) {
      this.state.rewards.identifiers.set(this.key(kind, idKind, value), grantId);
    }
    const wallet = ledger.walletOf(user.id);
    this.hub.emit({ userId: user.id }, 'wallet.updated', {
      ...wallet,
      reason: reasonOf[kind],
      transactionId: tx.id,
    });
    return { kind, coins, transactionId: tx.id, wallet };
  }

  /** Hash do pedido para a idempotência. */
  static requestHash(body: unknown) {
    return sha256(JSON.stringify(body));
  }
}
