# Progresso

> Atualizado pelo Claude ao fim de **toda** tarefa. Curto: o estado atual, não um diário.
> Inclua sempre uma linha `dados:` dizendo se a tarefa mexeu no modelo de dados (e o que foi atualizado no DATABASE.md) ou `dados: sem impacto`.

## Estado atual
Plano 1d concluído (ledger mínimo ADR 0013, bônus de boas-vindas, vincular telefone com recompensa, contas vinculadas, verificação forte de idade), com verificador antes e depois e revisões de código, segurança, UX e dados aplicadas. Prontos `[x]` na Fase 1: ENT01, ENT05, ENT07, ENT10, ENT11, ENT13, ENT14, ENT15, ENT16, ENT17, ENT18, ENT19, CFG14. ENT09 `[~]`: câmera no Android feita (Q-81, `permission_handler`); falta rodar `e2e/ENT09.yaml` no Maestro (sua máquina). Em andamento por fase futura: ENT04, ENT06, SEG06, ENT08 (Fase 12) e ENT12 (Fase 2). Testes: mock 154, app 226, E2E web 181/181.

## Próximo passo
1. Na máquina do usuário: `bash tools/dev/e2e-emulador.sh e2e/ENT09.yaml`; passando, ENT09 vira `[x]`.
2. NAV04 (planejar e implementar) para fechar a Fase 1; depois `/retro` da Fase 1.
3. Q-80 (telefones por conta) aberta, não bloqueia.

## Problemas conhecidos / dívidas técnicas
- Sessão da nuvem sem Android SDK nem aparelho: APK só no CI (confirmado: run 12 verde, artefato `liveapp-debug-apk`), Maestro só na máquina do usuário (`tools/dev/setup-linux.sh` e `tools/dev/e2e-emulador.sh`).
- Em release, a tela inicial fica vazia depois de carregar a config (as telas de produto chegam na ENT01).
- Ver `docs/MELHORIAS.md` (M-037 a M-051 das revisões do 1b; M-052 a M-067 das revisões do 1c; altas: M-052 identidade do aparelho, M-054 liberação com verificação, M-056 retenção de dados de menor).

## Últimas sessões (manter só as 5 mais recentes)
- 2026-12-13: `TestId` recria o nó de acessibilidade quando o id muda no mesmo lugar (o Flutter web mantinha o id antigo; o ENT09-reprovado falhava em 5 de 6 rodadas, agora 6 de 6). dados: sem impacto.
- 2026-12-13: plano 1d implementado e revisado (passos 1–10). dados: DATABASE.md — ContaLedger/TransacaoLedger/RegistroIdempotencia/ConcessaoBonus/ConfigEconomia.bonus/VerificacaoIdade/ConfigVerificacaoIdade/AlertaOperacional em uso no mock; Usuario.aparelhos_confiaveis, senha_redefinida_em, sujeito_verificado_hmac, oferta_telefone_vista_em, cadastro_completo_em; MetodoLogin.id/adicionado_via; Sessao.origem/reautenticação; CodigoVerificacao link/reauth.
- 2026-12-13: plano 1d planejado e aprovado (Q-70 a Q-79; ADR 0013 proposta; revisões de arquitetura e segurança incorporadas). dados: DATABASE.md — propostas de ConcessaoBonus, RegistroIdempotencia, ledger para bônus, ConfigVerificacaoIdade, Sessao.origem/reautenticada_em, CodigoVerificacao link/reauth, MetodoLogin.id, Usuario.oferta_telefone_vista_em/cadastro_completo_em.
- 2026-11-22: plano 1c concluído (Q-55 a Q-69; ENT10/ENT11/CFG14 prontos). dados: DATABASE.md — Usuario com perfil e idade, Dispositivo com bloqueio de menor, CategoriaInteresse, PalavraReservada, IdentificadorBloqueado, ConfigTenant, LimiteConta, PreferenciasLocais.idioma; API.md com a seção Cadastro inicial; RN-01 com cálculo por fuso e congelamento.
- 2026-11-21: retro do plano 1b aprovada: regra de edição por script e `pipefail` (CLAUDE.md), `/implementar` confere testes do plano e roda o verificador antes das revisões, DATABASE.md no mesmo commit, `/planejar` caça ambiguidade, E2E um fluxo por arquivo. dados: sem impacto.
- 2026-11-21: plano 1b concluído: passo 13 (revisões, correções, Q-55, verificador: ENT01/05/07/16/17/19 prontos). dados: DATABASE.md — CadastroPendente, AvisoConta, ConfigAuth, controles efêmeros de autenticação, CodigoVerificacao/Sessao/Dispositivo/AceiteTermos alinhados, TokensLocais com chaves reais; API.md com erros de cada rota de auth, `/devices`, cenários e `/__mock/ping-autenticado`; signup devolve tempos do código.
