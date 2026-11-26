import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Termos de Uso — 6point",
  description: "Regras de uso do 6point: conta, cota, conteúdo e responsabilidade.",
};

const sections: { title: string; body: string[] }[] = [
  {
    title: "1. Aceitação dos termos",
    body: [
      "Ao criar uma conta ou usar o 6point, você concorda com estes Termos de Uso e com a Política de Privacidade. Se não concorda, não utilize o serviço.",
    ],
  },
  {
    title: "2. Conta e responsabilidade",
    body: [
      "Você é responsável por manter sua senha em segurança e por toda atividade feita na sua conta.",
      "É uma conta por pessoa. Compartilhar credenciais ou usar o serviço para revender acesso não é permitido.",
    ],
  },
  {
    title: "3. Cotas e uso justo",
    body: [
      "O serviço funciona com APIs de IA e infraestrutura com limites de uso. Cada conta tem uma cota de mensagens, configurável pelo administrador; ao atingi-la, o uso é pausado até a renovação ou aumento da cota.",
      "Tentativas de contornar limites (múltiplas contas, automação abusiva, engenharia reversa das APIs) podem levar à suspensão da conta.",
    ],
  },
  {
    title: "4. Uso aceitável",
    body: [
      "É proibido usar o 6point para conteúdo ilegal, assédio, malware, ou para gerar material que viole direitos de terceiros ou as políticas dos provedores de IA.",
    ],
  },
  {
    title: "5. Conteúdo gerado por IA",
    body: [
      "As respostas do agente e os lembretes são gerados automaticamente e podem conter erros. Confirme informações importantes antes de agir com base nelas.",
      "Você mantém a propriedade do conteúdo que cria no app; nos concedemos apenas a licença necessária para armazená-lo e processá-lo para o serviço funcionar.",
    ],
  },
  {
    title: "6. Notificações e integrações",
    body: [
      "Lembretes de agenda são enviados por Telegram (se você vinculou) e por notificações push do navegador (se você ativou). Você pode desativar cada canal quando quiser.",
      "Entregamos os lembretes com cuidado, mas não garantimos entrega instantânea — dependem da rede, do navegador e do Telegram.",
    ],
  },
  {
    title: "7. Disponibilidade e alterações",
    body: [
      "Buscamos manter o serviço disponível, mas ele é oferecido \"no estado em que se encontra\", sem garantia de funcionamento ininterrupto.",
      "Podemos atualizar estes termos; mudanças relevantes serão comunicadas no app. Ao continuar usando após a mudança, você aceita a versão nova.",
    ],
  },
  {
    title: "8. Encerramento",
    body: [
      "Você pode excluir sua conta a qualquer momento. Podemos suspender contas que violem estes termos, avisando quando possível.",
    ],
  },
];

export default function TermsPage() {
  return (
    <main className="min-h-[100dvh] bg-void px-4 py-10 text-ink">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <Link href="/" className="text-sm font-semibold text-accent hover:underline">
          ← Voltar para o 6point
        </Link>
        <h1 className="text-3xl font-bold">Termos de Uso</h1>
        <p className="text-sm opacity-70">
          Última atualização: 26 de novembro de 2026. Em resumo: use o 6point
          com a sua conta, respeite a cota e lembre-se de que as respostas de IA
          podem errar.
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

        <Link href="/privacy" className="text-sm font-semibold text-accent hover:underline">
          Ver a Política de Privacidade →
        </Link>
      </div>
    </main>
  );
}
