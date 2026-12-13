# Melhorias identificadas (backlog vivo)

> Onde o Claude registra **tudo que percebe que pode melhorar** durante o trabalho: dívida técnica, risco de segurança, problema de UX, desempenho, teste faltando, ideia de produto, lacuna na especificação.
> Regras:
> - Registre na hora em que perceber, mesmo que não seja o foco da tarefa.
> - **Não implemente** sem aprovação do usuário, exceto correções triviais e óbvias dentro do que já está sendo feito.
> - Prioridade: `crítica` (segurança/dinheiro/dados — avise o usuário na hora), `alta`, `média`, `baixa`.
> - Revise esta lista no `/retro` de cada fase.

| ID | Data | Tipo | Prioridade | Descrição | Onde | Status |
| --- | --- | --- | --- | --- | --- | --- |
| M-001 | 2026-11-20 | produto | média | Avaliar migração do envelope de eventos de JSON para formato binário se o volume de eventos justificar (ADR 0005) | TRV01 | aberta |
| M-002 | 2026-11-20 | segurança | alta | Avaliar *certificate pinning* no app na Fase 12 | SEGURANCA §3 | aberta |
| M-003 | 2026-11-20 | produto | média | iOS após a Fase 13 (ADR 0004) | ROADMAP | aberta |
| M-004 | 2026-11-21 | segurança | média | Rotas `/__mock/*`: chave opcional por header (`x-mock-key` lida do ambiente) além do bind em 127.0.0.1 | revisor-seguranca Fase 0 | aberta |
| M-005 | 2026-11-21 | segurança | média | Checar `Origin` no upgrade do WebSocket (CSWSH) no backend real | revisor-seguranca Fase 0 | aberta |
| M-006 | 2026-11-21 | segurança | média | Headers de segurança no painel e no portal (CSP, frame-ancestors, HSTS, Referrer-Policy) antes de ter login | POR, ADM | aberta |
| M-007 | 2026-11-21 | segurança | baixa | CI: fixar actions de terceiros por SHA (`subosito/flutter-action`) | CI | aberta |
| M-008 | 2026-11-21 | segurança | média | Validador do tenant: recusar `androidPackage` placeholder (`com.seudominio.*`) e URLs `http` ao gerar build de release | TRV08 | aberta |
| M-009 | 2026-11-21 | produto | alta | Ligar `RealtimeClient.ended` (token inválido / sessão substituída) ao logout e ao aviso de outro aparelho | ENT19, Fase 1 | feita (plano 1b: `ended` encerra a sessão e mostra o aviso) |
| M-010 | 2026-11-21 | produto | média | Tela de atualização obrigatória com botão para a loja (link vindo da config) | ENT01, Fase 1 | aberta |
| M-011 | 2026-11-21 | ux | média | Skeleton de carregamento por tela (DESIGN-SYSTEM §4); hoje é indicador simples que respeita reduzir animações | DESIGN-SYSTEM | aberta |
| M-012 | 2026-11-21 | ux | média | AppTextField: obscureText, autofill, validação ao sair do campo, contador traduzido | ENT, Fase 1 | aberta |
| M-013 | 2026-11-21 | ux | média | AppDialog rolável com fonte grande, foco inicial em Cancelar quando destrutivo; AppBottomSheet com rolagem e altura máxima | DESIGN-SYSTEM | aberta |
| M-014 | 2026-11-21 | ux | média | Criar `PriceTag` e sheet de confirmação de dinheiro (preço, saldo antes e depois) antes da Fase 4 | ECO, PRE | aberta |
| M-015 | 2026-11-21 | ux | baixa | AppToast com variantes sucesso/erro com ícone e ação de fechar | DESIGN-SYSTEM | aberta |
| M-016 | 2026-11-21 | ux | baixa | Mover textos da vitrine de debug para ARB separado | TRV07 | aberta |
| M-017 | 2026-11-21 | qualidade | média | RealtimeClient: flag `_opening` para impedir dois sockets se `start()` e o retry se cruzarem | TRV01 | aberta |
| M-018 | 2026-11-21 | qualidade | baixa | Validar a resposta de `/v1/config` no painel/portal (hoje só `as`) | ADM, POR | aberta |
| M-019 | 2026-11-21 | qualidade | baixa | CI: rodar `push` só nas branches principais (evita execução dupla com PR) e cache de npm no job mobile | CI | aberta |
| M-020 | 2026-11-21 | qualidade | média | appId do Maestro gerado a partir do tenant (hoje fixo no fluxo) | E2E | aberta |
| M-021 | 2026-11-21 | produto | média | Ícone e splash do app por tenant (`tenants/<id>/assets`) gerados no flavor | TRV08 | aberta |
| M-022 | 2026-11-21 | qualidade | média | Fontes por tenant: hoje só Plus Jakarta Sans empacotada; trocar de fonte exige mudar o pubspec | TRV08 | aberta |
| M-023 | 2026-11-21 | qualidade | média | Teste de widget de contraste não pegou o texto branco no botão de perigo do tema escuro (só o print web pegou): investigar por que a cor lida no RenderParagraph difere da desenhada | DESIGN-SYSTEM | aberta |
| M-024 | 2026-11-21 | produto | baixa | `web/index.html` e `manifest.json` com nome e cor do tenant (hoje padrão do Flutter); só afeta o build web de teste | TRV08 | aberta |
| M-025 | 2026-11-21 | qualidade | média | E2E Android no CI com emulador (KVM do GitHub) para cobrir o que a web não cobre: flavor, permissões, vídeo nativo | E2E | aberta |
| M-026 | 2026-11-21 | segurança | média | Segredo do aparelho (aleatório, só hash no servidor, guardado no Keystore) exigido para reconhecer o `deviceId`; base para a sessão única | ENT19/RN-06, plano 1b | feita (plano 1b, ADR 0012: `deviceSecret`) |
| M-027 | 2026-11-21 | segurança | média | Rate limit por IP e teto de registros em `POST /devices` (backend real e mock) | ENT01 | feita no mock (plano 1b); repetir no backend real |
| M-028 | 2026-11-21 | segurança | baixa | Checar região e `Origin` na autenticação do WebSocket | ENT18, TRV01 | aberta |
| M-029 | 2026-11-21 | segurança | baixa | Guarda de CI: nenhuma menção a `X-Mock-*` fora de `mock-server/` | ENT18 | aberta |
| M-030 | 2026-11-21 | ux | alta | Botão "Atualizar" na atualização obrigatória com link da loja vindo da config/tenant | ENT01 | aberta |
| M-031 | 2026-11-21 | ux | média | Voltar com páginas empilhadas dentro de uma aba: hoje as abas não têm subpáginas; quando tiverem, voltar deve desempilhar antes de ir a Descobrir (Q-48) | NAV01 | aberta |
| M-032 | 2026-11-21 | ux | média | Componente `TenantBrand` (logo + nome) em `core/ui` usado no splash e nas boas-vindas | ENT01, ENT02 | aberta |
| M-033 | 2026-11-21 | ux | média | Rótulo de acessibilidade no contador de mensagens e tokens para o destaque da aba Ao vivo (tamanho/cor, contraste AA com a aba selecionada) | NAV01 | aberta |
| M-034 | 2026-11-21 | ux | baixa | Texto do "Entre para continuar" específico por origem (aba, seguir, presente) | ENT17 | aberta |
| M-035 | 2026-11-21 | ux | baixa | Prints do E2E em escuro, inglês e fonte 200% para as telas de entrada | E2E | aberta |
| M-036 | 2026-11-21 | ux | média | "Tentar de novo" nos portões mantém o portão até a resposta (hoje libera antes e pode piscar a Home) | ENT01, ENT18 | aberta |
| M-037 | 2026-11-21 | segurança | alta | Backend real: códigos de verificação guardados como HMAC com chave do servidor (não hash simples), envio por fila com reenvio controlado e alerta de abuso por destino | ENT04, ENT05, RN-02 | aberta |
| M-038 | 2026-11-21 | segurança | alta | Backend real: limite por IP pensando em CGNAT (operadoras móveis no Brasil põem muita gente no mesmo IP): combinar IP + aparelho + reputação, nunca só IP | SEG06, RN-02 | aberta |
| M-039 | 2026-11-21 | segurança | média | Conta suspensa/banida durante a sessão: derrubar o WebSocket na hora (hoje cai na próxima renovação do token) | ENT19, MOD | aberta |
| M-040 | 2026-11-21 | segurança | média | WebSocket: autenticar sem aceitar o token de desenvolvimento quando o servidor roda em modo produção (guarda de configuração no backend real) | TRV01 | aberta |
| M-041 | 2026-11-21 | segurança | média | Avisar por e-mail/SMS quando a conta entrar em outro aparelho ou a senha for trocada (hoje só aviso dentro do app) | ENT19, ENT07 | aberta |
| M-042 | 2026-11-21 | ux | média | Seletor de país do telefone como bottom sheet com busca e bandeira (hoje dropdown simples) | ENT04 | aberta |
| M-043 | 2026-11-21 | ux | média | Campo de código em 6 caixas com colar do código inteiro e foco automático; contagem de reenvio lida pelo leitor de tela a cada minuto, não a cada segundo | ENT04, ENT05 | aberta |
| M-044 | 2026-11-21 | ux | baixa | Termos: indicar quanto falta ler e destacar o que mudou desde a última versão aceita | ENT16 | aberta |
| M-045 | 2026-11-21 | qualidade | média | Regra/guarda: edição por script (python/sed) precisa conferir que aplicou (o formatador muda o texto e a troca falha calada; aconteceu 4+ vezes) e pipelines de teste com `set -o pipefail` | kit (`/retro`) | feita (retro do plano 1b: CLAUDE.md, seção "Edições por script e testes encadeados") |
| M-046 | 2026-11-21 | segurança | média | Limite absoluto (180 dias) e de ociosidade (30 dias) da sessão checados também em toda requisição autenticada, não só no refresh (hoje um access ainda válido vale até vencer, ≤15 min) | ENT19, ADR 0012 | aberta |
| M-047 | 2026-11-21 | ux | baixa | WebSocket: ao conectar com token de sessão substituída, responder `session.replaced`/`4002` (hoje `4001` genérico; o aviso certo já vem pelo REST) | ENT19 | aberta |
| M-048 | 2026-11-21 | segurança | média | AceiteTermos guarda o IP completo no mock; no banco real gravar só o IP aproximado (prefixo) | ENT16, LGPD | aberta |
| M-049 | 2026-11-21 | qualidade | baixa | Código morto: filtro de método de e-mail não verificado em `mock-server/src/auth/service.ts` (o cadastro pendente fica em outra estrutura) | ENT05 | aberta |
| M-050 | 2026-11-21 | ux | média | Restaurar a sessão sem rede volta sem `needsProfile`/`pendingTerms`: guardar esses dois no armazenamento seguro para o roteador decidir offline (o servidor já barra com `termos_pendentes`) | ENT01, ENT16 | aberta |
| M-051 | 2026-11-21 | ux | baixa | Tela de termos com título "Termos atualizados" também para conta nova (primeiro aceite): usar "Antes de começar" quando nenhum documento foi aceito ainda | ENT16 | aberta |
| M-052 | 2026-11-21 | segurança | alta | Identidade do aparelho pode ser trocada reinstalando o app: bloqueio de menor (Q-65) e anti-abuso de bônus (RN-31) contornáveis até haver atestação do aparelho (Play Integrity, SEG05) | ENT10, ENT13, Fase 12 | aberta |
| M-053 | 2026-11-21 | segurança | média | Filtro de nome de exibição só olha letras latinas: nome em outro alfabeto escapa e palavras coladas podem dar falso positivo; backend real precisa de filtro por idioma/moderação (RN-81) | ENT08, RN-05 | aberta |
| M-054 | 2026-11-21 | segurança | alta | Liberar conta congelada no painel deve exigir VerificacaoIdade aprovada (Q-63); hoje `/__mock/minor/unfreeze` marca `verificada` direto (só mock) | ENT10, ADM | aberta |
| M-055 | 2026-11-21 | qualidade | baixa | Teste de log do cadastro passa porque o mock não registra corpo de requisição; quando o backend registrar corpos/erros com detalhes, provar a censura de `birthDate`, `gender` e `storeAgeSignal` com um caminho que os registre | ENT08, SEGURANCA | aberta |
| M-056 | 2026-11-22 | segurança | alta | Retenção de dados de conta congelada por menor (data, sinal da loja) sem prazo: definir revisão e exclusão quando a menoridade se confirma, mantendo só os HMAC (ECA Digital, LGPD art. 14; depende de Q-41) | ENT10 | aberta |
| M-057 | 2026-11-22 | segurança | média | Protocolo do menor no backend real: aleatório, gravado no congelamento, com índice único (hoje derivado por hash com chave; muda se a chave mudar e a equipe precisa varrer) | ENT10, ADM | aberta |
| M-058 | 2026-11-22 | qualidade | baixa | `app.language.pendingSync` não guarda de qual conta é: a troca pendente vai para a próxima conta que entrar no aparelho | CFG14 | aberta |
| M-059 | 2026-11-22 | qualidade | média | Limites de nome e @ (RN-05) espelhados no app só para a interface (contador, filtro de caracteres): expor em `GET /config limits` para o comprador mudar sem versão nova | ENT08, ENT11 | aberta |
| M-060 | 2026-11-22 | segurança | baixa | Sugestões de @ deterministas (mesma lista para o mesmo nome): no backend real usar sufixo aleatório com checagem de unicidade | ENT11 | aberta |
| M-061 | 2026-11-22 | ux | média | Componentes de core/ui faltando: `AppRadioGroup` (gênero e idioma usam RadioListTile solto) e `AppSuggestionChips` (sugestões de @ usam ActionChip solto) | ENT08, ENT11, CFG14 | aberta |
| M-062 | 2026-11-22 | ux | média | Campo de @ em RTL: forçar direção LTR no texto do @; contador "x de 10" sempre visível e anunciado nos interesses; botão "Sair da conta" na AppBar do cadastro com alvo ≥ 48dp e confirmação | ENT11, ENT12, ENT08 | aberta |
| M-063 | 2026-11-22 | ux | baixa | Idioma nas boas-vindas como bottom sheet (hoje abre Configurações, que só tem Idioma); erro do idioma em Configurações com "tentar de novo"; prints do cadastro em escuro, inglês e fonte 200% | CFG14, E2E | aberta |
| M-064 | 2026-11-22 | ux | baixa | Data de nascimento perto da meia-noite: o app usa a data do aparelho e o servidor a do fuso do tenant; o limite do seletor pode diferir em um dia (o servidor recusa com erro no campo) | ENT08 | aberta |
| M-065 | 2026-11-22 | qualidade | média | Limite de 10 interesses (ENT12) fixo no app e no mock: vir de `GET /config limits` (configurável pelo comprador, regra 7) | ENT12 | aberta |
| M-066 | 2026-11-22 | produto | média | Eventos de analytics do funil de cadastro (dados, @, interesses, bloqueio) quando o TRV06 existir | ENT08–ENT12, TRV06 | aberta |
| M-067 | 2026-11-22 | qualidade | média | Fase 12: confirmar com o pesquisador o mapeamento dos estados do Play Age Signals (`SHARED`, `NOT_SHARED`, `VERIFICATION_REQUIRED`, faixas `ageLower`/`ageUpper`) para o DTO `storeAgeSignal` antes do plugin nativo | ENT08, Q-64 | aberta |
| M-068 | 2026-12-13 | produto | média | Vincular Google em Contas vinculadas no app (o mock já aceita `type: google` e reautenticação por Google): entra com o Google real do ENT06 | ENT15, ENT06 | aberta |
| M-069 | 2026-12-13 | dinheiro | média | Estorno de bônus não devolve a emissão ao teto do dia nem reavalia o alerta de 80%: definir a regra quando houver estorno de bônus pelo painel | ADR 0013, Q-74 | aberta |
| M-070 | 2026-12-13 | produto | média | AlertaOperacional (80% do teto) é gravado mas ninguém lê: mostrar no painel (ADM) e/ou avisar a equipe por e-mail | Q-74, ADM | aberta |
| M-071 | 2026-12-13 | segurança | baixa | Reautenticação por senha usa o primeiro e-mail com senha; com dois e-mails vinculados, deixar escolher qual | ENT15 | aberta |
| M-072 | 2026-12-13 | dados | média | RegistroIdempotencia sem expiração no mock: definir TTL (ex.: 24 h) e limpeza no banco real | ADR 0013 | aberta |
| M-073 | 2026-12-13 | segurança | média | WebView do provedor de idade: conceder câmera só para a origem do provedor e validar `redirectUrl` contra os domínios do provedor configurados no tenant (não só a origem devolvida pelo servidor) | ENT09 | aberta |
| M-074 | 2026-12-13 | segurança | média | Falhas do provedor de idade não gastam tentativa: limitar falhas repetidas por IP/aparelho para não virar abuso do provedor | ENT09 | aberta |
| M-075 | 2026-12-13 | produto | baixa | Sessão de idade pendente é reaproveitada mesmo quando a pessoa escolhe outro método: abrir a do método pedido (contando a tentativa) ou avisar | ENT09 | aberta |
| M-076 | 2026-12-13 | segurança | alta | Conector de idade real: assinatura sobre o corpo cru (`rawBody`), comparação em tempo constante, carimbo de tempo com janela e id de evento de uso único | ENT09, TRV13 | aberta |
| M-077 | 2026-12-13 | ux | média | Campo de telefone ao vincular: mostrar o prefixo do país (+55) e permitir escolher o país | ENT15, ENT14 | aberta |
| M-078 | 2026-12-13 | ux | baixa | Ícones grandes das folhas (presente, convite, idade) com tamanho por token e escalando com a fonte | DESIGN-SYSTEM | aberta |
| M-079 | 2026-12-13 | ux | baixa | Verificação de idade: botão "Concluir" no estado aprovado; no web de teste, endereço do provedor copiável | ENT09 | aberta |
| M-080 | 2026-12-13 | ux | baixa | Presente: depois de bater no teto do dia, desabilitar "Resgatar" e explicar quando volta | ENT13 | aberta |
| M-081 | 2026-12-13 | plataforma | alta | Android: pedir a permissão de câmera em tempo de execução antes de abrir a WebView do provedor (estimativa facial) e testar no Maestro | ENT09 | feita no código (Q-81, `permission_handler` + `CAMERA` no manifesto + `e2e/ENT09.yaml`); falta rodar o Maestro na máquina do usuário |
| M-082 | 2026-12-13 | segurança | alta | Backend real: chave do HMAC do sujeito verificado obrigatória e estável (boot falha sem ela), senão os HMACs gravados deixam de bater (RN-31, Q-76) | Q-76, Fase 11 | aberta |
| M-083 | 2026-12-13 | ux | baixa | Contas vinculadas: indicador de carregando enquanto desvincula | ENT15 | aberta |
