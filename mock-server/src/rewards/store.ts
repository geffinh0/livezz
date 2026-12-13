// ConfigEconomia.bonus e ConcessaoBonus (plano 1d; DATABASE.md). Valores de negócio
// vêm daqui (configuráveis pelo comprador no painel); padrão: tudo desligado.

export interface EconomyConfig {
  version: number;
  bonus: {
    welcome: { active: boolean; coins: number; enabledAt: string | null };
    phone: { active: boolean; coins: number; enabledAt: string | null };
    /** Teto diário de moedas grátis emitidas (Q-74); null = sem teto definido. */
    dailyCapCoins: number | null;
  };
}

export function defaultEconomyConfig(): EconomyConfig {
  return {
    version: 1,
    bonus: {
      welcome: { active: false, coins: 0, enabledAt: null },
      phone: { active: false, coins: 0, enabledAt: null },
      dailyCapCoins: null,
    },
  };
}

export type BonusKind = 'boas_vindas' | 'telefone';
export type IdentifierKind = 'conta' | 'aparelho' | 'telefone' | 'sujeito_verificado';

export interface BonusGrant {
  id: string;
  kind: BonusKind;
  userId: string;
  coins: number;
  configVersion: number;
  transactionId: string;
  createdAt: string;
}

export interface RewardsStore {
  grants: BonusGrant[];
  /** (tipo_bonus|tipo_identificador|valor_hmac) → id da concessão. Único (RN-31). */
  identifiers: Map<string, string>;
}

export function createRewardsStore(): RewardsStore {
  return { grants: [], identifiers: new Map() };
}
