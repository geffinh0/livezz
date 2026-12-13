import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/http/errors.js';
import { createLedgerStore, Ledger } from '../src/ledger/ledger.js';

// ADR 0013 / RN-26 / .claude/rules/dinheiro.md: soma zero, inteiro, nunca negativo,
// chave de negócio única, estorno único, teto diário, saldo derivado.
function setup() {
  const store = createLedgerStore();
  const ledger = new Ledger(store, () => Date.parse('2026-12-13T12:00:00Z'));
  return { store, ledger };
}

const bonus = (ledger: Ledger, userId: string, amount: number, extra: object = {}) =>
  ledger.postTransaction({
    kind: 'bonus',
    description: 'bônus',
    lines: [
      { accountId: ledger.promoIssuer().id, amount: -amount },
      { accountId: ledger.wallet(userId, 'moeda_gratis').id, amount },
    ],
    ...extra,
  });

describe('ledger mínimo (ADR 0013)', () => {
  it('crédito de bônus: carteira sobe, emissão fica negativa, soma zero', () => {
    const { ledger } = setup();
    bonus(ledger, 'u1', 100);
    expect(ledger.walletOf('u1')).toEqual({
      coins: 100,
      freeCoins: 100,
      diamonds: 0,
      bonusDiamonds: 0,
      balanceVersion: 1,
    });
    expect(ledger.balance(ledger.promoIssuer().id)).toBe(-100);
    expect(ledger.globalSums()).toEqual({ moeda_gratis: 0 });
  });

  it('recusa soma diferente de zero, valor não inteiro e moedas misturadas', () => {
    const { ledger, store } = setup();
    const promo = ledger.promoIssuer().id;
    const w = ledger.wallet('u1', 'moeda_gratis').id;
    expect(() =>
      ledger.postTransaction({
        kind: 'bonus',
        description: 'x',
        lines: [
          { accountId: promo, amount: -10 },
          { accountId: w, amount: 9 },
        ],
      }),
    ).toThrow(/soma/);
    expect(() =>
      ledger.postTransaction({
        kind: 'bonus',
        description: 'x',
        lines: [
          { accountId: promo, amount: -1.5 },
          { accountId: w, amount: 1.5 },
        ],
      }),
    ).toThrow(/inteiro/);
    const paid = ledger.wallet('u1', 'moeda_paga').id;
    expect(() =>
      ledger.postTransaction({
        kind: 'bonus',
        description: 'x',
        lines: [
          { accountId: promo, amount: -10 },
          { accountId: paid, amount: 10 },
        ],
      }),
    ).toThrow(/soma/);
    expect(store.entries).toHaveLength(0); // nada gravado
  });

  it('carteira de usuário nunca fica negativa', () => {
    const { ledger } = setup();
    const w = ledger.wallet('u1', 'moeda_gratis').id;
    const promo = ledger.promoIssuer().id;
    expect(() =>
      ledger.postTransaction({
        kind: 'bonus',
        description: 'x',
        lines: [
          { accountId: w, amount: -5 },
          { accountId: promo, amount: 5 },
        ],
      }),
    ).toThrow(ApiError);
  });

  it('chave de negócio única: segundo crédito do mesmo fato é recusado', () => {
    const { ledger } = setup();
    bonus(ledger, 'u1', 100, { businessKey: 'reward:welcome:u1' });
    expect(() => bonus(ledger, 'u1', 100, { businessKey: 'reward:welcome:u1' })).toThrow(ApiError);
    expect(ledger.walletOf('u1').coins).toBe(100);
  });

  it('conta única por dono, moeda e tipo', () => {
    const { ledger } = setup();
    expect(ledger.wallet('u1', 'moeda_gratis').id).toBe(ledger.wallet('u1', 'moeda_gratis').id);
  });

  it('estorno: só um por transação e nunca deixa carteira negativa', () => {
    const { ledger } = setup();
    const tx = bonus(ledger, 'u1', 100);
    ledger.reverse(tx.id, 'teste', 'admin');
    expect(ledger.walletOf('u1').coins).toBe(0);
    expect(() => ledger.reverse(tx.id, 'de novo', 'admin')).toThrow(ApiError);
    const tx2 = bonus(ledger, 'u2', 50);
    // u2 "gastou" tudo: estorno deixaria negativo → recusado.
    ledger.postTransaction({
      kind: 'bonus',
      description: 'gasto simulado',
      lines: [
        { accountId: ledger.wallet('u2', 'moeda_gratis').id, amount: -50 },
        { accountId: ledger.promoIssuer().id, amount: 50 },
      ],
    });
    expect(() => ledger.reverse(tx2.id, 'teste', 'admin')).toThrow(ApiError);
    expect(ledger.globalSums()).toEqual({ moeda_gratis: 0 });
  });

  it('teto diário da emissão promocional (Q-74)', () => {
    const { ledger } = setup();
    const cap = { day: '2026-12-13', cap: 150 };
    bonus(ledger, 'u1', 100, { promoCap: cap });
    expect(() => bonus(ledger, 'u2', 100, { promoCap: cap })).toThrow(ApiError);
    bonus(ledger, 'u3', 50, { promoCap: cap }); // ainda cabe
    bonus(ledger, 'u4', 100, { promoCap: { day: '2026-12-14', cap: 150 } }); // outro dia
    expect(ledger.walletOf('u2').coins).toBe(0);
  });

  it('alerta a 80% do teto, uma vez por dia (Q-74)', () => {
    const { ledger, store } = setup();
    const cap = { day: '2026-12-13', cap: 100 };
    bonus(ledger, 'u1', 70, { promoCap: cap });
    expect(store.alerts).toHaveLength(0);
    bonus(ledger, 'u2', 10, { promoCap: cap }); // 80/100
    bonus(ledger, 'u3', 10, { promoCap: cap }); // 90/100: não repete
    expect(store.alerts).toEqual([
      expect.objectContaining({ kind: 'teto_bonus_80', day: '2026-12-13', used: 80, cap: 100 }),
    ]);
  });
});

describe('GET /v1/wallet', () => {
  it('exige login e devolve o formato completo (zeros sem movimento)', async () => {
    const { buildApp } = await import('../src/app.js');
    const mock = await buildApp();
    expect((await mock.app.inject({ method: 'GET', url: '/v1/wallet' })).statusCode).toBe(401);
    // Token de sessão real da Ana (fixture, cadastro completo).
    const dev = (
      await mock.app.inject({
        method: 'POST',
        url: '/v1/devices',
        payload: { platform: 'web', appVersion: '0.1.0', locale: 'pt-BR' },
      })
    ).json();
    const login = (
      await mock.app.inject({
        method: 'POST',
        url: '/v1/auth/email/login',
        payload: { email: 'ana@teste.local', password: 'TEST_ONLY_Ana2026', ...dev },
      })
    ).json();
    const w = await mock.app.inject({
      method: 'GET',
      url: '/v1/wallet',
      headers: { authorization: `Bearer ${login.accessToken}` },
    });
    expect(w.json()).toEqual({ coins: 0, freeCoins: 0, diamonds: 0, bonusDiamonds: 0, balanceVersion: 0 });
  });
});
