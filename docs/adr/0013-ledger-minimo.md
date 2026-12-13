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
- **Contas (`ContaLedger`):** uma por (dono, moeda, tipo). Usuário: tipo `carteira` em `moeda_paga`, `moeda_gratis`, `diamante`, `diamante_bonus`. Sistema: tipo `emissao_promocional` em `moeda_gratis`, contrapartida dos bônus e a **única** que pode ficar negativa, com **teto diário configurável** e alerta a 80% (Q-74). Conta de usuário nunca fica negativa.
- **Transação (`TransacaoLedger`):** tipo (`bonus` agora), `chave_negocio` única e opcional (ex.: `reward:welcome:<userId>`), `referencia_tipo/id` (ex.: `ConcessaoBonus`), descrição, `criado_por` (`sistema` agora), `transacao_original_id` (estorno), criada em. **Imutável.**
- **Lançamentos (`LancamentoLedger`):** inteiros com sinal; a soma por moeda numa transação é **zero**, conferida antes de gravar (senão a transação inteira é recusada).
- **Saldo:** derivado da soma dos lançamentos no mock. No banco real: `saldo_cache` + `versao` na conta, atualizados na mesma transação do banco, com controle de concorrência otimista; o saldo derivado é a auditoria.
- **Idempotência em duas peças:** (a) `RegistroIdempotencia` (usuário, operação, chave do cliente) → hash do pedido + resposta gravada (só respostas definitivas: 2xx e `409 ja_recebido`; 429/5xx não são gravados; no banco real, o registro é reservado como `em_andamento` por INSERT único antes do efeito, e um pedido simultâneo com a mesma chave → `409 conflito` `em_andamento`): a mesma chave com o mesmo pedido devolve a mesma resposta sem novo efeito; com pedido diferente → `409 conflito` (`idempotencia`). Toda operação de valor exige `Idempotency-Key`. (b) `chave_negocio` na transação, definida pelo servidor, impede dois créditos do mesmo fato mesmo com chaves de cliente diferentes. A unicidade do RN-31 (por aparelho, telefone e sujeito verificado) fica na ConcessaoBonus, uma linha por identificador.
- **Concorrência:** um único caminho de escrita, `postTransaction`, síncrono: confere inteiro seguro, contas da mesma moeda, soma zero e saldo de usuário não negativo, e grava tudo de uma vez. O teto diário da emissão promocional também é conferido dentro de `postTransaction`, no mesmo trecho síncrono (dia no fuso do tenant). Elegibilidade e gravação no mesmo trecho sem `await` (no mock); no banco real, restrições únicas + transação.
- **Saldo para o app:** `coins` = total gastável, `freeCoins` = parte grátis, e `balanceVersion` monótono por usuário (descarta evento velho).
- **Estorno:** nova transação com lançamentos invertidos, `transacao_original_id` **único** (no máximo um estorno por transação), motivo e autor (RN-26). Nada é apagado. Estorno que deixaria uma carteira de usuário negativa é recusado (`saldo_insuficiente`) e vai para revisão manual; nunca força saldo negativo.

## Consequências
- A Fase 4 acrescenta tipos de transação e contas (receita, reserva de saque, comissão), sem mudar o modelo.
- `GET /wallet` e `wallet.updated` já saem no formato completo do ECO01 (`coins`, `freeCoins`, `diamonds`, `bonusDiamonds`).
- Testes obrigatórios de dinheiro desde já: soma zero, mesma chave repetida, mesma chave com outro pedido, concorrência, flag desligada, conta suspensa.
- Até haver atestação do aparelho (M-052), reinstalar o app gera aparelho novo: a barreira real do RN-31 é o **telefone** (e o sujeito verificado).
- `docs/DATABASE.md` passa ContaLedger, TransacaoLedger e LancamentoLedger para "em uso no mock" quando o plano 1d for implementado.
