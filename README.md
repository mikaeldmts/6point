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
