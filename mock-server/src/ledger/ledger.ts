import { randomUUID } from 'node:crypto';
import { ApiError } from '../http/errors.js';

// Ledger de dupla entrada mínimo (ADR 0013, RN-26, RN-30). Mesmo modelo da Fase 4.
// Regra de ouro: TODA escrita passa por `postTransaction`, que é síncrona (sem await):
// conferências e gravação acontecem num passo só, sem corrida.

export type Currency = 'moeda_paga' | 'moeda_gratis' | 'diamante' | 'diamante_bonus';
export type AccountKind = 'carteira' | 'emissao_promocional';
export type OwnerKind = 'usuario' | 'sistema';
export type TxKind = 'bonus';

export interface LedgerAccount {
  id: string;
  ownerKind: OwnerKind;
  ownerId: string | null;
  currency: Currency;
  kind: AccountKind;
  /** Só a emissão promocional pode ficar negativa (ADR 0013). */
  mayGoNegative: boolean;
}

export interface LedgerEntry {
  id: string;
  transactionId: string;
  accountId: string;
  amount: number; // inteiro com sinal
  createdAt: string;
}

export interface LedgerTransaction {
  id: string;
  kind: TxKind;
  businessKey: string | null; // chave_negocio (única)
  referenceType: string | null;
  referenceId: string | null;
  description: string;
  createdBy: 'sistema' | string;
  originalTransactionId: string | null; // estorno (único)
  reason: string | null;
  createdAt: string;
}

/** RegistroIdempotencia: só respostas definitivas (ADR 0013). */
export interface IdempotencyRecord {
  userId: string;
  operation: string;
  key: string;
  requestHash: string;
  status: number;
  body: unknown;
  createdAt: number;
}

export interface LedgerStore {
  accounts: Map<string, LedgerAccount>;
  accountIndex: Map<string, string>; // dono|moeda|tipo → id (único)
  transactions: Map<string, LedgerTransaction>;
  entries: LedgerEntry[];
  businessKeys: Set<string>;
  reversedOriginals: Set<string>;
  idempotency: Map<string, IdempotencyRecord>; // usuario|operacao|chave
  balanceVersion: Map<string, number>; // usuario → versão monótona
  /** Emissão promocional por dia (fuso do tenant): dia → moedas emitidas. */
  promoIssuedByDay: Map<string, number>;
  /** AlertaOperacional (Q-74): para a equipe do comprador (painel ADM, depois). */
  alerts: { kind: 'teto_bonus_80'; day: string; used: number; cap: number; createdAt: string }[];
}

export function createLedgerStore(): LedgerStore {
  return {
    accounts: new Map(),
    accountIndex: new Map(),
    transactions: new Map(),
    entries: [],
    businessKeys: new Set(),
    reversedOriginals: new Set(),
    idempotency: new Map(),
    balanceVersion: new Map(),
    promoIssuedByDay: new Map(),
    alerts: [],
  };
}

export interface PostInput {
  kind: TxKind;
  businessKey?: string;
  referenceType?: string;
  referenceId?: string;
  description: string;
  createdBy?: string;
  originalTransactionId?: string;
  reason?: string;
  lines: Array<{ accountId: string; amount: number }>;
  /** Teto diário da emissão promocional (Q-74): conferido aqui, no mesmo passo. */
  /** `retryAfterSeconds`: até a virada do dia no fuso do tenant. */
  promoCap?: { day: string; cap: number | null; retryAfterSeconds?: number };
}

export interface Wallet {
  coins: number;
  freeCoins: number;
  diamonds: number;
  bonusDiamonds: number;
  balanceVersion: number;
}

export class Ledger {
  constructor(
    private readonly store: LedgerStore,
    private readonly clock: () => number = Date.now,
  ) {}

  /** Conta única por (dono, moeda, tipo). Cria se não existir. */
  account(
    ownerKind: OwnerKind,
    ownerId: string | null,
    currency: Currency,
    kind: AccountKind,
  ): LedgerAccount {
    const key = `${ownerKind}|${ownerId ?? '-'}|${currency}|${kind}`;
    const existing = this.store.accountIndex.get(key);
    if (existing) {
      const a = this.store.accounts.get(existing);
      if (a) return a;
    }
    const a: LedgerAccount = {
      id: `acc_${randomUUID()}`,
      ownerKind,
      ownerId,
      currency,
      kind,
      mayGoNegative: kind === 'emissao_promocional',
    };
    this.store.accounts.set(a.id, a);
    this.store.accountIndex.set(key, a.id);
    return a;
  }

  wallet(userId: string, currency: Currency) {
    return this.account('usuario', userId, currency, 'carteira');
  }

  promoIssuer() {
    return this.account('sistema', null, 'moeda_gratis', 'emissao_promocional');
  }

  balance(accountId: string): number {
    let total = 0;
    for (const e of this.store.entries) if (e.accountId === accountId) total += e.amount;
    return total;
  }

  hasBusinessKey(key: string) {
    return this.store.businessKeys.has(key);
  }

  /**
   * Único caminho de escrita. Síncrono: confere tudo e grava de uma vez.
   * Lança ApiError e não grava nada se qualquer regra falhar.
   */
  postTransaction(input: PostInput): LedgerTransaction {
    if (input.lines.length < 2) throw new Error('transação precisa de ao menos 2 lançamentos');
    // Cada lançamento junto da sua conta.
    const rows = input.lines.map((l) => {
      const account = this.store.accounts.get(l.accountId);
      if (!account) throw new Error(`conta inexistente: ${l.accountId}`);
      if (!Number.isSafeInteger(l.amount) || l.amount === 0)
        throw new Error('valor precisa ser inteiro não nulo');
      return { account, amount: l.amount };
    });
    const accounts = rows.map((r) => r.account);
    // Soma zero por moeda (RN-26).
    const sums = new Map<Currency, number>();
    for (const r of rows) sums.set(r.account.currency, (sums.get(r.account.currency) ?? 0) + r.amount);
    for (const [c, sum] of sums) if (sum !== 0) throw new Error(`soma diferente de zero em ${c}`);
    if (input.businessKey && this.store.businessKeys.has(input.businessKey)) {
      throw new ApiError(409, 'conflito', { reason: 'ja_recebido' });
    }
    if (input.originalTransactionId && this.store.reversedOriginals.has(input.originalTransactionId)) {
      throw new ApiError(409, 'conflito', { reason: 'ja_estornada' });
    }
    // Conta de usuário nunca fica negativa.
    for (const r of rows) {
      if (!r.account.mayGoNegative && this.balance(r.account.id) + r.amount < 0) {
        throw new ApiError(409, 'saldo_insuficiente');
      }
    }
    // Teto diário da emissão promocional (Q-74).
    let promoIssued = 0;
    for (const r of rows) {
      if (r.account.kind === 'emissao_promocional' && r.amount < 0) promoIssued += -r.amount;
    }
    if (input.promoCap && input.promoCap.cap !== null && promoIssued > 0) {
      const used = this.store.promoIssuedByDay.get(input.promoCap.day) ?? 0;
      if (used + promoIssued > input.promoCap.cap) {
        throw new ApiError(
          429,
          'limite_excedido',
          { reason: 'teto_bonus' },
          { 'Retry-After': String(input.promoCap.retryAfterSeconds ?? 3600) },
        );
      }
    }

    const now = new Date(this.clock()).toISOString();
    const tx: LedgerTransaction = {
      id: `tx_${randomUUID()}`,
      kind: input.kind,
      businessKey: input.businessKey ?? null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      description: input.description,
      createdBy: input.createdBy ?? 'sistema',
      originalTransactionId: input.originalTransactionId ?? null,
      reason: input.reason ?? null,
      createdAt: now,
    };
    this.store.transactions.set(tx.id, tx);
    for (const l of input.lines) {
      this.store.entries.push({
        id: `ent_${randomUUID()}`,
        transactionId: tx.id,
        accountId: l.accountId,
        amount: l.amount,
        createdAt: now,
      });
    }
    if (tx.businessKey) this.store.businessKeys.add(tx.businessKey);
    if (tx.originalTransactionId) this.store.reversedOriginals.add(tx.originalTransactionId);
    if (input.promoCap && promoIssued > 0) {
      const day = input.promoCap.day;
      const before = this.store.promoIssuedByDay.get(day) ?? 0;
      const after = before + promoIssued;
      this.store.promoIssuedByDay.set(day, after);
      // Alerta uma vez por dia ao cruzar 80% do teto (Q-74).
      const cap = input.promoCap.cap;
      if (cap !== null && cap > 0 && before * 5 < cap * 4 && after * 5 >= cap * 4) {
        this.store.alerts.push({ kind: 'teto_bonus_80', day, used: after, cap, createdAt: now });
      }
    }
    for (const a of accounts) {
      if (a.ownerKind === 'usuario' && a.ownerId) {
        this.store.balanceVersion.set(a.ownerId, (this.store.balanceVersion.get(a.ownerId) ?? 0) + 1);
      }
    }
    return tx;
  }

  /** Estorno: lançamentos invertidos, no máximo um por transação (ADR 0013). */
  reverse(originalId: string, reason: string, createdBy: string): LedgerTransaction {
    const original = this.store.transactions.get(originalId);
    if (!original) throw new ApiError(404, 'nao_encontrado');
    const lines = this.store.entries
      .filter((e) => e.transactionId === originalId)
      .map((e) => ({ accountId: e.accountId, amount: -e.amount }));
    return this.postTransaction({
      kind: original.kind,
      description: `estorno de ${originalId}`,
      originalTransactionId: originalId,
      reason,
      createdBy,
      lines,
    });
  }

  /** GET /wallet: `coins` = total gastável (pagas + grátis); `freeCoins` = parte grátis. */
  walletOf(userId: string): Wallet {
    const paid = this.balance(this.wallet(userId, 'moeda_paga').id);
    const free = this.balance(this.wallet(userId, 'moeda_gratis').id);
    return {
      coins: paid + free,
      freeCoins: free,
      diamonds: this.balance(this.wallet(userId, 'diamante').id),
      bonusDiamonds: this.balance(this.wallet(userId, 'diamante_bonus').id),
      balanceVersion: this.store.balanceVersion.get(userId) ?? 0,
    };
  }

  /** Soma de todos os lançamentos por moeda: sempre zero (auditoria). */
  globalSums(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of this.store.entries) {
      const c = this.store.accounts.get(e.accountId)?.currency ?? '?';
      out[c] = (out[c] ?? 0) + e.amount;
    }
    return out;
  }

  // ---------- idempotência ----------
  idempotent(userId: string, operation: string, key: string) {
    const id = `${userId}|${operation}|${key}`;
    return {
      get: () => this.store.idempotency.get(id),
      save: (requestHash: string, status: number, body: unknown) => {
        this.store.idempotency.set(id, {
          userId,
          operation,
          key,
          requestHash,
          status,
          body,
          createdAt: this.clock(),
        });
      },
    };
  }
}
