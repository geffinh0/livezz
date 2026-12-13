# Plano 1d — Ledger mínimo, bônus, telefone com recompensa, contas vinculadas e verificação forte de idade

Itens: **ENT13, ENT14, ENT15, ENT09** + **ADR 0013 (ledger mínimo)**.
Decisões: Q-56, Q-57, Q-60, Q-61, Q-62, Q-67, Q-69, Q-70, Q-71, Q-72 (`docs/QUESTOES-ABERTAS.md`). Base: rascunho `2026-11-21-fase-1d-ledger-bonus-e-verificacao.md` (revisões de arquitetura e segurança do plano 1c).

## Como cada critério será atendido

### Ledger mínimo (ADR 0013) — base do ENT13 e do ENT14
- `ContaLedger` por (dono, moeda, tipo); `TransacaoLedger` com `chave_idempotencia` única **por usuário** e hash do pedido; `LancamentoLedger` imutável; **soma zero por moeda** em toda transação (RN-26).
- Moedas: `moeda_paga`, `moeda_gratis`, `diamante`, `diamante_bonus` (RN-30). Neste plano só se movimenta `moeda_gratis` (tipo `bonus`).
- Contrapartida: conta de sistema **"emissão promocional"** em `moeda_gratis`, a única que pode ficar negativa.
- Saldo **derivado** da soma dos lançamentos (no mock); a ADR registra o `saldo_cache` + `versao` para o banco real.
- Estorno = nova transação com `transacao_original_id`, motivo e autor (RN-26) — modelado, sem uso neste plano.
- `GET /wallet` e `wallet.updated` já no formato completo de ECO01 (`coins`, `freeCoins`, `diamonds`, `bonusDiamonds`), para o app não mudar na Fase 4.

### ENT13 Bônus de boas-vindas
- Valor e liga/desliga em `ConfigEconomia.bonus.boas_vindas` (padrão desligado, Q-60); cenário `/__mock/scenario/bonus-ligado` liga com valores de teste.
- Elegibilidade (servidor): cadastro completo, idade não bloqueada, conta ativa, **com telefone** (Q-62), e nenhuma `ConcessaoBonus` de boas-vindas para o mesmo aparelho, telefone (HMAC) ou sujeito de verificação (RN-31; Q-69: sobrevive à exclusão).
- `GET /me` traz `offers` (o que o servidor decidiu); o app mostra o overlay com o valor e o botão "Resgatar" → `POST /rewards/claim { kind: "welcome" }` + `Idempotency-Key`; chave determinística do servidor (`reward:welcome:<userId>`) impede dois créditos mesmo com chaves diferentes.

### ENT14 Vincular telefone com recompensa
- Oferecido uma vez, depois do cadastro, a quem entrou por e-mail/Google, **quando a recompensa ou o bônus estiver ligado**; "Agora não" grava `oferta_telefone_vista_em`.
- Vincular usa o mesmo fluxo do ENT15; a recompensa vem por `POST /rewards/claim { kind: "phone_link" }` (uma vez por número, RN-31; Q-72: desvincular não estorna e o número nunca mais rende).

### ENT15 Contas vinculadas
- Perfil → Configurações → "Contas vinculadas": lista (telefone e e-mail mascarados, Google), vincular telefone (código), e-mail (código + senha) e Google (conta de teste), desvincular com confirmação.
- **Reautenticação recente** (≤ 5 min): a sessão nova conta como recente; depois disso, `POST /me/reauth` com a senha ou com código enviado a um método já vinculado. Sem ela → `401 reautenticacao_necessaria` e o app pede a prova.
- Código de vínculo: `purpose: "link"`, autenticado e amarrado ao usuário; o conflito ("já é de outra conta") só aparece **depois** do código validado (anti-enumeração).
- Último método: `409 conflito` (`ultimo_metodo`), checado de forma atômica. Aviso (AvisoConta) a todos os métodos antigos ao vincular ou desvincular.

### ENT09 Verificação forte de idade (conector fake, Q-57)
- Perfil → "Verificação de idade" (até o TRA01 existir). Escolhe o método (estimativa facial ou documento) → `POST /me/age-verification` → abre a página do provedor (WebView; no web de teste, o endereço).
- Estados: pendente → aprovado | reprovado | expirado (sessão abandonada em 30 min, Q-71). Resultado **só pelo servidor** (callback do provedor; no mock `/__mock/age/{id}/complete`), evento `age.verification.updated` e `GET /me/age-verification` ao voltar ao app.
- Menor detectado → congela a conta (ENT10). Data do documento diferente da declarada → reprovado com motivo `divergencia_data`, para revisão (Q-70).
- 3 sessões por dia, configurável (Q-67) → `429 limite_excedido`. Flag `ageVerification` desligada → rota `403 funcionalidade_desligada` e o app esconde o fluxo.
- "Reprovado não transmite nem saca": regra `requireAgeVerified` no servidor, pronta para TRA01 e para o portal (testada agora).

## Contratos (escritos como `proposto` antes do código)
- `GET /wallet`, `POST /rewards/claim`, `POST /me/phone-offer/dismiss`, `GET /me` (`offers`), `POST /me/reauth`, `GET|POST|DELETE /me/login-methods`, `POST /auth/code/send` (`link`, `reauth`, autenticados), `POST|GET /me/age-verification`.
- Eventos: `wallet.updated`, `age.verification.updated`.
- Erros: `reautenticacao_necessaria` (novo); reusar `conflito` (`ja_recebido`, `ultimo_metodo`, `idempotencia`, `ja_verificada`), `sem_permissao` (`telefone_necessario`), `limite_excedido`, `funcionalidade_desligada`.
- Mock-only: cenário `bonus-ligado`; `GET /__mock/age/{id}` (página fake) e `POST /__mock/age/{id}/complete { result: "aprovado"|"reprovado"|"menor"|"divergente" }`.

## Dados
- Ledger: ContaLedger, TransacaoLedger, LancamentoLedger (em uso no mock) + chave de idempotência por usuário.
- Novas: **ConcessaoBonus**, **ReautenticacaoRecente** (na Sessao: `reautenticada_em`).
- Alteradas: ConfigEconomia.bonus, MetodoLogin (`id`, `criado_em`), Usuario (`oferta_telefone_vista_em`), VerificacaoIdade (em uso no mock; `expira_em`, `motivo`, `sujeito_hmac`), AvisoConta (`metodo_vinculado`, `metodo_removido`).

## Mudanças por camada
- **mock-server:** `ledger/` (núcleo + idempotência), `rewards/`, `methods/` (vínculo e reautenticação), `age/` (verificação), conector fake de idade alinhado; cenários; testes de contrato.
- **app:** `features/wallet` (só dados neste plano), `features/rewards` (overlay ENT13, oferta ENT14), `features/account` (Contas vinculadas + reautenticação), `features/age_verification`.
- **design system:** `AppRadioGroup` e `AppSuggestionChips` (M-061) se as telas novas precisarem.

## Riscos
- **Dinheiro:** primeira movimentação de valor → ADR 0013, `revisor-seguranca`, testes obrigatórios de `.claude/rules/dinheiro.md`.
- **Sequestro de conta:** vincular/desvincular só com reautenticação recente; avisos aos métodos antigos.
- **Menores:** verificação só pelo servidor; menor detectado congela; divergência vai para revisão.
- **Custo:** cada sessão no provedor real custa → limite diário.
- **Jurídico:** Q-41 segue aberta.

## Testes
- Contrato (mock): soma zero, saldo derivado, mesma chave repetida, mesma chave com corpo diferente, N resgates concorrentes com chaves diferentes → um crédito, flag desligada, conta suspensa/sancionada, sem telefone, RN-31 por aparelho/telefone/verificação, desvincular e vincular de novo não rende; reautenticação; último método concorrente; conflito só depois do código; verificação: limite diário, expiração, menor → ENT10, divergência, flag desligada, sessão de outro usuário → 404.
- Unitários e widget de cada tela nova (pt/en, fonte 2x, erro, sem conexão).
- E2E web: `ENT13.cjs`, `ENT14.cjs`, `ENT15.cjs` (+ último método), `ENT09.cjs` (aprovado) e `ENT09-reprovado.cjs`.

## Passos
1. Contratos (API, EVENTOS), DATABASE (`proposta`), ADR 0013.
2. mock: núcleo do ledger + idempotência + `GET /wallet` + `wallet.updated` + testes de dinheiro.
3. mock: reautenticação, `code/send` (`link`, `reauth`), métodos vinculados (listar, vincular, desvincular) + avisos + testes.
4. mock: recompensas (config, `offers`, claim, RN-31, oferta dispensada) + testes.
5. mock: verificação forte (conector, sessões, limite, expiração, complete, evento, menor, divergência, `requireAgeVerified`) + testes.
6. app: dados (carteira, recompensas, métodos, verificação) + `offers` no `/me` + testes unitários.
7. app: ENT15 (Contas vinculadas + reautenticação) + widget.
8. app: ENT13 overlay e ENT14 oferta + widget.
9. app: ENT09 tela + widget.
10. E2E web dos itens.
11. Conferir testes do plano; verificador; revisões; correções; verificador final; documentos.

## Fora do escopo
- Compras, presentes, saques e extrato (Fase 4); tela de saldo (ECO01).
- Provedor real de verificação (Fase 12, Q-35); painel para revisar divergências e contas congeladas (ADM).
- Sessões ativas/outros aparelhos (CFG02).

Status: aguardando aprovação
