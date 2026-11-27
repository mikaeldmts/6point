# 6point app

## Confirmação de e-mail (Supabase)

O app confirma o cadastro pelo endpoint `app/auth/confirm/route.ts`, que troca o
`token_hash` por uma sessão no servidor. Para o link do e-mail cair nele:

1. **Authentication → URL Configuration**
   - `Site URL`: a URL **pública e estável** do app (ex.: `https://6point.vercel.app`).
     Nunca use uma URL de deployment (`6point-abc123.vercel.app`) aqui: quando aquele
     deployment é removido, todos os links de e-mail passam a abrir
     `404 DEPLOYMENT_NOT_FOUND` (página da Vercel, não do Supabase).
   - `Redirect URLs`: inclua `https://SEU_DOMINIO/**` (curinga cobre
     `/auth/confirm`, `/auth/callback` e `/auth/confirmado`), além de
     `http://localhost:3000/**` para desenvolvimento — **com `http`**, não `https`
     (localhost sem TLS não casa com uma entrada `https://localhost:3000/**`).
   - No projeto Vercel, use o domínio de produção (ou o domínio estável do projeto) e
     deixe `NEXT_PUBLIC_APP_URL` com essa mesma URL: é ela que o app usa no
     `emailRedirectTo`, então o link nunca nasce apontando para um preview morto.
2. **Authentication → Email Templates → Confirm signup**
   - Troque o link (`{{ .ConfirmationURL }}`) por:

     ```html
     <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/auth/confirmado">Confirmar e-mail</a>
     ```

Por que isso resolve a "página de erro da Supabase": com o template padrão o link
aponta para `https://<projeto>.supabase.co/auth/v1/verify`, então qualquer falha
(link expirado, já usado ou aberto em outro navegador/aparelho — o fluxo PKCE
depende de um cookie do navegador do cadastro) é renderizada pela própria Supabase.
Apontando para `/auth/confirm` a verificação acontece no app, sempre com redirect
para `/app` (sucesso) ou `/login?erro=...` com mensagem amigável.

### "Não foi possível confirmar seu e-mail" mesmo com o cadastro confirmado

Com o template padrão (`{{ .ConfirmationURL }}`), a Supabase confirma a conta no
endpoint `/auth/v1/verify` e só depois redireciona para `/auth/callback?code=...`.
Esse `code` é do fluxo PKCE: para virar sessão ele precisa do cookie `code_verifier`
gravado no navegador onde o cadastro foi feito. Abrindo o link no Gmail do celular
(navegador embutido), em outro aparelho ou em uma aba anônima, o cookie não existe,
a troca falha — a conta fica confirmada, mas sem sessão. Agora o app reconhece esse
caso e leva para `/auth/confirmado?manual=1`, com o aviso de entrar com e-mail e senha.

Para o link funcionar em qualquer aparelho, troque o template pelo do passo 2
(`token_hash`): a verificação acontece no servidor do app e não depende de cookie.

Dicas extras: desative "email tracking" em provedores de e-mail customizados (ele
reescreve os links e consome o token) e, se os links chegarem expirados, aumente a
validade do OTP em **Authentication → Providers → Email**.

Depois de confirmar, o usuário cai em `/auth/confirmado` (página de boas-vindas com
botão para abrir o app) em vez de ser jogado direto no `/app`.

### "404 DEPLOYMENT_NOT_FOUND" ao clicar no link

Essa tela é da Vercel: significa que a URL do link não tem deployment ativo. As duas
causas comuns são:

1. `Site URL` no Supabase aponta para um deployment de preview que já foi removido —
   troque pelo domínio de produção.
2. O cadastro foi feito em um preview (`window.location.origin`) e o link herdou esse
   host. O app agora usa `NEXT_PUBLIC_APP_URL` quando configurado (exceto em
   localhost), então o link do e-mail sempre aponta para o domínio canônico.

Confira também que o domínio de produção está com o deployment atual promovido e que
Deployment Protection não está bloqueando o domínio público.

## Cadastro sem confirmação por e-mail

O cadastro agora é direto: `POST /api/auth/signup` cria a conta já confirmada
(`email_confirm: true`) e o formulário entra na hora. O admin pode fechar novos
cadastros em **Admin → Permitir novos cadastros?** (`system_settings.allow_signups`);
quando fechado, a tela de login esconde "Criar conta" e a rota responde 403.

O fluxo de e-mail de confirmação abaixo continua no código (`/api/auth/signup-email`),
mas não é mais usado pelo formulário — serve para reativar a verificação no futuro.

## Envio do e-mail sem depender do limite do Supabase

O Supabase, sem SMTP próprio, entrega só alguns e-mails por hora e responde
`email rate limit exceeded`. Para o cadastro não depender disso, o app passou a
enviar o e-mail por conta própria, sem SMTP nenhum:

1. `POST /api/auth/signup-email` gera o token com
   `admin.generateLink({ type: "signup" })`, que cria o usuário sem confirmar e
   **sem enviar nada** (o Supabase só envia e-mail pelo `signUp` do cliente);
2. monta o link `.../auth/confirm?token_hash=...`;
3. envia a mensagem pela **API HTTP do Resend** (`lib/email/templates.ts` tem o
   HTML, no estilo escuro do app).

O reenvio usa a mesma chamada: para um e-mail ainda não confirmado, o
`generateLink` apenas reemite o token, sem alterar a senha do usuário.

Variáveis de ambiente necessárias na Vercel (nada de SMTP):

| Variável | Para que serve |
| --- | --- |
| `RESEND_API_KEY` | chave da API do Resend (resend.com → API Keys) |
| `EMAIL_FROM` | remetente, ex.: `6point <nao-responda@seudominio.com>` |
| `NEXT_PUBLIC_APP_URL` | domínio público usado no link do e-mail |
| `SUPABASE_SERVICE_ROLE_KEY` | cria o usuário e gera o token no servidor |

Sem `RESEND_API_KEY` a rota responde `503` e o formulário volta ao envio padrão do
Supabase — o app continua funcionando, só com o limite dele.

No Resend, `onboarding@resend.dev` (remetente padrão quando `EMAIL_FROM` não está
definido) só entrega para o e-mail dono da conta. Para mandar para qualquer pessoa,
verifique um domínio em **Domains** e use um endereço dele em `EMAIL_FROM`.

O reenvio ("Reenviar link de confirmação") usa a mesma rota, com um limite de 3
envios por e-mail a cada 10 minutos, para ninguém usar o formulário como disparador
de spam.

## Provedores de IA e fallback de rate limit

Todo plano abaixo é gratuito, então o esgotamento de um provedor não derruba o
chat: `lib/ai.ts` monta a cadeia e a próxima opção assume. A ordem é

1. `GROQ_API_KEY` → 2. `GROQ_API2` → 3. `GROQ_API3` → 4. `GROQ_API4` →
   5. `GROQ_API5` → 6. `GROQ_API6` → 7. `GROQ_API7` (todas em `openai/gpt-oss-120b`)
5. `GEMINI_API_KEY` (`gemini-3.5-flash-lite`)
6. `CLOUDFLARE_API_KEY` (`@cf/openai/gpt-oss-120b` no Workers AI)

| Variável | Para que serve |
| --- | --- |
| `GROQ_API_KEY`..`GROQ_API7` | chaves extras da Groq; chaves repetidas são ignoradas |
| `GEMINI_API_KEY` | Google AI Studio (free tier do Gemini) |
| `CLOUDFLARE_API_KEY` | API token do Workers AI (permissão **Workers AI Read**) |
| `CLOUDFLARE_ACCOUNT_ID` | opcional; sem ela o app usa a conta `18659fae769c90993c4cdff11c9ff8c3` |
| `GEMINI_MODEL` | opcional; padrão `gemini-3.5-flash-lite` (mais folga no free tier) |
| `CLOUDFLARE_MODEL` | opcional; padrão `@cf/openai/gpt-oss-120b` (suporta function calling) |
| `AI_DELEGATION` | opcional; `off` desliga a divisão, `always` divide até pedidos curtos, padrão `auto` |
| `AGENDA_CRON_SECRET` | segredo que autoriza `POST /api/agenda/notify` (o cron dos lembretes da agenda). Cai para `CRON_SECRET` quando existir |

Limites free relevantes: Groq free ≈ 30 RPM e 200K tokens/dia por chave;
`gemini-3.5-flash-lite` ≈ 15 RPM e 500 req/dia; Workers AI = 10.000 neurons/dia
(reset 00:00 UTC). O chat (`/api/chat`) lê o início do stream antes de responder:
se o provedor da vez devolver erro de limite, a tentativa é descartada e a próxima
assume — o usuário não vê o 429. O Telegram usa a mesma cadeia via `runAgent`.

### Um pedido, vários agentes (divisão do trabalho)

Antes, a cadeia acima só entrava em ação **depois** do 429: a primeira chave
fazia o trabalho inteiro e as outras ficavam paradas. Agora um pedido grande é
dividido entre as chaves em `lib/ai-orchestrator.ts`:

1. **planejador** — a chave com menos folga lê o pedido e devolve até 4
   atividades independentes (JSON). É uma chamada curta;
2. **agentes** — cada atividade roda em paralelo numa chave diferente
   (`generateText`, com teto de saída `outputTokenBudget(…, "activity")`: 1.800
   tokens no `gpt-oss`, que gasta parte do teto em raciocínio), como se fossem
   agentes separados;
3. **síntese** — a chave que ficou com mais orçamento escreve a resposta final
   (streaming no app, mensagem única no Telegram) com o material dos agentes no
   system prompt. Só ela usa as ferramentas de memória, para o grafo não receber
   escritas duplicadas.

**Tom direto:** `buildSystemPrompt` (`lib/memory.ts`) fecha com a seção *Como
responder*: uma a três frases por padrão; lista, passo a passo ou análise longa
só quando o usuário pedir; sem introdução, sem repetir o pedido, sem resumo do
próprio texto e sem oferta genérica no fim. Pedido vago recebe **uma** pergunta
curta em vez de um texto grande.

### Passagem de atividade entre as chaves (não de raciocínio)

Cada atividade carrega um **estado de atividade** (`ActivityState`) que atravessa
as chaves: o resultado já produzido, o próximo passo declarado por quem parou e
quais chaves já trabalharam nela. A diferença é o ponto central do desenho:

- repassar o *raciocínio* obrigaria a próxima chave a pensar tudo de novo e só
  depois executar — o mesmo gasto de tokens, duas vezes;
- repassar a *atividade* entrega o texto/estrutura já pronto e a chave seguinte
  continua exatamente dali, sem refazer o que já existe.

Como funciona na prática:

- cada agente recebe o orçamento do provedor (com reserva de raciocínio) e é instruído a encerrar
  **com antecedência** com `[ATIVIDADE: EM ANDAMENTO]` + `PRÓXIMA ETAPA: …`,
  nunca cortando uma frase no meio;
- o coordenador lê esse checkpoint, remove as linhas de controle e passa o
  resultado + o próximo passo para a próxima chave, que continua a mesma
  atividade (até 4 chaves por atividade);
- se a chave falhar (429, cota, rede), o que ela já entregou é preservado e a
  próxima assume do mesmo ponto; a chave que falhou entra em cooldown;
- a emenda entre uma entrega e a seguinte remove o trecho repetido, então não
  aparece conteúdo duplicado na resposta;
- atividade que não terminou chega à síntese marcada como
  `[ATIVIDADE INCOMPLETA] Continuação pendente: …`, e o agente final é instruído
  a concluir o que faltou antes de escrever a resposta.

### A passagem vale até a resposta final (sem resposta cortada)

A resposta que o usuário lê usa a mesma ideia. Antes, o streaming tinha teto de
900 tokens e, ao bater nele, a mensagem simplesmente acabava no meio de uma
frase. Agora `resilientUiStream` inspeciona o evento `finish`:

- se `finishReason` não for `length`, nada muda e o texto termina normalmente;
- se for `length`, o `text-end` do último bloco é **segurado** e
  `continueFinalAnswer` chama a próxima chave (excluindo a que acabou de cortar)
  com o trecho final já escrito + o pedido original;
- a continuação volta em pedaços e é emendada no **mesmo bloco de texto** — sem
  parágrafo novo e sem repetir o começo. Se a continuação também truncar, outra
  chave emenda de novo (até 2 hops);
- **queda da chave no meio do texto** (429 de tokens por minuto, cota diária,
  sobrecarga ou erro de rede) usa a mesma passagem: o evento `error` do stream é
  consumido, a chave entra em cooldown e a próxima emenda do último caractere,
  fechando o bloco com o `text-end` que o provedor não chegou a mandar. Antes,
  esse era o caso que terminava com “me manda a mensagem de novo” mesmo com
  outras chaves livres;
- **queda antes de qualquer texto** — o caso mais comum, porque o `gpt-oss` gasta
  o RPM pensando antes de escrever — não tem o que emendar: `restartText` pede a
  resposta inteira para outra chave (`fromScratch`) e ela entra num bloco novo.
  Só quando não sobra chave nem tempo a frase de aviso aparece;
- a continuação vale **duas vezes** (`maxContinuations: 2`): se a chave que
  emendou também bater no teto, uma terceira fecha o texto — nunca fica pela
  metade;
- a emenda remove a sobreposição de frases (`mergeActivity`), então o texto não
  fica duplicado;
- o Telegram, que não usa streaming, faz a mesma continuação em `runAgent`.

### Orçamento ajustado ao `gpt-oss` (raciocínio dentro do teto)

`gpt-oss` é um modelo de raciocínio: ele gasta parte do `maxOutputTokens`
pensando **antes** de escrever. Com teto fixo de 700/900 tokens sobravam ~metade
para o texto, o agente parava em `finishReason: "length"` e a atividade era
passada adiante cedo demais.

- `outputTokenBudget(providerId, "planner" | "activity" | "answer")` reserva o
espaço do raciocínio: 900/1.800/2.600 tokens na Groq e no Workers AI,
600/1.000/1.400 nos provedores sem raciocínio;
- `providerReasoningOptions` pede `reasoningEffort: "low"` nas tarefas curtas e
`"medium"` na resposta final (menos tokens pensando, mais tokens escrevendo);
- `canSpend` agora aceita uma estimativa de tokens da chamada
  (`CALL_TOKEN_ESTIMATE`): uma chave quase no teto diário não começa um trabalho
  que não vai caber — a troca acontece antes, não no meio;
- `addUsage` separa os tokens de raciocínio no orçamento do dia, visíveis em
  `budgetSnapshot` (`reasoningToday`).

O que decide se divide:

- `auto` (padrão) divide pedidos com 160+ caracteres quando há pelo menos duas
  chaves prontas. Pedido curto, cumprimento ou pergunta de uma linha segue no
  caminho de uma chave só — dividir custaria mais do que economiza;
- `always` divide qualquer pedido (útil para demonstrar/testar); `off` mantém
  apenas o fallback sequencial;
- se o planejamento falhar, se não houver orçamento ou se nenhum agente entregar
  material, a resposta segue pelo caminho de uma chave só. O coordenador nunca
  deixa o usuário sem resposta.

### Como o app evita esgotar as chaves

`lib/ai-budget.ts` controla o orçamento de cada chave antes de chamá-la:

- janela deslizante de **requisições por minuto** (Groq 28, Gemini 14, Workers AI
  18) e teto diário de requisições/tokens (reset 00:00 UTC), com números um pouco
  abaixo do free tier oficial para sobrar margem;
- a chave que não tem orçamento não recebe trabalho: o agente final escolhe
  sempre a chave com mais folga, e os agentes auxiliares sempre deixam pelo menos
  uma requisição livre para a resposta;
- o consumo real devolvido pelo provedor (`usage.totalTokens`) é somado ao
  orçamento do dia, então uma resposta longa também conta.

`lib/ai.ts` mantém ainda um estado de saúde por chave que vale para todas as
requisições do processo:

- 429, cota diária, chave inválida ou provedor sobrecarregado colocam a chave em
  **cooldown** (de 15 s a 12 min, respeitando o `retry-after` quando o provedor
  manda). Enquanto está em cooldown a chave nem é chamada — antes, cada mensagem
  recomeçava pela primeira chave e queimava uma tentativa inútil em cada chave já
  esgotada;
- a ordem é decidida pelo **orçamento**, não por preferência fixa: a próxima
  chamada vai para a chave com mais folga (RPM, cota do dia, tokens), então as
  sete chaves da Groq (e depois Gemini e Workers AI) rodiziam de verdade. Antes,
  a chave que tinha respondido por último ficava sempre em primeiro lugar e
  concentrava tudo até estourar — era por isso que os painéis dos provedores
  mostravam chaves **sem nenhum uso**, enquanto a primeira levava 429;
- se todas estiverem em cooldown ou sem orçamento, `/api/chat` responde `503` com
  `Retry-After` e o chat mostra um aviso com **tentar de novo** em vez de erro solto.

O gasto por mensagem também caiu:

- o system prompt leva no máximo 60 nós (480 caracteres de conteúdo e 5 conexões
  por nó). O resto da memória continua no mapa e acessível por `search_memory` e
  `list_memory_nodes`;
- o catálogo emocional manda ~10 exemplos por região em vez das 249 palavras;
- o histórico enviado fica nas últimas 16 mensagens, e as anteriores vão só com o
  texto (sem o JSON das ferramentas);
- a resposta tem o teto do provedor (`outputTokenBudget`) e 5 passos de ferramenta;
- o stream é encerrado com uma frase amigável antes do teto de 50 s da função e
  quando não há mais chave (nem tempo) para continuar; se o usuário fechar a aba,
  a geração é abortada e não consome cota.

## Painel do agente: tamanho ajustável e Markdown

O painel do agente ficava preso em 46% da tela. Agora a divisão entre o mapa e o
chat é uma alça arrastável (`role="separator"`), com:

- arraste com o mouse ou o dedo: o mapa e o chat crescem juntos, de 22% a 92% da
tela para o chat;
- duplo clique (ou `Home`) volta ao tamanho padrão, 54%;
- setas ↑/↓ ajustam de 4 em 4 pontos com o foco na alça;
- botão **ampliar agente** no cabeçalho do chat leva o painel a 92% da tela, e o
  mesmo botão restaura o tamanho anterior;
- o tamanho escolhido fica em `localStorage` (`6point:chat-ratio`), então volta
  igual na próxima visita; minimizar/maximizar o mapa continua funcionando.

As mensagens do agente passam por `components/Markdown.tsx`, um renderizador
próprio (sem dependência nova e sem `dangerouslySetInnerHTML`): **negrito**,
*itálico*, ~~riscado~~, `código`, blocos de código, títulos, listas, citações,
links e linhas horizontais. Underscores ficam de fora de propósito para não
transformar `emotion_region`/`source_id` em itálico.

## Frota de agentes no frontend

Cada chave que trabalha no pedido aparece no chat como um agente com animação
própria (`components/AgentFleet.tsx`), sem mexer no avatar principal:

- `lib/agent-activity.ts` registra quem começou (papel, chave, atividade, hop) e
  em que fase está: planejando, trabalhando, continuando, concluiu, passou
  adiante;
- `app/api/agents` devolve o retrato do momento; o painel consulta a cada 800 ms
  enquanto o chat está ocupado e a frota some quando o trabalho termina;
- cinco animações se revezam (órbita, sonar, onda, cometa e cintilação), cada uma
  com a cor da sua chave, e respeitam `prefers-reduced-motion`;
- o avatar do agente, a aura e a varredura do grafo continuam exatamente como
  eram.

Observação: o registro vive no processo, como o cooldown e o orçamento. Em
serverless, a leitura pode cair em outra instância e vir vazia; a interface então
só não mostra a frota (a resposta continua normal).

## Agenda e lembretes (Telegram + app)

Compromissos entram por dois caminhos — e os dois só registram quando o usuário
pede:

1. **ferramentas do agente** — `create_agenda_event`, `list_agenda`,
   `update_agenda_event` e `cancel_agenda_event` (`lib/agent.ts`), com regras no
   system prompt (`AGENDA_RULES`): criar evento só quando o usuário pedir para
   marcar/agendar/anotar/lembrar ou declarar um compromisso próprio com data e
   hora. Pergunta sobre a agenda (“tenho algum compromisso amanhã?”) é consulta
   (`list_agenda`), nunca criação;
2. **detecção automática** — `parseAgendaText` (`lib/agenda.ts`) lê a mensagem
   (“marca reunião amanhã às 15h”, “anota dentista dia 3 de dezembro às 10h”) e
   registra em paralelo ao chat, mesmo se o modelo esquecer a ferramenta. Exige
   data + horário ditos pelo usuário + palavra de compromisso ou pedido de
   registro; pergunta (“tenho algo amanhã”), hipótese (“talvez eu vá ao
   dentista”) e frase sem hora não viram agenda — nesse caso é o agente que
   pergunta o horário em vez de inventar 09:00.

Lembretes:

- **no dia, pelo Telegram**: `POST /api/agenda/notify` envia os compromissos de
  hoje (fuso de São Paulo) que ainda não foram avisados e marca
  `telegram_notified_at`. Proteja com `AGENDA_CRON_SECRET` (ou `CRON_SECRET`) e
  agende uma chamada por dia, por exemplo às 08:00:
  `curl -X POST https://seu-app/api/agenda/notify -H "Authorization: Bearer $AGENDA_CRON_SECRET"`;
- **dentro do app**: o sino na barra do mapa (`components/AgendaBell.tsx`) mostra
  os compromissos de hoje e os próximos, destaca os não vistos, atualiza por
  Realtime e por leitura a cada 60 s, e — se o usuário autorizar — dispara
  `new Notification(...)` do navegador.

Tabela nova (`agenda_events`) e RLS estão no fim de `supabase/schema.sql`; rode
esse bloco também em bancos existentes.

## Notificações: lembretes e "quer anotar algo hoje?"

Além do Telegram, o 6point avisa por **web push** no navegador/PWA e por
**notificação local** no app Android.

Dois tipos de aviso:

| Tipo | Quando | Origem |
| --- | --- | --- |
| `reminder` | 1 h antes e na hora de cada compromisso | `dispatchDueReminders` (`lib/agenda.ts`) |
| `nudge` | 09:00, 15:00 e 20:30 (horário de São Paulo) | `dispatchDueNudges` (`lib/nudges.ts`) |

O `nudge` é a pergunta do dia ("gostaria de anotar algo hoje?"), enviada no
máximo uma vez por horário: a tabela `nudge_log` tem PK `(user_id, day, slot)`, então
um cron repetido ou duas instâncias não duplicam o aviso.

### Desligar nas configurações

**Configurações → Notificações** (`components/NotificationSettings.tsx`) tem dois
interruptores independentes — lembretes e perguntas do dia — e o botão do push
neste aparelho. A escolha vai para o banco (`profiles.notify_reminders` e
`profiles.notify_nudges`), então vale em todos os aparelhos e o servidor **nem
envia** o que está desligado (checagem em `sendPushToUser`, `lib/push.ts`).

- `GET /api/notifications` → preferências + `push.configured` + aparelhos inscritos
- `PATCH /api/notifications` → `{ notifyReminders?: boolean, notifyNudges?: boolean }`

### Web push (grátis)

Usa `web-push` com chaves VAPID próprias. Configure na Vercel:

```bash
npx web-push generate-vapid-keys
# VAPID_PUBLIC_KEY=...  VAPID_PRIVATE_KEY=...  VAPID_SUBJECT=mailto:voce@dominio
```

Sem as chaves, `/api/push` responde 503 e a interface avisa que o push não está
configurado (o resto do app continua normal). As inscrições ficam em
`push_subscriptions` e o service worker (`public/sw.js`) mostra a notificação e
abre `/app` no clique.

### Crons

`vercel.json` chama `/api/agenda/notify` duas vezes por dia (padrão
`0 12 * * *` = 09:00 SP e `30 23 * * *` = 20:30 SP). A rota exige
`AGENDA_CRON_SECRET` e dispara lembretes vencidos **e** o nudge do horário. O poll
do sino (`GET /api/agenda`) também tenta o nudge, para o aviso não depender só do
cron — o `nudge_log` garante que isso não gera duplicata.

### SQL para rodar no Supabase

O bloco no fim de `supabase/schema.sql` cria `profiles.notify_reminders`,
`profiles.notify_nudges` e `nudge_log` (com RLS). Rode-o também em bancos que já
existem — sem ele, as rotas de notificação falham ao ler as preferências.

## Chat por voz (web e Android)

O microfone no compositor do chat dita a mensagem; a resposta da IA é lida em voz
alta por um botão de alto-falante. **Nenhum serviço pago**: a fala→texto e o
texto→fala usam o próprio aparelho, e o modelo recebe exatamente o mesmo texto do
chat digitado (mesmos tokens, nenhum custo extra de API).

| Plataforma | Fala → texto | Texto → fala |
| --- | --- | --- |
| Navegador | `SpeechRecognition` (Web Speech API) | `speechSynthesis` |
| App Android | `@capacitor-community/speech-recognition` (SpeechRecognizer) | `@capacitor-community/text-to-speech` |

O WebView do Android **não** implementa Web Speech API, por isso o app usa os
plugins nativos; `lib/voice.ts` esconde a diferença (`isNativeApp`,
`recognitionAvailable`, `createListener`, `speechAvailable`, `speak`,
`stopSpeaking`). O idioma é `pt-BR`.

Fluxo no chat (`components/ChatPanel.tsx`):

1. o microfone pede permissão de áudio na primeira vez;
2. o texto reconhecido preenche o campo e é **enviado automaticamente** ao final
   da frase;
3. a resposta aparece normalmente e, se a leitura estiver ligada, é falada;
4. o botão de alto-falante liga/desliga a leitura — a preferência fica em
   `localStorage` (`6point:voice-replies`), por aparelho;
5. a voz e a velocidade da leitura são escolhidas no modo voz (chip **voz e
   velocidade**) e valem também para a leitura simples do compositor — ficam em
   `localStorage` (`6point:voice-prefs`).

> Dica: em salas barulhentas o reconhecimento do Android é mais preciso com o
> plugin nativo do que com o do navegador; no desktop, Chrome e Edge são os que
> melhor suportam o `SpeechRecognition`.

### Modo voz: conversa contínua (mãos livres)

O botão de onda no cabeçalho do agente abre o **modo voz**, uma tela cheia que
conversa sem toque: ouve, pensa, fala e volta a ouvir. É o laço de uma conversa
de voz de assistente (estilo ChatGPT), montado só com as APIs gratuitas do
aparelho — nenhum áudio vai para um serviço pago.

O laço vive em `lib/voice-session.ts` (fora do React) e tem um estado por vez:

```
ouvindo → pensando → falando → ouvindo → …
```

O que faz a conversa não travar:

- **um canal de voz por vez**: enquanto o agente pensa ou fala, o microfone é
  fechado. Com “interromper falando” ligado, abre um canal só para detectar a
  interrupção;
- **fala frase a frase** (`createSpeaker`, `lib/voice.ts`): a resposta é falada
  conforme chega no stream, sem esperar o texto inteiro. Cada pedaço tem no
  máximo 220 caracteres (o Chrome corta falas longas) e a fila é sequencial;
- **interromper falando (barge-in)**: falar por cima corta o alto-falante, corta
  a geração e manda a nova fala. Vem ligado no navegador e desligado no Android
  (lá o motor de voz ocupa o áudio); o chip na tela alterna e a escolha fica em
  `localStorage` (`6point:voice-bargein`);
- **eco ignorado**: o microfone pode ouvir o próprio alto-falante. O texto
  reconhecido é comparado (`looksLikeEcho`) com os trechos falados nos últimos
  12 s e descartado quando é a mesma coisa — inclusive a cauda que chega até
  1,5 s depois de a fala terminar;
- **“para” cala sem virar mensagem**: “para”, “silêncio”, “cala a boca” e
  parecidos interrompem a fala e voltam a ouvir;
- **reinício com folga**: o `SpeechRecognition` encerra sozinho a cada silêncio.
  A sessão reabre o microfone com espera crescente (até 4 s), para não virar um
  laço de chamadas quando o serviço de voz está fora;
- **cancelamento por token**: parar de ouvir/falar invalida os callbacks antigos,
  então a frase que estava sendo reconhecida no envio não vira uma segunda
  mensagem fantasma;
- **respostas curtas**: a mensagem vai com `voice: true` e `/api/chat`
  acrescenta `VOICE_MODE_RULES` ao system prompt — 1 ou 2 frases (~40 palavras),
  sem listas, tabelas, Markdown ou código, que não fazem sentido lidos em voz
  alta (a divisão do pedido entre as chaves também fica desligada);
- **pausa automática em segundo plano**: quando a aba (ou o app) sai de foco, o
  microfone fecha e o alto-falante cala na hora — nada é captado nem falado sem
  a pessoa estar vendo a tela. O texto que chegar nesse meio-tempo continua
  aparecendo; ao voltar, a conversa retoma do estado “ouvindo” (e o trecho da
  resposta que ninguém ouviu é falado do começo);
- **voz e velocidade escolhidas**: o chip “voz e velocidade” lista as vozes
  instaladas no aparelho (as de `pt-BR` primeiro) e a velocidade de 0,60× a
  1,80×, com atalhos em 0,90×/1,00×/1,15×/1,30×. A troca vale para as próximas
  frases e não interrompe a fala em andamento. A escolha fica no aparelho
  (`6point:voice-prefs`) e vale também para a leitura simples do chat;
- **falha de envio** (cota, acesso, rede) devolve o microfone ao estado de
  escuta, em vez de deixar a conversa travada em “pensando”.

Controles da tela: microfone (pausar/voltar a ouvir), interromper (corta fala e
resposta), encerrar, o chip de barge-in e o de voz/velocidade. `Esc` encerra. A
tela mostra a fala em andamento, a última frase enviada e a resposta completa.

O modo voz usa exatamente o mesmo agente do chat: mesmas ferramentas, mesma
memória e mesma cota — cada fala enviada conta como uma mensagem, como se fosse
digitada. A única diferença no cérebro é a divisão do pedido entre as chaves de
IA (`delegateForPrompt`), que fica desligada no modo voz: a resposta precisa sair
curta e rápido, sem o custo e a latência do planejador e dos agentes auxiliares.

### Limitações

- **Firefox** não implementa `SpeechRecognition`: o botão de microfone não aparece
  (a leitura em voz alta via `speechSynthesis` funciona).
- Alguns navegadores só liberam áudio depois de um gesto do usuário — o primeiro
  toque no microfone ou no alto-falante já resolve.
- O reconhecimento depende do serviço de voz do sistema/navegador; sem ele (ou sem
  internet no Android, quando o pacote de idioma não está baixado) o microfone
  avisa que não está disponível.
- A lista de vozes vem do sistema/navegador: em alguns aparelhos ela chega
  vazia (aí só existe a voz padrão) e no app Android a escolha de voz é feita no
  motor de fala das configurações do telefone — a velocidade, essa, o app ajusta.
- O modo voz também depende do serviço de voz do navegador/aparelho: sem ele o
  botão de onda não aparece (Firefox) ou a tela mostra o erro com “tentar de
  novo”. Em aparelhos sem síntese de fala a conversa continua, mas as respostas
  só aparecem na tela.
- Reconhecimento e leitura ao mesmo tempo é o caso mais sensível: fones de
  ouvido eliminam o eco que o microfone capta do alto-falante. O app compara o
  que ouviu com o que acabou de falar e descarta o eco, mas em viva-voz muito
  alto pode ser necessário desligar o barge-in.
- Em iOS/Safari o áudio só é liberado depois de um toque; abrir o modo voz já é
  esse toque, então a primeira resposta é falada normalmente.

## Tema claro e escuro

O app nasce no escuro e qualquer pessoa troca pelo interruptor de sol/lua na barra
do mapa, na landing, no login e em **Configurações → Aparência**. A escolha fica em
`localStorage` (`6point:theme`) e é aplicada no `<head>` antes da primeira pintura
(`THEME_BOOT_SCRIPT`), então não há piscada ao carregar.

As cores são tokens (`--color-void`, `--color-panel`, `--color-surface`,
`--color-ink-soft`, `--color-line-bright`…) e o tema claro só redefine esses
valores em `html[data-theme="light"]` (`app/globals.css`). Os utilitários cartoon
(`toon-card`, `toon-btn`, `toon-bubble`, `rainbow-text`, `toon-switch`) usam
`--toon-line` / `--toon-shadow`: contorno de tinta e sombra azul no claro, contorno
suave e sombra violeta no escuro. O grafo 3D recebe a prop `light` e troca a cor
dos rótulos e dos anéis de seleção.

## Cérebro emocional

O grafo é organizado por energia emocional. Cada assunto vira um nó com:

- `emotion`: o sentimento específico (ex.: `saudade`, `orgulho`, `preocupação`);
- `emotion_region`: a região cerebral que guarda esse sentimento (ex.: `saudade`,
  `confianca`, `ansiedade`) — cada região tem cor e posição próprias no cérebro 3D.

O catálogo fica em `lib/emotions.ts`: **249 sentimentos** distribuídos em **16
regiões**. A IA recebe o catálogo no system prompt e é obrigada a classificar cada
nó ao criá-lo. Nós antigos (sem sentimento) caem numa região estável pelo id, então
nada quebra e o mapa continua legível.

Para bancos criados antes desse recurso, rode no SQL Editor (também já está no
`schema.sql`, e o app funciona mesmo sem as colunas):

```sql
alter table public.memory_nodes add column if not exists emotion text;
alter table public.memory_nodes add column if not exists emotion_region text;
create index if not exists memory_nodes_region_idx on public.memory_nodes (user_id, emotion_region);
```

Como funciona a distribuição: `lib/emotions.ts` define âncoras dentro do volume do
cérebro; `components/GraphScene3D.tsx` desenha o cérebro em nuvem de pontos e aplica
uma força que mantém cada nó na sua região, enquanto as conexões entre assuntos
usam a cor da energia de origem.

## Bot do Telegram (@remember6point_bot)

O bot conversa com o **mesmo agente** do app: lê o mesmo mapa neural, usa as mesmas
ferramentas e grava novos nós em `memory_nodes`/`memory_edges`. O que o usuário
contar no Telegram aparece no grafo do `/app` em tempo real.

Fluxo de uso:

1. No app, **Configurações → Telegram → Conectar** gera um código de uso único
   (15 minutos). A resposta também traz o link `t.me/remember6point_bot?start=CODIGO`.
2. O usuário envia `/vincular CODIGO` no bot (ou toca no link, que manda o código
   como payload do `/start`). Isso cria a linha em `telegram_links`.
3. A partir daí qualquer mensagem de texto vai para o agente. Cada conversa guarda
   as últimas 20 mensagens (`telegram_messages`) como contexto e a memória de longo
   prazo continua sendo o grafo.
4. `/entrar` envia um link de acesso ao app (`/auth/confirm?token_hash=...`, o mesmo
   fluxo sem cookie usado no e-mail), `/limpar` zera o histórico da conversa e
   `/desvincular` desfaz a conexão.

### 1. Banco de dados

Rode o bloco **Telegram** que está no fim de `supabase/schema.sql` no SQL Editor do
Supabase (bancos novos já pegam tudo rodando o arquivo inteiro). Ele cria
`telegram_links`, `telegram_link_codes`, `telegram_messages` e `telegram_updates`,
todas com RLS ligado e sem policies: só o service role (as rotas do app) acessa.

### 2. Variáveis de ambiente (Vercel → Settings → Environment Variables)

| Variável | Onde pegar | Para que serve |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | BotFather → `/mybots` → bot → **API Token** | envia mensagens e valida a conexão |
| `TELEGRAM_WEBHOOK_SECRET` | você inventa (ex.: `openssl rand -hex 32`) | header `x-telegram-bot-api-secret-token`; sem ele qualquer um poderia chamar o webhook |
| `TELEGRAM_BOT_USERNAME` | opcional, padrão `remember6point_bot` | links `t.me/...` mostrados no app |
| `NEXT_PUBLIC_APP_URL` | já usado pelo app | links enviados pelo bot (`/entrar`, mensagens de assinatura) |

Marque as variáveis para **Production** (e Preview, se quiser testar em preview) e
faça um novo deploy — a Vercel só injeta env depois do redeploy. O token nunca vai
para o navegador: só as rotas de servidor leem `TELEGRAM_BOT_TOKEN`.

> A rota do webhook responde `503` enquanto `TELEGRAM_BOT_TOKEN` não existir e
> `401` quando `TELEGRAM_WEBHOOK_SECRET` existe e o header não bate.

### 3. Registrar o webhook (uma vez, depois de cada troca de domínio)

Com o deploy no ar, abra no navegador (ou use `curl`), trocando os valores:

```
https://api.telegram.org/bot<SEU_TOKEN>/setWebhook?url=https://SEU_DOMINIO/api/telegram/webhook&secret_token=<SEU_SECRET>
```

A resposta precisa ser `{"ok":true,"result":true,...}`. Para conferir:
`https://api.telegram.org/bot<SEU_TOKEN>/getWebhookInfo` (veja `url` e
`last_error_message`). Para remover: `/deleteWebhook`.

O Telegram exige HTTPS com certificado válido — o domínio da Vercel serve. Não use
uma URL de deployment de preview que possa ser apagada (mesmo motivo dos links de
e-mail no topo deste README).

### 4. Limites do plano free

- **Vercel Hobby**: a função do webhook tem `maxDuration = 60`, o mesmo teto do chat
  do app. O Telegram reenvia o update se a resposta demorar; o `update_id` é gravado
  em `telegram_updates` antes do processamento, então a mesma mensagem nunca vira
  dois nós nem duas respostas.
- **Groq free tier**: a conversa usa `openai/gpt-oss-120b` com até 6 passos de
  ferramentas por mensagem — cada mensagem do Telegram consome tokens do mesmo
  `GROQ_API_KEY` do app. Ao bater no limite, o bot passa para a próxima chave da
  Groq e, depois, para o Gemini/Cloudflare (ver "Provedores de IA e fallback").
- Só mensagens de **texto** são tratadas (fotos, áudio e figurinhas são ignorados).
- O `telegram_updates` cresce uma linha por mensagem recebida; são linhas minúsculas
  (um `bigint`), sem custo relevante no free tier.

## App Android (Capacitor)

O app Android é um **shell nativo** que carrega a própria versão web publicada
(`https://6point.vercel.app`, ou o domínio em `NEXT_PUBLIC_APP_URL`). Nada do
Next.js foi reescrito: SSR, server components, `proxy.ts`, rotas de API, Supabase
com cookies e integrações continuam rodando na Vercel. O celular é só mais um
cliente da mesma origem.

### Por que não `output: "export"`

O 6point depende de recursos que o export estático desliga (SSR, middleware,
rotas de API, cookies de sessão do Supabase). Congelar o app em arquivos estáticos
quebraria login, chat, agenda, billing e Telegram. Por isso o Capacitor roda em
modo `server.url`.

### Arquivos envolvidos

| Arquivo | Papel |
| --- | --- |
| `capacitor.config.ts` | `appId`, `appName`, domínio carregado, `webDir`, insets das barras |
| `capacitor-www/index.html` | página local de "sem conexão" (fallback offline) |
| `assets/` | ícone 1024 e splash 2732 gerados de `public/icon.svg` |
| `scripts/prepare-android-assets.mjs` | recria `assets/` a partir da marca |
| `scripts/android-toolchain.sh` | instala JDK 21 + Android SDK 36 sem root |
| `android/` | projeto nativo gerado pelo Capacitor (fonte, versionado) |
| `android/.../MainActivity.java` | único código nativo: botão voltar navega no histórico do site |

### Trocar o domínio carregado pelo app

O padrão é `https://6point.vercel.app`. Para usar domínio próprio:

```bash
CAPACITOR_SERVER_URL=https://seu-dominio.com npx cap sync android
```

e recompile. O domínio precisa ser HTTPS (o app não aceita tráfego em texto puro)
e precisa ser o mesmo que o Supabase usa em **Authentication → URL Configuration**.

### Compilar o APK de debug

Requisitos do Capacitor 8: Node 22+, JDK 21, Android SDK Platform 36 e Build Tools 36.

```bash
bash scripts/android-toolchain.sh          # baixa JDK 21 + SDK 36 em ~/android-toolchain
export JAVA_HOME=$HOME/android-toolchain/jdk21
export ANDROID_HOME=$HOME/android-toolchain/android-sdk
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"

npm install
node scripts/prepare-android-assets.mjs    # só quando a marca mudar
npm run android:apk                        # cap sync + gradlew assembleDebug
```

Saída: `android/app/build/outputs/apk/debug/app-debug.apk`.

Para assinar um APK de **release** (Play Store ou distribuição fora do debug) é
preciso um keystore próprio; o APK de debug usa a chave de debug do Android, que
serve para instalar por sideload mas não para publicar.

### Limitações conhecidas do shell

- **Web push (web-push) não funciona** no WebView do Android — o `PushSetup`
  continua funcionando no navegador/PWA. No app, os avisos são **notificações
  locais** agendadas pelo próprio aparelho (`lib/native-notifications.ts`,
  `@capacitor/local-notifications`): lembretes de 1 h antes e na hora, e os três
  horários da pergunta do dia, repetidos diariamente. O agendamento é refeito
  quando a agenda ou as preferências mudam e quando o app abre. Para push
  entregue com o app fechado e a agenda alterada no servidor seria preciso
  Firebase Cloud Messaging + plugin nativo.
- **Microfone do chat**: o reconhecimento de voz nativo exige a permissão
  `RECORD_AUDIO` (pedida na primeira vez). Negada, o botão explica e o chat
  digitado continua funcionando.
- **Checkout do Mercado Pago** abre no navegador do aparelho (links externos saem
  do app por segurança). Ao voltar, o app mantém a sessão; a confirmação aparece
  no retorno para `/app?checkout=retorno`.
- **Service worker/PWA install** não tem efeito dentro do app: o conteúdo já vem
  do servidor.
- O app precisa de internet para abrir; sem rede ele mostra a página local de
  fallback (`capacitor-www/index.html`).
