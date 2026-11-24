# 6point app

## Confirmação de e-mail (Supabase)

O app confirma o cadastro pelo endpoint `app/auth/confirm/route.ts`, que troca o
`token_hash` por uma sessão no servidor. Para o link do e-mail cair nele:

1. **Authentication → URL Configuration**
   - `Site URL`: a URL pública do app (ex.: `https://6point.vercel.app`).
   - `Redirect URLs`: inclua `https://SEU_DOMINIO/auth/confirm` e
     `https://SEU_DOMINIO/auth/callback` (e os equivalentes em `http://localhost:3000`).
2. **Authentication → Email Templates → Confirm signup**
   - Troque o link (`{{ .ConfirmationURL }}`) por:

     ```html
     <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/app">Confirmar e-mail</a>
     ```

Por que isso resolve a "página de erro da Supabase": com o template padrão o link
aponta para `https://<projeto>.supabase.co/auth/v1/verify`, então qualquer falha
(link expirado, já usado ou aberto em outro navegador/aparelho — o fluxo PKCE
depende de um cookie do navegador do cadastro) é renderizada pela própria Supabase.
Apontando para `/auth/confirm` a verificação acontece no app, sempre com redirect
para `/app` (sucesso) ou `/login?erro=...` com mensagem amigável.

Dicas extras: desative "email tracking" em provedores de e-mail customizados (ele
reescreve os links e consome o token) e, se os links chegarem expirados, aumente a
validade do OTP em **Authentication → Providers → Email**.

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
