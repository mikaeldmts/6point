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
