# ADR 0013: Ledger mínimo de dupla entrada (antes da Fase 4)

- Status: proposta
- Data: 2026-12-13

## Contexto
O bônus de boas-vindas (ENT13) e a recompensa por vincular telefone (ENT14) creditam moedas grátis. O usuário decidiu criar o ledger já no plano 1d, só para créditos de bônus, e ampliá-lo na Fase 4 (Q-56). O modelo tem de ser o mesmo que a Fase 4 vai usar (compras, presentes, saques, estornos), senão o dinheiro seria refeito. Regras: RN-26 (soma zero, imutável, correção por lançamento inverso), RN-30 (moedas grátis × pagas, diamantes normais × bônus), RN-31 (bônus uma vez por pessoa), RN-32 (ordem de gasto), `.claude/rules/dinheiro.md`.

## Opções consideradas
1. Saldo como campo do usuário (`saldo += x`): simples, mas sem trilha, sem soma zero e sem idempotência. Viola RN-26.
2. Ledger de dupla entrada completo já agora: correto, mas inclui compra, presente e saque, que não têm tela nem regra decidida.
3. **Ledger de dupla entrada mínimo**: o mesmo modelo da Fase 4 (contas, transações, lançamentos, idempotência, estorno), usando agora só o tipo `bonus` em `moeda_gratis`.

## Decisão
Opção 3.
- **Contas (`ContaLedger`):** uma por (dono, moeda, tipo). Dono `usuario` ou `sistema`. Moedas: `moeda_paga`, `moeda_gratis`, `diamante`, `diamante_bonus`. A conta de sistema **"emissão promocional"** (`moeda_gratis`) é a contrapartida dos bônus e a **única** que pode ficar negativa; toda conta de usuário nunca fica negativa.
- **Transação (`TransacaoLedger`):** tipo (`bonus` agora), `chave_idempotencia` única por usuário + hash do pedido, `referencia_tipo/id` (ex.: `ConcessaoBonus`), descrição, `criado_por` (`sistema` agora), `transacao_original_id` (estorno), criada em. **Imutável.**
- **Lançamentos (`LancamentoLedger`):** inteiros com sinal; a soma por moeda numa transação é **zero**, conferida antes de gravar (senão a transação inteira é recusada).
- **Saldo:** derivado da soma dos lançamentos no mock. No banco real: `saldo_cache` + `versao` na conta, atualizados na mesma transação do banco, com controle de concorrência otimista; o saldo derivado é a auditoria.
- **Idempotência:** toda operação de valor exige `Idempotency-Key`. A mesma chave com o mesmo pedido devolve o mesmo resultado sem novo efeito; com pedido diferente → `409 conflito` (`idempotencia`). Para bônus, além disso, uma **chave determinística do servidor** (`reward:<tipo>:<referência>`) impede dois créditos mesmo com chaves diferentes.
- **Concorrência:** checar elegibilidade e gravar num passo só (no mock, sem `await` no meio; no banco real, restrição única + transação).
- **Estorno:** nova transação com lançamentos invertidos, `transacao_original_id`, motivo e autor (RN-26). Nada é apagado.

## Consequências
- A Fase 4 acrescenta tipos de transação e contas (receita, reserva de saque, comissão), sem mudar o modelo.
- `GET /wallet` e `wallet.updated` já saem no formato completo do ECO01 (`coins`, `freeCoins`, `diamonds`, `bonusDiamonds`).
- Testes obrigatórios de dinheiro desde já: soma zero, mesma chave repetida, mesma chave com outro pedido, concorrência, flag desligada, conta suspensa.
- `docs/DATABASE.md` passa ContaLedger, TransacaoLedger e LancamentoLedger para "em uso no mock" quando o plano 1d for implementado.
