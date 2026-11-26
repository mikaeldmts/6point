import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Política de Privacidade — 6point",
  description: "Como o 6point coleta, usa e protege seus dados.",
};

const sections: { title: string; body: string[] }[] = [
  {
    title: "1. O que coletamos",
    body: [
      "Conta: nome, e-mail e senha (armazenada apenas como hash criptográfico).",
      "Conteúdo que você cria: mensagens com o agente, compromissos da agenda e nós do grafo de memória (o \"neural graph\").",
      "Integrações que você autoriza: se você vincula o Telegram, guardamos o ID do seu chat para enviar lembretes; se você ativa as notificações push do navegador, guardamos a assinatura do dispositivo (endpoint e chaves) — sem nenhum dado pessoal nela.",
      "Uso do sistema: registros técnicos mínimos (cotas consumidas, data das requisições) para controlar seu limite e melhorar o serviço.",
    ],
  },
  {
    title: "2. O que NÃO coletamos",
    body: [
      "Não vendemos, alugamos nem compartilhamos seus dados com anunciantes ou corretores de dados.",
      "Não usamos rastreadores de publicidade. Cookies e armazenamento local servem apenas para manter você autenticado e lembrar preferências do app.",
    ],
  },
  {
    title: "3. Como usamos seus dados",
    body: [
      "Para responder suas mensagens com o agente de IA e memorizar o que você pediu para lembrar.",
      "Para enviar lembretes da sua agenda — pelo Telegram e/ou notificações push — nos horários que você configurou (resumo do dia e 1 hora antes de cada compromisso).",
      "Para calcular seu consumo de cota e evitar abusos.",
    ],
  },
  {
    title: "4. Compartilhamento com provedores",
    body: [
      "Hospedagem e banco de dados (Supabase, Vercel) e o provedor do modelo de IA processam dados apenas para operar o serviço, sob contrato de processamento de dados.",
      "Se você vinculou o Telegram, as mensagens de lembrete são entregues pela infraestrutura do Telegram.",
    ],
  },
  {
    title: "5. Seus direitos (LGPD)",
    body: [
      "Você pode acessar, corrigir e excluir seus dados a qualquer momento: o conteúdo da sua conta pode ser apagado pelo próprio app, e a exclusão da conta remove perfil, memória, agenda e assinaturas de push.",
      "Para revogar o Telegram, basta desvincular no app; para desligar o push, remova a permissão nas configurações do navegador.",
      "Pedidos adicionais de privacidade podem ser feitos pelo e-mail de contato do responsável pelo serviço.",
    ],
  },
  {
    title: "6. Segurança",
    body: [
      "Tráfego sempre em HTTPS, senhas com hash, chaves de serviço fora do navegador e acesso ao banco controlado por Row Level Security (cada usuário só enxerga os próprios dados).",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main className="min-h-[100dvh] bg-void px-4 py-10 text-ink">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <Link href="/" className="text-sm font-semibold text-accent hover:underline">
          ← Voltar para o 6point
        </Link>
        <h1 className="text-3xl font-bold">Política de Privacidade</h1>
        <p className="text-sm opacity-70">
          Última atualização: 26 de novembro de 2026. Em resumo: seus dados são
          seus — usamos o mínimo necessário para o app funcionar e não
          compartilhamos com ninguém além dos provedores que operam o serviço.
        </p>

        <div className="flex flex-col gap-6">
          {sections.map((section) => (
            <section key={section.title} className="rounded-2xl border border-line bg-surface p-5">
              <h2 className="mb-2 text-lg font-bold">{section.title}</h2>
              <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed opacity-90">
                {section.body.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <Link href="/terms" className="text-sm font-semibold text-accent hover:underline">
          Ver os Termos de Uso →
        </Link>
      </div>
    </main>
  );
}
