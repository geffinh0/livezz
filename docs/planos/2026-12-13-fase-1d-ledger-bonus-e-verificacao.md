# Plano 1d — Ledger mínimo, bônus, telefone com recompensa, contas vinculadas e verificação forte de idade

Itens: **ENT13, ENT14, ENT15, ENT09** + **ADR 0013 (ledger mínimo)**.
Decisões: Q-56, Q-57, Q-60, Q-61, Q-62, Q-67, Q-69 a Q-79 (`docs/QUESTOES-ABERTAS.md`). Revisado pelo `arquiteto` e pelo `revisor-seguranca` (ajustes já incorporados abaixo).

## Como cada critério será atendido

### Ledger mínimo (ADR 0013) — base do ENT13 e do ENT14
- Um único caminho de escrita, **`postTransaction`, síncrono** (sem `await`): confere inteiro seguro, contas da mesma moeda, **soma zero por moeda** (RN-26), conta de usuário nunca negativa; grava transação e lançamentos de uma vez.
- Contas: usuário `carteira` em `moeda_paga`/`moeda_gratis`/`diamante`/`diamante_bonus` (RN-30); sistema `emissao_promocional` em `moeda_gratis` (única que pode ficar negativa), com **teto diário configurável** e alerta a 80% (Q-74).
- **Idempotência em duas peças:** `RegistroIdempotencia` (usuário, operação, chave do cliente → hash do pedido + resposta gravada) e `chave_negocio` única e opcional na transação (ex.: `reward:welcome:<userId>`), que impede dois créditos mesmo com chaves diferentes.
- Saldo derivado no mock; `saldo_cache` + `versao` no banco real (ADR). `balanceVersion` monótono por usuário na carteira e no evento, para o app descartar evento velho.
- `GET /wallet` e `wallet.updated`: `coins` = **total gastável** (pagas + grátis), `freeCoins` = parte grátis (informativa), `diamonds`, `bonusDiamonds`, `balanceVersion`. A tela de saldo é do ECO01 (Fase 4); o app deste plano usa a resposta do resgate.

### ENT13 Bônus de boas-vindas
- Config em `ConfigEconomia.bonus.boas_vindas { ativo, moedas }` (padrão desligado, Q-60); cenário `bonus-ligado` liga com valores de teste.
- Elegível (servidor, no resgate — nunca pelo que estava na oferta): conta ativa, cadastro completo **depois** de o bônus ser ligado (Q-77), idade não bloqueada, **com telefone** (Q-62), dentro do teto diário, e sem `ConcessaoBonus` de boas-vindas para o mesmo aparelho, telefone (HMAC) ou sujeito verificado (HMAC) (RN-31, Q-69, Q-76).
- `GET /me.offers` mostra o que o servidor decidiu; overlay com valor e "Resgatar" → `POST /rewards/claim { kind: "welcome" }` + `Idempotency-Key`. Valor vigente no resgate, gravado na concessão com a versão da config.

### ENT14 Vincular telefone com recompensa
- Oferecido uma vez, depois do cadastro, a quem entrou por e-mail/Google, quando a recompensa ou o bônus estiver ligado; "Agora não" → `POST /me/phone-offer/dismiss`.
- Vínculo pelo fluxo do ENT15. Recompensa uma vez **por conta, por número e por aparelho** (RN-31); desvincular não estorna e o número nunca mais rende (Q-72).
- Quem fica elegível às duas (boas-vindas + telefone) vê **uma tela só** com o total e o detalhe; um botão resgata as duas (duas transações, Q-79).

### ENT15 Contas vinculadas
- Perfil → Configurações → "Contas vinculadas": lista mascarada, vincular telefone (código), e-mail (código + senha), Google (conta de teste), desvincular com confirmação.
- **Reautenticação recente** (janela em ConfigAuth, padrão 5 min): `POST /me/reauth` com senha, com código enviado a um método da conta (o servidor escolhe o destino pelo `methodId`) ou com um idToken novo do Google. Senha com o mesmo controle de força bruta do login. Sem prova → `403 reautenticacao_necessaria`.
- Sessão nova conta como recente, **exceto** sessão de aparelho novo ou logo após redefinir a senha: aí desvincular exige prova por um método **diferente** do usado para entrar (Q-73).
- Códigos autenticados em rota própria `POST /me/codes { purpose: "link"|"reauth", ... }`, guardados por (finalidade, usuário, destino), com limite por conta além de destino e IP. Conflito "já é de outra conta" só **depois** do código validado; identificador de conta congelada (Q-65) é recusado.
- Último método: `409 conflito` (`ultimo_metodo`), atômico. Avisos: aos métodos que ficam e **ao método removido** ("não foi você?").

### ENT09 Verificação forte de idade (conector fake, Q-57)
- Perfil → "Verificação de idade". Escolhe o método → `POST /me/age-verification` → página do provedor (WebView só com o domínio do provedor, sem ponte JavaScript nem token na URL; no web de teste, o endereço).
- Resultado só pelo servidor: **`POST /webhooks/age/{provider}`** com assinatura conferida pelo conector, que depois consulta `getResult` (não confia no corpo). A página fake do mock chama esse mesmo webhook (mesmo caminho do backend real). Sessão presa ao usuário, de uso único; resultado depois de `expirado` é ignorado.
- Ordem das decisões: menor (documento ou estimativa < 18) → **congela (ENT10)**; estimativa facial abaixo de **21** (Q-78, configurável) → `reprovado` com motivo `precisa_documento`; data do documento ≠ declarada → `reprovado` `divergencia_data`, **em revisão**, novas tentativas bloqueadas (Q-70, Q-75); mesmo sujeito já aprovado em outra conta ativa → revisão; senão `aprovado`.
- Limites: 3 sessões por dia por usuário (Q-67), também por aparelho e IP; contadas no início (expirada conta); a sessão pendente é reaproveitada; o dia vira no fuso do tenant. `expirado` = 30 min sem terminar (Q-71).
- `requireAgeVerified` (TRA01, portal): com a flag ligada, sem `aprovado` → `403 verificacao_idade_necessaria` (`details.status`); com a flag desligada, não exige (critério do ENT09).
- Vocabulário único (tabela no API.md): conector `aprovado|reprovado|pendente` + `adult`, `estimatedAge`, `documentBirthDate` (só em memória), `subjectId` → `GET /me/age-verification.status` e `Usuario.situacao_idade` (`verificada`, `reprovada`, `menor_bloqueado`).

## Contratos (atualizados em `docs/API.md` e `docs/EVENTOS-TEMPO-REAL.md`, `proposto`)
- `GET /wallet`, `POST /rewards/claim`, `POST /me/phone-offer/dismiss`, `GET /me.offers`, `POST /me/codes`, `POST /me/reauth`, `GET|POST|DELETE /me/login-methods`, `POST|GET /me/age-verification`, `POST /webhooks/age/{provider}`.
- Eventos `wallet.updated` (com `balanceVersion`), `age.verification.updated`.
- Erros: `403 reautenticacao_necessaria` (novo); `403 verificacao_idade_necessaria` (o `idade_nao_verificada` sai do catálogo); motivos novos de `conflito`, `sem_permissao` e `limite_excedido` listados em "Detalhes por código".

## Dados (DATABASE.md, `proposta`)
- Ledger: ContaLedger (tipo `emissao_promocional`), TransacaoLedger (`chave_negocio`), LancamentoLedger; **RegistroIdempotencia**.
- **ConcessaoBonus** (uma linha por identificador: tipo de bônus, tipo de identificador, valor HMAC — únicos), com valor e versão da config.
- CodigoVerificacao (`link`, `reauth`, `usuario_id`), Sessao (`reautenticada_em`, `origem`: login normal, aparelho novo, pós-redefinição), MetodoLogin (`id`, `criado_em`), Usuario (`oferta_telefone_vista_em`, `cadastro_completo_em`), VerificacaoIdade (`expira_em`, `motivo`, `em_revisao`, `sujeito_hmac`, `idade_estimada`), AvisoConta (`metodo_vinculado`, `metodo_removido`).
- Config: ConfigEconomia.bonus (+ teto diário), ConfigAuth (janela de reautenticação), **ConfigVerificacaoIdade** (sessões por dia, validade da sessão, idade estimada mínima).

## Riscos
- **Dinheiro:** ADR 0013 e contratos revisados pelo `revisor-seguranca` **no passo 1**, antes do código de valor.
- **Sequestro de conta:** reautenticação, prova por outro método em sessão de aparelho novo, avisos com "não foi você?".
- **Menores e documentos:** decisão só no servidor, webhook assinado, divergência e sujeito repetido para revisão.
- **Identidade do aparelho:** até M-052 (atestação), a barreira real do RN-31 é o telefone (registrado na ADR).
- **Custo do provedor:** limites por usuário, aparelho e IP.

## Testes
- Dinheiro (por HTTP, `Promise.all`): soma zero, inteiro seguro, saldo nunca negativo, mesma chave repetida, mesma chave com outro pedido, N resgates concorrentes com chaves diferentes → um crédito, **dois usuários concorrendo pelo mesmo telefone/aparelho**, flag desligada, teto diário, conta suspensa/sancionada, sem telefone, cadastro anterior ao bônus.
- Contas vinculadas: sem reautenticação, reautenticação por senha (com força bruta), código e Google; sessão de aparelho novo exigindo outro método; código de B não substitui o de A; conflito só depois do código; identificador bloqueado; último método concorrente; avisos.
- Verificação: limite diário (usuário, aparelho, IP), sessão pendente reaproveitada, expiração, webhook sem assinatura → recusado, sessão de outro usuário → 404, menor → ENT10 ponta a ponta, estimativa < 21, divergência e bloqueio de novas tentativas, sujeito repetido, flag desligada, `requireAgeVerified`.
- Widget de cada tela nova (pt/en, fonte 2x, erro, sem conexão). E2E web: `ENT13.cjs`, `ENT14.cjs`, `ENT15.cjs`, `ENT15-ultimo.cjs`, `ENT09.cjs`, `ENT09-reprovado.cjs`.

## Passos (fatiados por item: mock → app → E2E)
1. Contratos, DATABASE (`proposta`), ADR 0013 ajustada; `revisor-seguranca` na ADR e nos contratos. ✅
2. mock: núcleo do ledger (`postTransaction`, idempotência, teto, `GET /wallet`, evento) + testes de dinheiro. ✅
3. mock: recompensa de boas-vindas (config, elegibilidade, RN-31, claim, `offers`) + testes. ✅
4. app: overlay do ENT13 + widget + E2E `ENT13.cjs` (conta por telefone). ✅
5. mock: `POST /me/codes`, reautenticação, métodos vinculados (listar, vincular, desvincular, avisos, origem da sessão) + testes. ✅
6. app: Contas vinculadas + reautenticação + widget + E2E `ENT15*.cjs`. ✅
7. mock + app: oferta do telefone (ENT14), recompensa e tela única com o total + testes + E2E `ENT14.cjs`. ✅
8. mock: verificação forte (conector ampliado, webhook, sessões, limites, decisões, `requireAgeVerified`) + testes. ✅
9. app: tela do ENT09 + widget + E2E `ENT09*.cjs`. ✅
10. Conferir testes do plano; verificador; revisões (código, UX, segurança, dados); correções; verificador final; documentos. ✅ (ENT09 fica `[~]`: câmera no Android + Maestro, M-081)

## Fora do escopo
- Compras, presentes, saques, extrato e tela de saldo (Fase 4, ECO01).
- Provedor real de verificação (Fase 12, Q-35); painel para revisar divergências, contas congeladas e teto de bônus (ADM).
- Sessões ativas e outros aparelhos (CFG02).

Status: aprovado pelo usuário em 2026-12-13
