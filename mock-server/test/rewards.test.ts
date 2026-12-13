import { describe, expect, it } from 'vitest';
import { buildApp, type MockServer } from '../src/app.js';
import { Ledger } from '../src/ledger/ledger.js';

// ENT13 (plano 1d): bônus de boas-vindas pelo ledger (ADR 0013, RN-30, RN-31, Q-60, Q-62, Q-74, Q-77).
const devBody = { platform: 'web', appVersion: '0.1.0', locale: 'pt-BR' };

async function device(mock: MockServer) {
  const d = (await mock.app.inject({ method: 'POST', url: '/v1/devices', payload: devBody })).json();
  return { deviceId: d.deviceId as string, deviceSecret: d.deviceSecret as string };
}

function req(
  mock: MockServer,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  token: string,
  payload?: object,
  headers: Record<string, string> = {},
) {
  return mock.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}`, ...headers },
    ...(payload ? { payload } : {}),
  });
}

async function phoneLogin(mock: MockServer, dev: object, phone: string) {
  mock.state.auth.sends.clear();
  mock.state.auth.ipHits.clear();
  await mock.app.inject({
    method: 'POST',
    url: '/v1/auth/code/send',
    payload: { channel: 'sms', destination: phone, purpose: 'login' },
  });
  const code = (
    await mock.app.inject({ method: 'GET', url: `/__mock/outbox?destination=${encodeURIComponent(phone)}` })
  ).json().code;
  return (
    await mock.app.inject({
      method: 'POST',
      url: '/v1/auth/code/verify',
      payload: { destination: phone, code, purpose: 'login', ...dev },
    })
  ).json() as {
    accessToken: string;
    user: { id: string };
  };
}

/** Conta nova por telefone com cadastro completo. */
async function completeAccount(mock: MockServer, phone: string, dev?: object) {
  const d = dev ?? (await device(mock));
  const t = await phoneLogin(mock, d, phone);
  for (const document of ['terms', 'privacy', 'guidelines']) {
    await req(mock, 'POST', '/v1/me/terms/accept', t.accessToken, { document, version: 1 });
  }
  await req(mock, 'PATCH', '/v1/me', t.accessToken, { displayName: 'Pessoa Bônus', birthDate: '1990-01-01' });
  await req(mock, 'POST', '/v1/me/username', t.accessToken, { username: `p${phone.slice(-6)}` });
  await req(mock, 'POST', '/v1/me/interests', t.accessToken, { ids: [] });
  return { ...t, dev: d };
}

const claim = (mock: MockServer, token: string, key: string, kind = 'welcome') =>
  req(mock, 'POST', '/v1/rewards/claim', token, { kind }, { 'idempotency-key': key });

const bonusOn = (mock: MockServer) =>
  mock.app.inject({ method: 'POST', url: '/__mock/scenario/bonus-ligado', payload: {} });

describe('bônus de boas-vindas (ENT13)', () => {
  it('desligado por padrão: oferta nula e resgate recusado', async () => {
    const mock = await buildApp();
    const t = await completeAccount(mock, '+5511966660001');
    expect((await req(mock, 'GET', '/v1/me', t.accessToken)).json().offers).toEqual({
      welcomeBonus: null,
      phoneLinkReward: null,
      phoneOffer: null,
    });
    expect((await claim(mock, t.accessToken, 'chave-0001')).json().error.code).toBe(
      'funcionalidade_desligada',
    );
  });

  it('cadastro completo depois de ligado: oferta e crédito pelo ledger; idempotente', async () => {
    const mock = await buildApp();
    await bonusOn(mock);
    const t = await completeAccount(mock, '+5511966660002');
    const offers = (await req(mock, 'GET', '/v1/me', t.accessToken)).json().offers;
    expect(offers.welcomeBonus).toEqual({ coins: 100 });
    // Conta criada pelo telefone não ganha a recompensa de VINCULAR telefone (ENT14).
    expect(offers.phoneLinkReward).toBeNull();
    expect((await claim(mock, t.accessToken, 'chave-tel-01', 'phone_link')).json().error.details).toEqual({
      reason: 'nao_elegivel',
    });
    const first = await claim(mock, t.accessToken, 'chave-0002');
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      kind: 'welcome',
      coins: 100,
      wallet: { coins: 100, freeCoins: 100 },
    });
    // Mesma chave, mesmo pedido: mesma resposta, sem novo crédito.
    const again = await claim(mock, t.accessToken, 'chave-0002');
    expect(again.json()).toEqual(first.json());
    // Mesma chave, outro pedido: conflito.
    expect((await claim(mock, t.accessToken, 'chave-0002', 'phone_link')).json().error.details).toEqual({
      reason: 'idempotencia',
    });
    // Outra chave: já recebido.
    expect((await claim(mock, t.accessToken, 'chave-0003')).json().error.details).toEqual({
      reason: 'ja_recebido',
    });
    expect((await req(mock, 'GET', '/v1/wallet', t.accessToken)).json().coins).toBe(100);
    expect(new Ledger(mock.state.ledger).globalSums()).toEqual({ moeda_gratis: 0 });
    expect((await req(mock, 'GET', '/v1/me', t.accessToken)).json().offers.welcomeBonus).toBeNull();
  });

  it('N resgates simultâneos com chaves diferentes → um crédito só', async () => {
    const mock = await buildApp();
    await bonusOn(mock);
    const t = await completeAccount(mock, '+5511966660003');
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => claim(mock, t.accessToken, `paralela-${i}xx`)),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect((await req(mock, 'GET', '/v1/wallet', t.accessToken)).json().coins).toBe(100);
  });

  it('RN-31: dois usuários no mesmo aparelho → só o primeiro recebe', async () => {
    const mock = await buildApp();
    await bonusOn(mock);
    const dev = await device(mock);
    const a = await completeAccount(mock, '+5511966660004', dev);
    expect((await claim(mock, a.accessToken, 'chave-a-0001')).statusCode).toBe(200);
    const b = await completeAccount(mock, '+5511966660005', dev);
    const r = await claim(mock, b.accessToken, 'chave-b-0001');
    expect(r.json().error).toMatchObject({ code: 'sem_permissao', details: { reason: 'nao_elegivel' } });
  });

  it('Q-77: conta que completou antes de ligar não recebe; Q-62: sem telefone não recebe', async () => {
    const mock = await buildApp();
    const before = await completeAccount(mock, '+5511966660006');
    const u = mock.state.auth.users.get(before.user.id);
    if (u) u.onboardingCompletedAt = new Date(Date.now() - 60_000).toISOString(); // terminou 1 min antes
    await bonusOn(mock);
    expect((await claim(mock, before.accessToken, 'chave-0006')).json().error.details).toEqual({
      reason: 'nao_elegivel',
    });
    // Conta por e-mail (Carla, sem telefone) com cadastro "completo depois": telefone necessário.
    const carla = mock.state.auth.users.get('u-carla');
    if (carla) carla.onboardingCompletedAt = new Date(Date.now() + 1000).toISOString();
    const dev = await device(mock);
    const login = (
      await mock.app.inject({
        method: 'POST',
        url: '/v1/auth/email/login',
        payload: { email: 'carla@teste.local', password: 'TEST_ONLY_Carla2026', ...dev },
      })
    ).json();
    expect((await claim(mock, login.accessToken, 'chave-0007')).json().error.details).toEqual({
      reason: 'telefone_necessario',
    });
    expect((await req(mock, 'GET', '/v1/me', login.accessToken)).json().offers.phoneOffer).toEqual({
      rewardCoins: 50,
    });
    expect((await req(mock, 'POST', '/v1/me/phone-offer/dismiss', login.accessToken)).statusCode).toBe(204);
    expect((await req(mock, 'GET', '/v1/me', login.accessToken)).json().offers.phoneOffer).toBeNull();
  });

  it('sem Idempotency-Key, cadastro pendente e conta suspensa são recusados', async () => {
    const mock = await buildApp();
    await bonusOn(mock);
    const t = await completeAccount(mock, '+5511966660008');
    expect(
      (await req(mock, 'POST', '/v1/rewards/claim', t.accessToken, { kind: 'welcome' })).json().error.code,
    ).toBe('validacao');
    const pending = await phoneLogin(mock, await device(mock), '+5511966660009');
    for (const document of ['terms', 'privacy', 'guidelines']) {
      await req(mock, 'POST', '/v1/me/terms/accept', pending.accessToken, { document, version: 1 });
    }
    expect((await claim(mock, pending.accessToken, 'chave-0009')).json().error.code).toBe(
      'cadastro_pendente',
    );
    const user = mock.state.auth.users.get(t.user.id);
    if (user) user.accountStatus = 'suspensa';
    expect((await claim(mock, t.accessToken, 'chave-0010')).json().error.code).toBe('conta_suspensa');
    if (user) user.accountStatus = 'banida';
    expect((await claim(mock, t.accessToken, 'chave-0010')).json().error.code).toBe('conta_banida');
  });

  it('teto diário da emissão (Q-74): recusa com "tente mais tarde" e não grava a chave', async () => {
    const mock = await buildApp();
    await bonusOn(mock);
    mock.state.economy.bonus.dailyCapCoins = 150;
    const a = await completeAccount(mock, '+5511966660011');
    expect((await claim(mock, a.accessToken, 'chave-0011')).statusCode).toBe(200);
    const b = await completeAccount(mock, '+5511966660012');
    const capped = await claim(mock, b.accessToken, 'chave-0012');
    expect(capped.statusCode).toBe(429);
    expect(capped.json().error.details).toEqual({ reason: 'teto_bonus' });
    // Teto aumentado: a mesma chave funciona (429 não foi gravado).
    mock.state.economy.bonus.dailyCapCoins = 1000;
    expect((await claim(mock, b.accessToken, 'chave-0012')).statusCode).toBe(200);
  });
});

describe('recompensa por vincular telefone (ENT14, Q-72, Q-79)', () => {
  async function carlaAfterBonus(mock: MockServer) {
    await bonusOn(mock);
    const carla = mock.state.auth.users.get('u-carla');
    if (carla) carla.onboardingCompletedAt = new Date(Date.now() + 1000).toISOString(); // completou depois de ligado
    const dev = await device(mock);
    const s = (
      await mock.app.inject({
        method: 'POST',
        url: '/v1/auth/email/login',
        payload: { email: 'carla@teste.local', password: 'TEST_ONLY_Carla2026', ...dev },
      })
    ).json();
    return { token: s.accessToken as string, dev };
  }
  async function linkPhone(mock: MockServer, token: string, phone: string) {
    mock.state.auth.sends.clear();
    await req(mock, 'POST', '/v1/me/codes', token, { purpose: 'link', type: 'telefone', destination: phone });
    const code = (
      await mock.app.inject({ method: 'GET', url: `/__mock/outbox?destination=${encodeURIComponent(phone)}` })
    ).json().code;
    return req(mock, 'POST', '/v1/me/login-methods', token, { type: 'telefone', destination: phone, code });
  }

  it('e-mail → vincula telefone → as duas ofertas; resgata as duas; não rende de novo', async () => {
    const mock = await buildApp();
    const c = await carlaAfterBonus(mock);
    expect((await linkPhone(mock, c.token, '+5511944440001')).statusCode).toBe(201);
    const offers = (await req(mock, 'GET', '/v1/me', c.token)).json().offers;
    expect(offers).toMatchObject({
      welcomeBonus: { coins: 100 },
      phoneLinkReward: { coins: 50 },
      phoneOffer: null,
    });
    expect((await claim(mock, c.token, 'tel-0001', 'phone_link')).json().coins).toBe(50);
    expect((await claim(mock, c.token, 'boas-0001', 'welcome')).json().coins).toBe(100);
    expect((await req(mock, 'GET', '/v1/wallet', c.token)).json().coins).toBe(150);
    // Desvincula e vincula de novo o mesmo número: não rende (Q-72).
    const phoneId = (await req(mock, 'GET', '/v1/me/login-methods', c.token))
      .json()
      .items.find((m: { type: string }) => m.type === 'telefone').id;
    expect(
      (
        await mock.app.inject({
          method: 'DELETE',
          url: `/v1/me/login-methods/${phoneId}`,
          headers: { authorization: `Bearer ${c.token}` },
        })
      ).statusCode,
    ).toBe(204);
    await linkPhone(mock, c.token, '+5511944440001');
    expect((await req(mock, 'GET', '/v1/me', c.token)).json().offers.phoneLinkReward).toBeNull();
    // A mesma conta com outro número também não rende (uma vez por conta).
    expect((await claim(mock, c.token, 'tel-0002', 'phone_link')).json().error.code).toBe('conflito');
    expect((await req(mock, 'GET', '/v1/wallet', c.token)).json().coins).toBe(150);
    expect(new Ledger(mock.state.ledger).globalSums()).toEqual({ moeda_gratis: 0 });
  });

  it('ENT14: conta criada pelo telefone que vincula outro número não ganha a recompensa', async () => {
    const mock = await buildApp();
    await bonusOn(mock);
    const t = await completeAccount(mock, '+5511966660031');
    mock.state.auth.sessions.forEach((x) => {
      if (x.userId === t.user.id) x.createdAt = Date.now();
    });
    expect((await linkPhone(mock, t.accessToken, '+5511966660032')).statusCode).toBe(201);
    const r = await claim(mock, t.accessToken, 'tel-0031', 'phone_link');
    expect(r.json().error).toMatchObject({ code: 'sem_permissao', details: { reason: 'nao_elegivel' } });
    // Boas-vindas marca OS DOIS números (RN-31): nenhum rende de novo em outra conta.
    expect((await claim(mock, t.accessToken, 'boas-0031')).statusCode).toBe(200);
    const keys = [...mock.state.rewards.identifiers.keys()].filter((k) => k.includes('|telefone|'));
    expect(keys).toHaveLength(2);
  });

  it('Q-72: número desvinculado não rende de novo em outra conta', async () => {
    const mock = await buildApp();
    const c = await carlaAfterBonus(mock);
    await linkPhone(mock, c.token, '+5511944440009');
    expect((await claim(mock, c.token, 'tel-0009', 'phone_link')).statusCode).toBe(200);
    const phoneId = (await req(mock, 'GET', '/v1/me/login-methods', c.token))
      .json()
      .items.find((m: { type: string }) => m.type === 'telefone').id;
    await mock.app.inject({
      method: 'DELETE',
      url: `/v1/me/login-methods/${phoneId}`,
      headers: { authorization: `Bearer ${c.token}` },
    });
    // Ana (outro aparelho), sem telefone, completou depois de ligado e vincula o mesmo número.
    const ana = mock.state.auth.users.get('u-ana');
    if (ana) ana.onboardingCompletedAt = new Date(Date.now() + 1000).toISOString();
    mock.state.auth.methods = mock.state.auth.methods.filter(
      (m) => !(m.userId === 'u-ana' && m.type === 'telefone'),
    );
    const dev = await device(mock);
    const a = (
      await mock.app.inject({
        method: 'POST',
        url: '/v1/auth/email/login',
        payload: { email: 'ana@teste.local', password: 'TEST_ONLY_Ana2026', ...dev },
      })
    ).json().accessToken as string;
    expect((await linkPhone(mock, a, '+5511944440009')).statusCode).toBe(201);
    expect((await req(mock, 'GET', '/v1/me', a)).json().offers.phoneLinkReward).toBeNull();
    const r = await claim(mock, a, 'tel-0010', 'phone_link');
    expect(r.json().error).toMatchObject({ code: 'sem_permissao', details: { reason: 'nao_elegivel' } });
  });
});
