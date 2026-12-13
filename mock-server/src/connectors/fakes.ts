import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  AgeVerificationConnector,
  AgeProviderResult,
  AnyConnector,
  BaseConnector,
  ConnectorType,
  EmailConnector,
  SmsWhatsappConnector,
} from './types.js';

/** Registro de mensagens "enviadas" pelo fake de SMS, para os testes e cenários lerem o código. */
export interface FakeOutbox {
  sms: Array<{ channel: 'sms' | 'whatsapp'; phoneE164: string; code: string }>;
  email: Array<{ email: string; code?: string; kind?: string }>;
}

export function fakeEmail(outbox: FakeOutbox): EmailConnector {
  return {
    type: 'email',
    provider: 'fake',
    testConnection: async () => ({ ok: true }),
    sendCode: async ({ email, code }) => {
      outbox.email.push({ email, code });
      return { delivered: true };
    },
    sendNotice: async ({ email, kind }) => {
      outbox.email.push({ email, kind });
      return { delivered: true };
    },
  };
}

export function fakeSms(outbox: FakeOutbox): SmsWhatsappConnector {
  return {
    type: 'sms_whatsapp',
    provider: 'fake',
    testConnection: async () => ({ ok: true }),
    sendCode: async ({ channel, phoneE164, code }) => {
      outbox.sms.push({ channel, phoneE164, code });
      return { delivered: true, providerMessageId: randomUUID() };
    },
  };
}

/** Desfecho escolhido na página fake do provedor (SÓ MOCK). */
export type FakeAgeOutcome = 'aprovado' | 'reprovado' | 'menor' | 'divergente' | 'estimativa_baixa';

/** Fake do provedor de idade: página própria + webhook assinado (mesmo caminho do real). */
export interface FakeAgeVerification extends AgeVerificationConnector {
  /** SÓ MOCK: registra o desfecho e devolve o corpo + cabeçalhos do webhook assinado. */
  complete(
    sessionId: string,
    outcome: FakeAgeOutcome,
    declaredBirthDate: string | null,
  ): { body: { sessionId: string }; headers: Record<string, string> } | null;
}

export function fakeAgeVerification(): FakeAgeVerification {
  // Segredo do webhook: do ambiente ou aleatório no boot (nunca no repositório).
  const secret = process.env.MOCK_AGE_WEBHOOK_SECRET ?? randomUUID();
  const sign = (body: unknown) => createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex');
  const sessions = new Map<string, { method: string; result: AgeProviderResult }>();
  const pending: AgeProviderResult = {
    status: 'pendente',
    adult: null,
    estimatedAge: null,
    documentBirthDate: null,
    subjectId: null,
  };
  return {
    type: 'verificacao_idade',
    provider: 'fake',
    testConnection: async () => ({ ok: true }),
    startSession: async ({ userId, method }) => {
      const sessionId = randomUUID();
      sessions.set(sessionId, { method, result: { ...pending, subjectId: `pessoa-${userId}` } });
      return { sessionId, redirectUrl: `http://localhost:3000/__mock/age/${sessionId}` };
    },
    verifyCallback: (headers, body) => {
      const sig = headers['x-age-signature'];
      // O conector real assina o corpo CRU; o fake reserializa (só aceita o próprio formato).
      const expected = Buffer.from(sign(body));
      if (typeof sig !== 'string' || sig.length !== expected.length) return null;
      if (!timingSafeEqual(Buffer.from(sig), expected)) return null;
      const id = (body as { sessionId?: unknown })?.sessionId;
      return typeof id === 'string' ? id : null;
    },
    getResult: async (id) => sessions.get(id)?.result ?? pending,
    complete: (sessionId, outcome, declared) => {
      const s = sessions.get(sessionId);
      if (!s) return null;
      const facial = s.method === 'estimativa_facial';
      const subjectId = s.result.subjectId;
      const adultDoc = declared ?? '1990-01-01';
      const results: Record<FakeAgeOutcome, AgeProviderResult> = {
        aprovado: {
          status: 'aprovado',
          adult: true,
          estimatedAge: facial ? 30 : null,
          documentBirthDate: facial ? null : adultDoc,
          subjectId,
        },
        reprovado: {
          status: 'reprovado',
          adult: null,
          estimatedAge: null,
          documentBirthDate: null,
          subjectId,
        },
        menor: {
          status: 'aprovado',
          adult: false,
          estimatedAge: facial ? 15 : null,
          documentBirthDate: facial ? null : '2011-05-10',
          subjectId,
        },
        divergente: {
          status: 'aprovado',
          adult: true,
          estimatedAge: null,
          documentBirthDate: '1985-02-03',
          subjectId,
        },
        estimativa_baixa: {
          status: 'aprovado',
          adult: true,
          estimatedAge: 19,
          documentBirthDate: null,
          subjectId,
        },
      };
      s.result = results[outcome];
      const body = { sessionId };
      return { body, headers: { 'x-age-signature': sign(body) } };
    },
  };
}

export function fakeBase(type: ConnectorType): BaseConnector {
  return { type, provider: 'fake', testConnection: async () => ({ ok: true }) };
}

export function fakeFor(type: ConnectorType, outbox: FakeOutbox): AnyConnector {
  if (type === 'sms_whatsapp') return fakeSms(outbox);
  if (type === 'verificacao_idade') return fakeAgeVerification();
  if (type === 'email') return fakeEmail(outbox);
  return fakeBase(type);
}
