/**
 * E-mail de confirmação de cadastro.
 *
 * HTML simples e escuro, no mesmo clima do app, com link em texto como fallback
 * (clientes de e-mail que bloqueiam botão/HTML continuam funcionando).
 */
export function confirmationEmail(link: string) {
  const subject = "Confirme seu cadastro no 6point";

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:32px 16px;background:#08080b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#101016;border:1px solid #23232e;border-radius:20px;">
      <tr>
        <td style="padding:32px 28px;">
          <p style="margin:0 0 20px;font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:#8b8b9a;">6point</p>
          <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#f4f4f7;">Confirme seu e-mail</h1>
          <p style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#a8a8b8;">
            Falta um passo para abrir seu segundo cérebro. Clique no botão abaixo para confirmar
            a conta e começar a guardar suas ideias por emoção.
          </p>
          <a href="${link}" style="display:inline-block;padding:14px 22px;border-radius:12px;background:#f4f4f7;color:#08080b;font-size:14px;font-weight:600;text-decoration:none;">
            Confirmar e-mail
          </a>
          <p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#8b8b9a;">
            O link vale por 24 horas e só pode ser usado uma vez. Se o botão não funcionar, copie
            e cole este endereço no navegador:<br />
            <span style="color:#a8a8b8;word-break:break-all;">${link}</span>
          </p>
          <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#6d6d7c;">
            Se você não criou esta conta, ignore este e-mail — nada será ativado.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `Confirme seu e-mail no 6point

Abra o link para confirmar a conta (vale 24 horas, uso único):
${link}

Se você não criou esta conta, ignore este e-mail.`;

  return { subject, html, text };
}

/** E-mail de redefinição de senha disparado pelo painel admin. */
export function passwordResetEmail(link: string) {
  const subject = "Crie uma nova senha no 6point";

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:32px 16px;background:#08080b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#101016;border:1px solid #23232e;border-radius:20px;">
      <tr>
        <td style="padding:32px 28px;">
          <p style="margin:0 0 20px;font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:#8b8b9a;">6point</p>
          <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#f4f4f7;">Crie uma nova senha</h1>
          <p style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#a8a8b8;">
            O administrador do 6point liberou uma redefinição de senha para a sua conta. Clique no
            botão abaixo para escolher uma senha nova e voltar ao seu mapa neural.
          </p>
          <a href="${link}" style="display:inline-block;padding:14px 22px;border-radius:12px;background:#f4f4f7;color:#08080b;font-size:14px;font-weight:600;text-decoration:none;">
            Criar nova senha
          </a>
          <p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#8b8b9a;">
            O link vale por 1 hora e só pode ser usado uma vez. Se o botão não funcionar, copie e
            cole este endereço no navegador:<br />
            <span style="color:#a8a8b8;word-break:break-all;">${link}</span>
          </p>
          <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#6d6d7c;">
            Se você não pediu isso, ignore este e-mail: sua senha atual continua valendo.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `Crie uma nova senha no 6point

O administrador liberou uma redefinição de senha para a sua conta. Abra o link (vale 1 hora, uso único):
${link}

Se você não pediu isso, ignore este e-mail.`;

  return { subject, html, text };
}
