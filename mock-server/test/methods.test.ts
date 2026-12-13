import { describe, expect, it } from 'vitest';
import { buildApp, type MockServer } from '../src/app.js';

// ENT15 (plano 1d): contas vinculadas e reautenticação recente (Q-73).
const devBody = { platform: 'web', appVersion: '0.1.0', locale: 'pt-BR' };
async function device(mock: MockServer) {
  const d = (await mock.app.inject({ method: 'POST', url: '/v1/devices', payload: devBody })).json();
  return { deviceId: d.deviceId as string, deviceSecret: d.deviceSecret as string };
}
function req(
  mock: MockServer,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) {
  return mock.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  });
}
const outbox = async (mock: MockServer, dest: string) =>
  (
    await mock.app.inject({ method: 'GET', url: `/__mock/outbox?destination=${encodeURIComponent(dest)}` })
  ).json().code as string;

async function phoneLogin(mock: MockServer, phone: string, dev?: object) {
  mock.state.auth.sends.clear();
  mock.state.auth.ipHits.clear();
  const d = dev ?? (await device(mock));
  await mock.app.inject({
    method: 'POST',
    url: '/v1/auth/code/send',
    payload: { channel: 'sms', destination: phone, purpose: 'login' },
  });
  const code = await outbox(mock, phone);
  const t = (
    await mock.app.inject({
      method: 'POST',
      url: '/v1/auth/code/verify',
      payload: { destination: phone, code, purpose: 'login', ...d },
    })
  ).json();
  return { token: t.accessToken as string, userId: t.user.id as string, dev: d };
}
async function emailLogin(mock: MockServer, email: string, password: string, dev?: object) {
  const d = dev ?? (await device(mock));
  const t = (
    await mock.app.inject({ method: 'POST', url: '/v1/auth/email/login', payload: { email, password, ...d } })
  ).json();
  return { token: t.accessToken as string, userId: t.user.id as string, dev: d };
}
/** Conta nova por telefone com cadastro completo. */
async function newAccount(mock: MockServer, phone: string) {
  const s = await phoneLogin(mock, phone);
  for (const document of ['terms', 'privacy', 'guidelines']) {
    await req(mock, 'POST', '/v1/me/terms/accept', s.token, { document, version: 1 });
  }
  await mock.app.inject({
    method: 'PATCH',
    url: '/v1/me',
    headers: { authorization: `Bearer ${s.token}` },
    payload: { displayName: 'Pessoa', birthDate: '1990-01-01' },
  });
  await req(mock, 'POST', '/v1/me/username', s.token, { username: `m${phone.slice(-6)}` });
  await req(mock, 'POST', '/v1/me/interests', s.token, { ids: [] });
  return s;
}
const sessionOf = (mock: MockServer, userId: string) =>
  [...mock.state.auth.sessions.values()].filter((x) => x.userId === userId && !x.revokedAt).at(-1);
const age = (mock: MockServer, userId: string, minutes: number) => {
  const s = sessionOf(mock, userId);
  if (s) s.createdAt -= minutes * 60_000;
};
async function linkEmail(mock: MockServer, token: string, email: string, password = 'Vinculo2026x') {
  mock.state.auth.sends.clear();
  await req(mock, 'POST', '/v1/me/codes', token, { purpose: 'link', type: 'email', destination: email });
  const code = await outbox(mock, email);
  return req(mock, 'POST', '/v1/me/login-methods', token, {
    type: 'email',
    destination: email,
    code,
    password,
  });
}

describe('contas vinculadas (ENT15)', () => {
  it('lista mascarada; vincular e-mail com código e senha; aviso ao método antigo', async () => {
    const mock = await buildApp();
    const a = await newAccount(mock, '+5511955540001');
    const r = await linkEmail(mock, a.token, 'novo@teste.local');
    expect(r.statusCode).toBe(201);
    const list = (await req(mock, 'GET', '/v1/me/login-methods', a.token)).json().items;
    expect(list.map((m: { type: string }) => m.type).sort()).toEqual(['email', 'telefone']);
    expect(JSON.stringify(list)).not.toContain('5511955540001');
    expect(JSON.stringify(list)).not.toContain('novo@teste.local');
    expect(
      mock.state.auth.notices.some(
        (n) => n.kind === 'metodo_vinculado' && n.destination === '+5511955540001',
      ),
    ).toBe(true);
  });

  it('código de vínculo é preso a quem pediu: o pedido de outra pessoa não troca o código', async () => {
    const mock = await buildApp();
    const a = await newAccount(mock, '+5511955540002');
    const b = await newAccount(mock, '+5511955540003');
    await req(mock, 'POST', '/v1/me/codes', a.token, {
      purpose: 'link',
      type: 'email',
      destination: 'x@teste.local',
    });
    const codeA = await outbox(mock, 'x@teste.local');
    mock.state.auth.sends.clear();
    await req(mock, 'POST', '/v1/me/codes', b.token, {
      purpose: 'link',
      type: 'email',
      destination: 'x@teste.local',
    });
    const r = await req(mock, 'POST', '/v1/me/login-methods', a.token, {
      type: 'email',
      destination: 'x@teste.local',
      code: codeA,
      password: 'Vinculo2026x',
    });
    expect(r.statusCode).toBe(201);
  });

  it('"já é de outra conta" só depois do código; identificador de conta congelada também', async () => {
    const mock = await buildApp();
    const a = await newAccount(mock, '+5511955540004');
    // Telefone da Ana (fixture): pedir código responde igual.
    const send = await req(mock, 'POST', '/v1/me/codes', a.token, {
      purpose: 'link',
      type: 'telefone',
      destination: '+5511900000001',
    });
    expect(send.statusCode).toBe(200);
    const wrong = await req(mock, 'POST', '/v1/me/login-methods', a.token, {
      type: 'telefone',
      destination: '+5511900000001',
      code: '000000',
    });
    expect(wrong.json().error.code).toBe('codigo_invalido');
    mock.state.auth.sends.clear();
    await req(mock, 'POST', '/v1/me/codes', a.token, {
      purpose: 'link',
      type: 'telefone',
      destination: '+5511900000001',
    });
    const right = await req(mock, 'POST', '/v1/me/login-methods', a.token, {
      type: 'telefone',
      destination: '+5511900000001',
      code: await outbox(mock, '+5511900000001'),
    });
    expect(right.json().error).toMatchObject({ code: 'conflito', details: { reason: 'em_uso' } });
  });

  it('não remove o último método; dois pedidos ao mesmo tempo deixam pelo menos um', async () => {
    const mock = await buildApp();
    const a = await newAccount(mock, '+5511955540005');
    const only = (await req(mock, 'GET', '/v1/me/login-methods', a.token)).json().items[0].id;
    expect((await req(mock, 'DELETE', `/v1/me/login-methods/${only}`, a.token)).json().error.details).toEqual(
      { reason: 'ultimo_metodo' },
    );
    await linkEmail(mock, a.token, 'dois@teste.local');
    const ids = (await req(mock, 'GET', '/v1/me/login-methods', a.token))
      .json()
      .items.map((m: { id: string }) => m.id);
    const results = await Promise.all(
      ids.map((id: string) => req(mock, 'DELETE', `/v1/me/login-methods/${id}`, a.token)),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([204, 409]);
    expect((await req(mock, 'GET', '/v1/me/login-methods', a.token)).json().items).toHaveLength(1);
    // Método de outra pessoa → 404.
    const b = await newAccount(mock, '+5511955540006');
    expect((await req(mock, 'DELETE', `/v1/me/login-methods/${ids[0]}`, b.token)).statusCode).toBe(404);
  });

  it('fora da janela exige reautenticação; senha errada conta tentativa; certa libera', async () => {
    const mock = await buildApp();
    const ana = await emailLogin(mock, 'ana@teste.local', 'TEST_ONLY_Ana2026');
    age(mock, ana.userId, 10);
    const r = await linkEmail(mock, ana.token, 'outro@teste.local');
    expect(r.json().error.code).toBe('reautenticacao_necessaria');
    expect(
      (await req(mock, 'POST', '/v1/me/reauth', ana.token, { password: 'errada' })).json().error.code,
    ).toBe('credenciais_invalidas');
    expect(
      (await req(mock, 'POST', '/v1/me/reauth', ana.token, { password: 'TEST_ONLY_Ana2026' })).statusCode,
    ).toBe(204);
    expect((await linkEmail(mock, ana.token, 'outro@teste.local')).statusCode).toBe(201);
  });

  it('reautenticação por senha tem limite de tentativas', async () => {
    const mock = await buildApp();
    const ana = await emailLogin(mock, 'ana@teste.local', 'TEST_ONLY_Ana2026');
    const codes: number[] = [];
    for (let i = 0; i < 7; i++)
      codes.push(
        (await req(mock, 'POST', '/v1/me/reauth', ana.token, { password: `errada${i}` })).statusCode,
      );
    expect(codes).toContain(429);
  });

  it('código de reautenticação vai para o destino gravado do método (nunca do cliente)', async () => {
    const mock = await buildApp();
    const ana = await emailLogin(mock, 'ana@teste.local', 'TEST_ONLY_Ana2026');
    const phone = (await req(mock, 'GET', '/v1/me/login-methods', ana.token))
      .json()
      .items.find((m: { type: string }) => m.type === 'telefone');
    mock.state.auth.lastCodes.clear();
    expect(
      (await req(mock, 'POST', '/v1/me/codes', ana.token, { purpose: 'reauth', methodId: phone.id }))
        .statusCode,
    ).toBe(200);
    const code = await outbox(mock, '+5511900000001');
    expect(code).toMatch(/^\d{6}$/);
    expect(
      (await req(mock, 'POST', '/v1/me/reauth', ana.token, { methodId: phone.id, code })).statusCode,
    ).toBe(204);
    const carla = await emailLogin(mock, 'carla@teste.local', 'TEST_ONLY_Carla2026');
    expect(
      (await req(mock, 'POST', '/v1/me/codes', carla.token, { purpose: 'reauth', methodId: phone.id }))
        .statusCode,
    ).toBe(404);
  });

  it('Q-73: em aparelho novo, a idade da sessão não vale e a prova precisa ser por outro método, vinculado antes', async () => {
    const mock = await buildApp();
    await emailLogin(mock, 'ana@teste.local', 'TEST_ONLY_Ana2026'); // aparelho conhecido
    // Invasor com SMS roubado entra por um aparelho novo.
    const thief = await phoneLogin(mock, '+5511900000001');
    expect(sessionOf(mock, thief.userId)?.origin).toBe('aparelho_novo');
    // Vincular o próprio e-mail logo de cara: barrado.
    const link = await linkEmail(mock, thief.token, 'invasor@teste.local');
    expect(link.json().error).toMatchObject({
      code: 'reautenticacao_necessaria',
      details: { otherMethodRequired: true },
    });
    // Reautenticar pelo próprio telefone (método de entrada) não basta para remover o e-mail.
    const methods = (await req(mock, 'GET', '/v1/me/login-methods', thief.token)).json().items;
    const phone = methods.find((m: { type: string }) => m.type === 'telefone');
    const email = methods.find((m: { type: string }) => m.type === 'email');
    mock.state.auth.sends.clear();
    await req(mock, 'POST', '/v1/me/codes', thief.token, { purpose: 'reauth', methodId: phone.id });
    await req(mock, 'POST', '/v1/me/reauth', thief.token, {
      methodId: phone.id,
      code: await outbox(mock, '+5511900000001'),
    });
    expect(
      (await req(mock, 'DELETE', `/v1/me/login-methods/${email.id}`, thief.token)).json().error.code,
    ).toBe('reautenticacao_necessaria');
    // O dono, provando pela senha (método diferente e anterior), consegue.
    expect(
      (await req(mock, 'POST', '/v1/me/reauth', thief.token, { password: 'TEST_ONLY_Ana2026' })).statusCode,
    ).toBe(204);
    expect((await req(mock, 'DELETE', `/v1/me/login-methods/${phone.id}`, thief.token)).statusCode).toBe(204);
    // O removido recebe aviso ("não foi você?").
    expect(
      mock.state.auth.notices.some((n) => n.kind === 'metodo_removido' && n.destination === '+5511900000001'),
    ).toBe(true);
  });

  it('logo após redefinir a senha a sessão também é estrita', async () => {
    const mock = await buildApp();
    await mock.app.inject({
      method: 'POST',
      url: '/v1/auth/code/send',
      payload: { channel: 'email', destination: 'ana@teste.local', purpose: 'reset' },
    });
    const code = await outbox(mock, 'ana@teste.local');
    await mock.app.inject({
      method: 'POST',
      url: '/v1/auth/password/reset',
      payload: { email: 'ana@teste.local', code, newPassword: 'Nova2026senha' },
    });
    const s = await emailLogin(mock, 'ana@teste.local', 'Nova2026senha');
    expect(sessionOf(mock, s.userId)?.origin).toBe('pos_redefinicao');
    expect((await linkEmail(mock, s.token, 'pos@teste.local')).json().error.code).toBe(
      'reautenticacao_necessaria',
    );
    // Entrar de novo NÃO limpa a exigência (revisão de segurança 1d).
    const again = await emailLogin(mock, 'ana@teste.local', 'Nova2026senha', s.dev);
    expect(sessionOf(mock, again.userId)?.origin).toBe('pos_redefinicao');
    mock.state.auth.sessions.forEach((x) => {
      if (x.userId === again.userId && !x.revokedAt) x.createdAt -= 60 * 60_000;
    });
    expect((await linkEmail(mock, again.token, 'pos2@teste.local')).json().error.code).toBe(
      'reautenticacao_necessaria',
    );
  });

  it('Q-73: em aparelho novo, entrar duas vezes continua estrito até provar por outro método', async () => {
    const mock = await buildApp();
    await emailLogin(mock, 'ana@teste.local', 'TEST_ONLY_Ana2026'); // aparelho do dono
    const first = await phoneLogin(mock, '+5511900000001');
    const second = await phoneLogin(mock, '+5511900000001', first.dev);
    expect(sessionOf(mock, second.userId)?.origin).toBe('aparelho_novo');
    // Prova pela senha (outro método, anterior): o aparelho passa a ser confiável.
    await req(mock, 'POST', '/v1/me/reauth', second.token, { password: 'TEST_ONLY_Ana2026' });
    const third = await phoneLogin(mock, '+5511900000001', first.dev);
    expect(sessionOf(mock, third.userId)?.origin).toBe('login');
  });
});
