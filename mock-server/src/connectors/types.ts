// Conectores de provedores (ADR 0007, TRV13). O comprador escolhe o provedor no painel (ADM19);
// o app nunca fala com provedores que exigem segredo. Aqui só as interfaces + fakes do mock.

export const connectorTypes = [
  'pagamento_loja_alternativa',
  'pagamento_web',
  'repasse_saque',
  'sms_whatsapp',
  'email',
  'verificacao_idade',
  'traducao',
  'moderacao_midia',
  'antibot',
  'push',
  'analytics',
] as const;
export type ConnectorType = (typeof connectorTypes)[number];

/** Comum a todos: o painel usa para "testar conexão". */
export interface BaseConnector {
  readonly type: ConnectorType;
  readonly provider: string;
  testConnection(): Promise<{ ok: boolean; message?: string }>;
}

// Contrato detalhado só onde a Fase 1 já vai usar (revisão do arquiteto, item 6).
// Os demais ganham métodos quando a feature dona chegar.

/** sms_whatsapp (ENT04, RN-02). O código é gerado pelo servidor; o conector só entrega. */
export interface SmsWhatsappConnector extends BaseConnector {
  readonly type: 'sms_whatsapp';
  sendCode(input: {
    channel: 'sms' | 'whatsapp';
    phoneE164: string;
    code: string;
    locale: 'pt-BR' | 'en';
  }): Promise<{ delivered: boolean; providerMessageId?: string }>;
}

/** Resultado bruto do provedor (vocabulário único, docs/API.md "Plano 1d"). */
export interface AgeProviderResult {
  status: 'pendente' | 'aprovado' | 'reprovado';
  adult: boolean | null;
  estimatedAge: number | null;
  /** Só em memória, para comparar com a data declarada; nunca gravada. */
  documentBirthDate: string | null;
  /** Identificador estável da pessoa no provedor (vira HMAC para o RN-31). */
  subjectId: string | null;
}

/**
 * verificacao_idade (ENT09, RN-01). O provedor avisa pelo webhook; o servidor
 * confere a assinatura e busca o resultado com `getResult` (não confia no corpo).
 */
export interface AgeVerificationConnector extends BaseConnector {
  readonly type: 'verificacao_idade';
  startSession(input: {
    userId: string;
    method: 'estimativa_facial' | 'documento';
  }): Promise<{ sessionId: string; redirectUrl: string }>;
  /** Confere a assinatura do webhook e devolve a sessão do provedor; null = inválido. */
  verifyCallback(headers: Record<string, string | string[] | undefined>, body: unknown): string | null;
  getResult(sessionId: string): Promise<AgeProviderResult>;
}

/** email (ENT05, ENT07): e-mail transacional (códigos, avisos). */
export interface EmailConnector extends BaseConnector {
  readonly type: 'email';
  sendCode(input: {
    email: string;
    code: string;
    purpose: 'login' | 'signup' | 'reset';
  }): Promise<{ delivered: boolean }>;
  sendNotice(input: {
    email: string;
    kind: 'ja_tem_conta' | 'novo_aparelho' | 'sessao_revogada';
  }): Promise<{ delivered: boolean }>;
}

export type AnyConnector = BaseConnector | SmsWhatsappConnector | AgeVerificationConnector | EmailConnector;
