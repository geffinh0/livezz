import { describe, expect, it, vi } from 'vitest';
import { requireAgeVerified } from '../src/age/service.js';
import { subjectHmac } from '../src/auth/crypto.js';
import { buildApp, type MockServer } from '../src/app.js';

// ENT09 (plano 1d): verificação forte de idade (Q-67, Q-70, Q-71, Q-75, Q-78).
const devBody = { platform: 'web', appVersion: '0.1.0', locale: 'pt-BR' };
async function device(mock: MockServer) {
  const d = (await mock.app.inject({ method: 'POST', url: '/v1/devices', payload: devBody })).json();
  return { deviceId: d.deviceId as string, deviceSecret: d.deviceSecret as string };
}
async function login(mock: MockServer, phone: string, dev?: object) {
  mock.state.auth.sends.clear();
  mock.state.auth.ipHits.clear();
  const d = dev ?? (await device(mock));
  await mock.app.inject({
    method: 'POST',
    url: '/v1/auth/code/send',
    payload: { channel: 'sms', destination: phone, purpose: 'login' },
  });
  const code = (
    await mock.app.inject({ method: 'GET', url: `/__mock/outbox?destination=${encodeURIComponent(phone)}` })
  ).json().code as string;
  const t = (
    await mock.app.inject({
      method: 'POST',
      url: '/v1/auth/code/verify',
      payload: { destination: phone, code, purpose: 'login', ...d },
    })
  ).json();
  const token = t.accessToken as string;
  for (const document of ['terms', 'privacy', 'guidelines']) {
    await mock.app.inject({
      method: 'POST',
      url: '/v1/me/terms/accept',
      headers: { authorization: `Bearer ${token}` },
      payload: { document, version: 1 },
    });
  }
  await mock.app.inject({
    method: 'PATCH',
    url: '/v1/me',
    headers: { authorization: `Bearer ${token}` },
    payload: { displayName: 'Pessoa', birthDate: '1990-01-01' },
  });
  return { token, userId: t.user.id as string, dev: d };
}
const start = (mock: MockServer, token: string, method = 'estimativa_facial') =>
  mock.app.inject({
    method: 'POST',
    url: '/v1/me/age-verification',
    headers: { authorization: `Bearer ${token}` },
    payload: { method },
  });
const view = async (mock: MockServer, token: string) =>
  (
    await mock.app.inject({
      method: 'GET',
      url: '/v1/me/age-verification',
      headers: { authorization: `Bearer ${token}` },
    })
  ).json();
const providerId = (redirectUrl: string) => redirectUrl.split('/').at(-1) ?? '';
async function finish(mock: MockServer, redirectUrl: string, result: string) {
  return mock.app.inject({
    method: 'POST',
    url: `/__mock/age/${providerId(redirectUrl)}/complete`,
    payload: { result },
  });
}
const user = (mock: MockServer, id: string) => {
  const u = mock.state.auth.users.get(id);
  if (!u) throw new Error('usuário sumiu');
  return u;
};

describe('verificação de idade (ENT09)', () => {
  it('aprovado pelo webhook assinado: status, usuário verificado e evento', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610001');
    const s = await start(mock, a.token);
    expect(s.statusCode).toBe(201);
    expect(s.json()).toMatchObject({ status: 'pendente' });
    expect(user(mock, a.userId).ageStatus).toBe('pendente');
    const emit = vi.spyOn(mock.hub, 'emit');
    expect((await finish(mock, s.json().redirectUrl, 'aprovado')).statusCode).toBe(204);
    expect(await view(mock, a.token)).toMatchObject({ status: 'aprovado', method: 'estimativa_facial' });
    expect(user(mock, a.userId).ageStatus).toBe('verificada');
    expect(emit).toHaveBeenCalledWith({ userId: a.userId }, 'age.verification.updated', {
      status: 'aprovado',
    });
    // Já verificada: não abre outra sessão.
    expect((await start(mock, a.token)).json().error.details.reason).toBe('ja_verificada');
  });

  it('webhook sem assinatura válida é recusado (401) e não muda nada', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610002');
    const s = (await start(mock, a.token)).json();
    const r = await mock.app.inject({
      method: 'POST',
      url: '/v1/webhooks/age/fake',
      headers: { 'x-age-signature': 'falsa' },
      payload: { sessionId: providerId(s.redirectUrl) },
    });
    expect(r.statusCode).toBe(401);
    expect((await view(mock, a.token)).status).toBe('pendente');
  });

  it('sessão pendente é reaproveitada; abandonada expira e libera nova tentativa', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610003');
    const first = (await start(mock, a.token)).json();
    const again = (await start(mock, a.token)).json();
    expect(again.id).toBe(first.id);
    const sess = mock.state.age.sessions.find((x) => x.id === first.id);
    if (sess) sess.expiresAt = Date.now() - 1;
    expect((await view(mock, a.token)).status).toBe('expirado');
    expect(user(mock, a.userId).ageStatus).toBe('nao_verificada');
    // Resultado que chega depois de expirar é ignorado.
    await finish(mock, first.redirectUrl, 'aprovado');
    expect(user(mock, a.userId).ageStatus).toBe('nao_verificada');
    const next = (await start(mock, a.token)).json();
    expect(next.id).not.toBe(first.id);
  });

  it('expiração avisa por evento; falha do provedor não gasta tentativa', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610018');
    const first = (await start(mock, a.token)).json();
    const emit = vi.spyOn(mock.hub, 'emit');
    const sess = mock.state.age.sessions.find((x) => x.id === first.id);
    if (sess) sess.expiresAt = Date.now() - 1;
    await view(mock, a.token);
    expect(emit).toHaveBeenCalledWith({ userId: a.userId }, 'age.verification.updated', {
      status: 'expirado',
    });
    const connector = mock.connectors.ageVerification();
    if (!connector) throw new Error('sem conector');
    const spy = vi.spyOn(connector, 'startSession').mockRejectedValue(new Error('provedor fora'));
    const before = mock.state.age.sessions.length;
    expect((await start(mock, a.token)).statusCode).toBe(500);
    expect(mock.state.age.sessions.length).toBe(before);
    spy.mockRestore();
    expect((await start(mock, a.token)).statusCode).toBe(201);
  });

  it('falha fechada: "aprovado" sem sinal de idade vai para revisão', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610019');
    const s1 = (await start(mock, a.token)).json();
    const connector = mock.connectors.ageVerification();
    if (!connector) throw new Error('sem conector');
    await finish(mock, s1.redirectUrl, 'aprovado');
    // Reabre como outra conta para o caso sem sinal.
    const b = await login(mock, '+5511966610020');
    const s2 = (await start(mock, b.token)).json();
    const spy = vi.spyOn(connector, 'getResult').mockResolvedValue({
      status: 'aprovado',
      adult: null,
      estimatedAge: null,
      documentBirthDate: null,
      subjectId: `pessoa-${b.userId}`,
    });
    await finish(mock, s2.redirectUrl, 'aprovado');
    spy.mockRestore();
    expect(await view(mock, b.token)).toMatchObject({ status: 'pendente', inReview: true });
    expect(user(mock, b.userId).ageStatus).not.toBe('verificada');
  });

  it('dois inícios ao mesmo tempo abrem uma sessão só e gastam uma tentativa', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610021');
    const [r1, r2] = await Promise.all([start(mock, a.token), start(mock, a.token)]);
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    expect(r1.json().id).toBe(r2.json().id);
    expect(mock.state.age.sessions.filter((x) => x.userId === a.userId)).toHaveLength(1);
  });

  it('limite diário por usuário e por aparelho (3) e por IP (×10)', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610004');
    for (let i = 0; i < 3; i++) {
      const s = (await start(mock, a.token)).json();
      const sess = mock.state.age.sessions.find((x) => x.id === s.id);
      if (sess) sess.expiresAt = Date.now() - 1;
    }
    const blocked = await start(mock, a.token);
    expect(blocked.statusCode).toBe(429);
    // Até a virada do dia no fuso do tenant.
    const retry = Number(blocked.headers['retry-after']);
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(86_400);
    // Outra conta no mesmo aparelho também esbarra no limite do aparelho.
    const b = await login(mock, '+5511966610005', a.dev);
    expect((await start(mock, b.token)).statusCode).toBe(429);
    // IP: com 30 sessões do mesmo IP no dia, uma conta nova num aparelho novo é barrada.
    const c = await login(mock, '+5511966610006');
    const base = mock.state.age.sessions[0];
    if (!base) throw new Error('sem sessão');
    for (let i = 0; i < 27; i++)
      mock.state.age.sessions.push({ ...base, id: `av_x${i}`, userId: 'outro', deviceId: 'outro' });
    expect((await start(mock, c.token)).statusCode).toBe(429);
  });

  it('menor pela verificação congela a conta (ENT10) e derruba as sessões', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610007');
    const s = (await start(mock, a.token)).json();
    await finish(mock, s.redirectUrl, 'menor');
    const u = user(mock, a.userId);
    expect(u.ageStatus).toBe('menor_bloqueado');
    expect(u.accountStatus).toBe('congelada');
    const me = await mock.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { authorization: `Bearer ${a.token}` },
    });
    expect(me.statusCode).toBe(403);
    expect(me.json().error.code).toBe('menor_de_idade');
    expect(
      [...mock.state.auth.sessions.values()].filter((x) => x.userId === a.userId && !x.revokedAt),
    ).toHaveLength(0);
  });

  it('estimativa abaixo de 21 pede documento; documento aprovado verifica', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610008');
    const s = (await start(mock, a.token)).json();
    await finish(mock, s.redirectUrl, 'estimativa_baixa');
    expect(await view(mock, a.token)).toMatchObject({ status: 'reprovado', reason: 'precisa_documento' });
    const d = (await start(mock, a.token, 'documento')).json();
    await finish(mock, d.redirectUrl, 'aprovado');
    expect(user(mock, a.userId).ageStatus).toBe('verificada');
  });

  it('reprovado pelo provedor traz o motivo e permite tentar de novo', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610009');
    const s = (await start(mock, a.token)).json();
    await finish(mock, s.redirectUrl, 'reprovado');
    expect(await view(mock, a.token)).toMatchObject({ status: 'reprovado', reason: 'reprovado_provedor' });
    expect((await start(mock, a.token)).statusCode).toBe(201);
  });

  it('data do documento diferente da declarada vai para revisão e bloqueia novas tentativas (Q-75)', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610010');
    const s = (await start(mock, a.token, 'documento')).json();
    await finish(mock, s.redirectUrl, 'divergente');
    expect(await view(mock, a.token)).toMatchObject({
      status: 'reprovado',
      reason: 'divergencia_data',
      inReview: true,
    });
    const r = await start(mock, a.token);
    expect(r.statusCode).toBe(409);
    expect(r.json().error.details.reason).toBe('em_revisao');
  });

  it('mesma pessoa já vista em outra conta vai para revisão', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610011');
    const c = await login(mock, '+5511966610013');
    // O fake devolve o sujeito "pessoa-<userId>"; A já foi verificada como a pessoa de C.
    user(mock, a.userId).ageStatus = 'verificada';
    user(mock, a.userId).verifiedSubjectHmac = subjectHmac(`pessoa-${c.userId}`);
    const sc = (await start(mock, c.token)).json();
    await finish(mock, sc.redirectUrl, 'aprovado');
    expect(await view(mock, c.token)).toMatchObject({ status: 'pendente', inReview: true });
    expect(user(mock, c.userId).ageStatus).toBe('pendente');
    expect(user(mock, c.userId).verifiedSubjectHmac ?? null).toBeNull();
  });

  it('cada um só vê a própria verificação; flag desligada → 403', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610014');
    const b = await login(mock, '+5511966610015');
    await start(mock, a.token);
    expect((await view(mock, b.token)).status).toBe('nao_iniciada');
    mock.state.config.flags.ageVerification = false;
    const r = await start(mock, b.token);
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('funcionalidade_desligada');
  });

  it('requireAgeVerified só exige com a flag ligada', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610016');
    const u = user(mock, a.userId);
    expect(() => requireAgeVerified(mock.state, u)).toThrow();
    mock.state.config.flags.ageVerification = false;
    expect(() => requireAgeVerified(mock.state, u)).not.toThrow();
  });

  it('página fake do provedor e desfecho inválido', async () => {
    const mock = await buildApp();
    const a = await login(mock, '+5511966610017');
    const s = (await start(mock, a.token)).json();
    const page = await mock.app.inject({ method: 'GET', url: `/__mock/age/${providerId(s.redirectUrl)}` });
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('aprovado');
    // Como a página chama: só a query, sem corpo.
    const viaPage = await mock.app.inject({
      method: 'POST',
      url: `/__mock/age/${providerId(s.redirectUrl)}/complete?result=aprovado`,
    });
    expect(viaPage.statusCode).toBe(204);
    expect(user(mock, a.userId).ageStatus).toBe('verificada');
    expect((await finish(mock, s.redirectUrl, 'qualquer')).statusCode).toBe(400);
    expect((await finish(mock, 'x/naoexiste', 'aprovado')).statusCode).toBe(404);
  });
});
