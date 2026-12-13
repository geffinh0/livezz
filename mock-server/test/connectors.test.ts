import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { FakeAgeVerification } from '../src/connectors/fakes.js';
import { connectorTypes } from '../src/connectors/types.js';

describe('conectores (TRV13)', () => {
  it('todo tipo tem fake ativo que passa no teste de conexão', async () => {
    const { connectors } = await buildApp();
    for (const t of connectorTypes) {
      const c = connectors.get(t);
      expect(c?.type).toBe(t);
      expect(c?.provider).toBe('fake');
      await expect(c?.testConnection()).resolves.toEqual({ ok: true });
    }
  });

  it('sms fake registra o envio no outbox', async () => {
    const { connectors } = await buildApp();
    const r = await connectors.sms()?.sendCode({
      channel: 'whatsapp',
      phoneE164: '+5511900000000',
      code: '123456',
      locale: 'pt-BR',
    });
    expect(r?.delivered).toBe(true);
    expect(connectors.outbox.sms).toEqual([
      { channel: 'whatsapp', phoneE164: '+5511900000000', code: '123456' },
    ]);
  });

  it('verificação de idade fake: pendente até o desfecho; webhook só com assinatura certa', async () => {
    const { connectors } = await buildApp();
    const av = connectors.ageVerification() as FakeAgeVerification;
    const s = await av.startSession({ userId: 'u-ana', method: 'estimativa_facial' });
    expect(s.redirectUrl).toContain(s.sessionId);
    expect((await av.getResult(s.sessionId)).status).toBe('pendente');
    const hook = av.complete(s.sessionId, 'aprovado', null);
    expect(hook).not.toBeNull();
    expect(av.verifyCallback(hook?.headers ?? {}, hook?.body)).toBe(s.sessionId);
    expect(av.verifyCallback({ 'x-age-signature': 'forjada' }, hook?.body)).toBeNull();
    expect(await av.getResult(s.sessionId)).toMatchObject({
      status: 'aprovado',
      adult: true,
      estimatedAge: 30,
    });
    expect((await av.getResult('x')).status).toBe('pendente');
  });

  it('tipo desligado pelo comprador devolve null', async () => {
    const { connectors, state } = await buildApp();
    const i = state.integrations.find((x) => x.type === 'verificacao_idade');
    if (i) i.active = false;
    expect(connectors.ageVerification()).toBeNull();
  });

  it('provedor desconhecido é erro de configuração', async () => {
    const { connectors, state } = await buildApp();
    const i = state.integrations.find((x) => x.type === 'traducao');
    if (i) i.provider = 'inexistente';
    expect(() => connectors.get('traducao')).toThrow(/provedor desconhecido/);
  });
});
