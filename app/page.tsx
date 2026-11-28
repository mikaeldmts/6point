import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { getSystemSettings } from "@/lib/settings";
import { resolveLogoUrl } from "@/lib/branding";
import { formatPrice } from "@/lib/format";
import EmotionAvatar from "@/components/EmotionAvatar";
import ThemeToggle from "@/components/ThemeToggle";
import CookieNotice from "@/components/CookieNotice";
import { Heart, Rainbow, Sparkle, Sprinkle, Squiggle, Sticker } from "@/components/Doodles";
import {
  ArrowLeftIcon,
  BrainIcon,
  InstagramIcon,
  LinkIcon,
  SparkIcon,
  SpeakerIcon,
  TelegramIcon,
  WaveIcon,
} from "@/components/icons";
import { EMOTION_REGIONS, TOTAL_EMOTIONS } from "@/lib/emotions";

export const dynamic = "force-dynamic";

const features = [
  {
    icon: BrainIcon,
    title: "Memória permanente",
    text: "Nada de janela de contexto: tudo que você conta vira memória de longo prazo. Volte em um mês e a IA ainda lembra — sem você repetir nada.",
  },
  {
    icon: SparkIcon,
    title: "Memória com energia",
    text: "Cada assunto guarda também o sentimento — amor, medo, orgulho, saudade. A IA lê o tom do que você conta e colore o mapa.",
  },
  {
    icon: LinkIcon,
    title: "Ajuda no dia a dia",
    text: "Contas a pagar e a receber, vencimentos, prazos, metas, trabalho e família: organize a vida prática conversando.",
  },
];

const memoryHighlights = [
  {
    title: "Lembra de tudo, sem prazo",
    text: "Nomes, datas, gostos, histórias e decisões. Antes de responder, a IA consulta o mapa inteiro — não só as últimas mensagens.",
    accent: "#a78bfa",
  },
  {
    title: "Contas a pagar e a receber",
    text: "Diga os valores e os vencimentos: o agente guarda cada conta, responde quando você perguntar e lembra do que está pendente.",
    accent: "#34d399",
  },
  {
    title: "Sentimento + praticidade",
    text: "O tom emocional continua guardado em cada memória — mas o foco não é só sentimento: é a sua vida inteira, do dinheiro ao afeto.",
    accent: "#7dd3fc",
  },
];

/** Pequeno PRNG determinístico para as posições das constelações. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VIEW = { w: 420, h: 280 };

// Projeção 2D das constelações: cada região vira um aglomerado com satélites.
const clusters = EMOTION_REGIONS.map((region, index) => {
  const cx = VIEW.w / 2 + region.anchor[0] * 1.55 + region.anchor[2] * 0.3;
  const cy = 150 - region.anchor[1] * 1.32 - region.anchor[2] * 0.16;
  const random = seeded(9173 + index * 131);
  const spread = 12 + region.emotions.length * 0.42;

  const satellites = Array.from({ length: 6 }, (_, i) => {
    const angle = random() * Math.PI * 2;
    const distance = spread * (0.45 + random() * 0.75);
    return {
      x: cx + Math.cos(angle) * distance,
      y: cy + Math.sin(angle) * distance * 0.85,
      r: 1 + random() * 1.5,
      delay: `${(i * 0.45 + random()).toFixed(2)}s`,
    };
  });

  return {
    id: region.id,
    label: region.label,
    color: region.color,
    area: region.area,
    emotions: region.emotions,
    cx,
    cy,
    r: 4.8 + region.emotions.length / 7,
    satellites,
  };
});

const clusterById = new Map(clusters.map((cluster) => [cluster.id, cluster]));

const previewLinks: [string, string][] = [
  ["amor", "gratidao"],
  ["alegria", "humor"],
  ["medo", "ansiedade"],
  ["tristeza", "saudade"],
  ["calma", "esperanca"],
  ["raiva", "paixao"],
  ["vergonha", "amor"],
  ["curiosidade", "esperanca"],
  ["confianca", "alegria"],
  ["saudade", "amor"],
  ["tedio", "calma"],
  ["paixao", "amor"],
];

const marqueeEmotions = EMOTION_REGIONS.flatMap((region, regionIndex) =>
  region.emotions.slice(0, 8).map((emotion) => ({
    emotion,
    color: region.color,
    key: `${regionIndex}-${emotion}`,
  })),
);

export default async function LandingPage() {
  const user = await getAuthUser();
  if (user) redirect("/app");

  const settings = await getSystemSettings();
  const logoUrl = resolveLogoUrl(settings.logo_url);
  const offer = settings.free_trial_enabled
    ? `1 dia grátis · depois ${formatPrice(settings.subscription_price)}/mês`
    : `Acesso por ${formatPrice(settings.subscription_price)}/mês`;

  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-void">
      {/* grid background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--color-line-bright) 1px, transparent 1px), linear-gradient(to bottom, var(--color-line-bright) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
          maskImage: "radial-gradient(ellipse at center, black 40%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse at center, black 40%, transparent 75%)",
        }}
      />
      {/* auroras emocionais respirando */}
      <div className="pointer-events-none absolute left-1/2 top-[-280px] h-[600px] w-[600px] -translate-x-1/2 rounded-full bg-[#8b5cf6]/[0.14] blur-[140px] animate-aurora" />
      <div className="pointer-events-none absolute -left-40 top-[220px] h-[400px] w-[400px] rounded-full bg-[#a78bfa]/[0.10] blur-[130px] animate-aurora-slow" />
      <div className="pointer-events-none absolute -right-32 top-[120px] h-[400px] w-[400px] rounded-full bg-[#38bdf8]/[0.08] blur-[130px] animate-aurora-slow" />
      <div className="pointer-events-none absolute bottom-[-220px] right-[10%] h-[400px] w-[400px] rounded-full bg-[#fbbf24]/[0.06] blur-[140px] animate-aurora" />

      <header className="animate-fade-in relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="group flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logoUrl}
            alt="6point"
            className="h-8 w-8 rounded-md object-cover ring-1 ring-line-bright transition duration-500 group-hover:ring-line-bright"
          />
          <span className="text-sm font-semibold tracking-[0.34em] text-ink uppercase">6point</span>
        </Link>
        <nav className="flex items-center gap-2 text-sm">
          <a
            href="https://t.me/remember6point_bot"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-mist transition hover:text-ink sm:inline-flex"
          >
            <TelegramIcon className="h-3.5 w-3.5" />
            Telegram
          </a>
          <Link href="/login" className="rounded-lg px-3 py-2 text-mist transition hover:text-ink">
            Entrar
          </Link>
          <ThemeToggle />
          <Link
            href="/login"
            className="sheen toon-btn relative overflow-hidden rounded-xl bg-ink px-4 py-2 font-semibold text-void"
          >
            Criar conta
          </Link>
        </nav>
      </header>

      <section className="relative z-10 mx-auto mt-10 max-w-6xl px-6 text-center">
        <Sprinkle className="opacity-80" />
        <span className="toon-sticker animate-slide-up inline-flex items-center gap-2 rounded-full bg-panel px-3 py-1 font-mono text-[10.5px] font-bold tracking-wide text-ink uppercase">
          <EmotionAvatar region="alegria" size={16} lazy followPointer label="" />
          {offer}
          <Sparkle className="h-3 w-3 text-accent-2" />
        </span>

        <div className="animate-slide-up stagger-1 relative mx-auto mt-8 flex h-24 w-24 items-center justify-center">
          <Rainbow className="animate-bob absolute -top-6 -left-16 hidden h-16 w-24 sm:block" />
          <Heart className="heart-pop absolute -right-12 top-1 h-5 w-5 text-sky-400" />
          <Sparkle className="animate-twinkle absolute -left-10 bottom-0 h-4 w-4 text-amber-400" />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-2 rounded-full bg-[#38bdf8]/25 blur-2xl"
          />
          <EmotionAvatar
            region="curiosidade"
            size={96}
            followPointer
            glow
            label="Avatar do agente 6point"
          />
        </div>

        <h1 className="animate-slide-up stagger-1 mx-auto mt-3 max-w-3xl text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
          Um segundo cérebro que{" "}
          <span className="rainbow-text font-extrabold">lembra de tudo</span>
          <Squiggle className="mx-auto mt-2 h-2.5 w-28 text-[#0ea5e9]" />
        </h1>

        <p className="animate-slide-up stagger-2 mx-auto mt-6 max-w-2xl text-balance text-base leading-relaxed text-mist">
          Converse com uma IA que guarda cada fato, pessoa e projeto — e nunca esquece. O que você
          conta hoje continua disponível daqui a um ano, organizado por sentimento e pronto para
          ajudar no dia a dia: contas a pagar e a receber, prazos, trabalho, metas e o resto da vida.
        </p>

        <div className="animate-slide-up stagger-3 mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/login"
            className="sheen toon-btn group relative w-full overflow-hidden rounded-xl bg-gradient-to-r from-[#0ea5e9] to-[#7c3aed] px-7 py-3.5 text-[15px] font-semibold tracking-tight text-white shadow-[0_8px_24px_-8px_rgba(59,130,246,0.55)] transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-8px_rgba(59,130,246,0.65)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38bdf8] active:translate-y-0 sm:w-auto"
          >
            <span className="relative z-10 flex items-center justify-center gap-2">
              Começar grátis
              <ArrowLeftIcon className="h-4 w-4 rotate-180 transition-transform duration-200 group-hover:translate-x-0.5" />
            </span>
          </Link>
          <Link
            href="/login"
            className="toon-pop w-full rounded-xl border-2 border-line bg-panel px-6 py-3 text-sm font-medium text-ink hover:bg-panel-2 sm:w-auto"
          >
            Já tenho conta
          </Link>
        </div>

        <div className="animate-slide-up stagger-4 mx-auto mt-8 flex max-w-lg flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono text-[10.5px] tracking-wide text-mist/60 uppercase">
          <span>
            <span className="text-ink">∞</span> memórias
          </span>
          <span className="h-1 w-1 rounded-full bg-line" />
          <span>
            <span className="text-ink">{TOTAL_EMOTIONS}</span> sentimentos
          </span>
          <span className="h-1 w-1 rounded-full bg-line" />
          <span>
            <span className="text-ink">{EMOTION_REGIONS.length}</span> constelações
          </span>
          <span className="h-1 w-1 rounded-full bg-line" />
          <span>
            <span className="text-ink">∞</span> conexões
          </span>
        </div>
      </section>

      {/* destaque: memória de longo prazo + usos práticos */}
      <section className="relative z-10 mx-auto mt-14 max-w-5xl px-6">
        <div className="toon-card relative overflow-hidden rounded-3xl bg-panel/80 p-6 backdrop-blur sm:p-8 [background-image:radial-gradient(ellipse_at_top,rgba(217,70,239,0.16),transparent_62%)]">
          <div className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-[#a78bfa]/[0.12] blur-[90px] animate-aurora" />
          <div className="pointer-events-none absolute -bottom-28 -right-20 h-56 w-56 rounded-full bg-[#34d399]/[0.08] blur-[90px] animate-aurora-slow" />

          <div className="relative flex flex-col items-center gap-2.5 text-center">
            <span className="font-mono text-[10px] tracking-[0.28em] text-mist/50 uppercase">
              memória de longo prazo
            </span>
            <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
              Outros chats esquecem. O 6point acumula.
            </h2>
            <p className="max-w-2xl text-balance text-sm leading-relaxed text-mist">
              A maioria das IAs só enxerga a conversa de agora e recomeça do zero amanhã. Aqui, tudo
              que você fala — uma preferência, o nome de alguém, uma conta a pagar, uma meta — vira
              memória permanente. Volte em uma semana, um mês ou um ano: continua lá, com o
              sentimento e as conexões daquele assunto.
            </p>
          </div>

          <div className="relative mt-7 grid gap-2.5 sm:grid-cols-3">
            {memoryHighlights.map((highlight) => (
              <div
                key={highlight.title}
                className="toon-pop group relative overflow-hidden rounded-2xl border-2 border-line bg-panel/70 p-4 hover:bg-panel"
                style={{ borderColor: `${highlight.accent}22` }}
              >
                <span
                  className="pointer-events-none absolute -right-8 -top-8 h-20 w-20 rounded-full opacity-20 blur-2xl transition-opacity duration-500 group-hover:opacity-50"
                  style={{ backgroundColor: highlight.accent }}
                />
                <div className="relative flex items-center gap-2">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: highlight.accent, boxShadow: `0 0 8px ${highlight.accent}` }}
                  />
                  <h3 className="text-[12.5px] font-semibold text-ink">{highlight.title}</h3>
                </div>
                <p className="relative mt-2 text-[11.5px] leading-relaxed text-mist">
                  {highlight.text}
                </p>
              </div>
            ))}
          </div>

          <p className="relative mt-5 text-center font-mono text-[10px] tracking-wide text-mist/55 uppercase">
            memória total · não só sentimentos
          </p>
        </div>
      </section>

      {/* destaque: conversa por voz em streaming */}
      <section className="relative z-10 mx-auto mt-16 max-w-5xl px-6">
        <div className="toon-card relative overflow-hidden rounded-3xl bg-panel/80 p-6 backdrop-blur sm:p-8 [background-image:radial-gradient(ellipse_at_top_right,rgba(56,189,248,0.16),transparent_62%)]">
          <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#38bdf8]/[0.12] blur-[90px] animate-aurora" />
          <div className="pointer-events-none absolute -bottom-28 -left-24 h-56 w-56 rounded-full bg-[#a78bfa]/[0.08] blur-[90px] animate-aurora-slow" />

          <div className="relative grid gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#38bdf8]/35 bg-[#38bdf8]/10 px-3 py-1 font-mono text-[10px] tracking-[0.2em] text-accent-2 uppercase">
                <WaveIcon className="h-3.5 w-3.5" />
                novo · voice streaming
              </span>

              <h2 className="mt-5 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
                Fale. Ela ouve, pensa e responde em voz alta.
              </h2>
              <p className="mt-3 max-w-md text-balance text-sm leading-relaxed text-mist">
                O modo voz transforma o chat em uma conversa de mãos livres: o microfone abre, a IA
                responde e a fala é reproduzida{" "}
                <span className="text-ink">frase a frase, conforme o texto chega no stream</span> —
                sem esperar a resposta inteira ficar pronta.
              </p>

              <ul className="mt-5 space-y-2.5">
                {[
                  "Ouço, penso, falo e volto a ouvir — sem tocar em nada, no navegador e no app Android.",
                  "A voz começa no primeiro pedaço da resposta, em vez de esperar o fim da geração.",
                  "Fale por cima para interromper: a fala e a geração param na hora.",
                  "Grátis e no próprio aparelho — nenhum serviço de voz pago e nenhuma chamada extra de IA.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-xs leading-relaxed text-mist">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#38bdf8] shadow-[0_0_8px_#38bdf8]" />
                    {item}
                  </li>
                ))}
              </ul>

              <div className="mt-6 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/login"
                  className="sheen group relative inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#0ea5e9] to-[#7c3aed] px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110 sm:w-auto"
                >
                  <WaveIcon className="relative z-10 h-4 w-4" />
                  <span className="relative z-10">Experimentar o modo voz</span>
                </Link>
                <span className="font-mono text-[10px] tracking-wide text-mist/55 uppercase">
                  incluso na sua conta · sem custo de voz
                </span>
              </div>
            </div>

            {/* mock da tela de modo voz */}
            <div className="relative overflow-hidden rounded-2xl border border-line/70 bg-void/70 p-4 shadow-xl shadow-black/50">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-mono text-[9px] tracking-[0.18em] text-mist/60 uppercase">
                  <WaveIcon className="h-3.5 w-3.5 text-accent-2" />
                  modo voz · mãos livres
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[9px] text-mist/45 uppercase">
                  <span className="dot-pulse h-1 w-1 rounded-full bg-emerald-400" /> ao vivo
                </span>
              </div>

              <div className="relative flex h-44 items-center justify-center">
                <span
                  aria-hidden
                  className="voice-halo absolute h-28 w-28 rounded-full bg-[#38bdf8]/25 blur-2xl"
                />
                <span
                  aria-hidden
                  className="voice-ring absolute h-32 w-32 rounded-full border border-[#38bdf8]/40"
                />
                <span
                  aria-hidden
                  className="voice-ring absolute h-32 w-32 rounded-full border border-[#a78bfa]/30"
                  style={{ animationDelay: "0.9s" }}
                />
                <div className="voice-orb relative flex h-24 w-24 items-center justify-center gap-[3px] rounded-full border-2 border-line/70 bg-panel/70 text-accent-2">
                  {[4, 7, 9, 6, 3].map((height, index) => (
                    <span
                      key={index}
                      className="voice-bar w-[2px] rounded-full bg-current opacity-70"
                      style={{ height: `${height * 4}px`, animationDelay: `${index * 0.12}s` }}
                    />
                  ))}
                </div>
              </div>

              <p className="text-center font-mono text-[9px] tracking-wide text-mist/50 uppercase">
                falando · frase 2 de 3
              </p>

              <div className="mt-4 space-y-2">
                <div className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-[11px] leading-relaxed text-void">
                  Marca o dentista amanhã às 9h.
                </div>
                <div className="w-fit max-w-[92%] rounded-2xl rounded-bl-sm border border-line bg-panel px-3 py-2 text-[11px] leading-relaxed text-mist">
                  Feito. <span className="text-ink">Amanhã às 9h</span> está na agenda — e eu te lembro
                  uma hora antes.
                  <span className="mt-1.5 flex items-center gap-1.5 text-[10px] text-mist/50">
                    <SpeakerIcon className="h-3 w-3" /> lendo em voz alta agora
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* destaque: bot do Telegram */}
      <section className="relative z-10 mx-auto mt-16 max-w-5xl px-6">
        <div className="toon-card relative overflow-hidden rounded-3xl bg-panel/80 p-6 backdrop-blur sm:p-8 [background-image:radial-gradient(ellipse_at_top_left,rgba(34,158,217,0.16),transparent_62%)]">
          <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#229ED9]/[0.12] blur-[90px] animate-aurora" />
          <div className="pointer-events-none absolute -bottom-28 -left-24 h-56 w-56 rounded-full bg-[#a78bfa]/[0.08] blur-[90px] animate-aurora-slow" />

          <div className="relative grid gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#229ED9]/35 bg-[#229ED9]/10 px-3 py-1 font-mono text-[10px] tracking-[0.2em] text-accent-2 uppercase">
                <TelegramIcon className="h-3.5 w-3.5" />
                novo canal
              </span>

              <h2 className="mt-5 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
                Seu segundo cérebro também vive no Telegram
              </h2>
              <p className="mt-3 max-w-md text-balance text-sm leading-relaxed text-mist">
                Converse com{" "}
                <span className="font-mono text-[13px] text-ink">@remember6point_bot</span> pelo
                celular, sem abrir o app. É o mesmo agente, com a mesma memória: tudo que você conta
                por lá cai no seu mapa com sentimento, cor e conexões.
              </p>

              <ul className="mt-5 space-y-2.5">
                {[
                  "Mesma IA e mesmo cérebro do app — não é um chat separado.",
                  "Vincule a conta em Configurações → Telegram, com um código de 15 minutos.",
                  "Use /entrar para receber um link mágico e abrir o mapa no navegador.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-xs leading-relaxed text-mist">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#229ED9] shadow-[0_0_8px_#229ED9]" />
                    {item}
                  </li>
                ))}
              </ul>

              <div className="mt-6 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                <a
                  href="https://t.me/remember6point_bot"
                  target="_blank"
                  rel="noreferrer"
                  className="sheen group relative inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-[#229ED9] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1e8fc5] sm:w-auto"
                >
                  <TelegramIcon className="relative z-10 h-4 w-4" />
                  <span className="relative z-10">Abrir @remember6point_bot</span>
                </a>
                <span className="font-mono text-[10px] tracking-wide text-mist/55 uppercase">
                  grátis · incluso na sua conta
                </span>
              </div>
            </div>

            {/* mock do chat no Telegram */}
            <div className="relative overflow-hidden rounded-2xl border border-line/70 bg-void/70 shadow-xl shadow-black/50">
              <div className="flex items-center gap-2.5 border-b border-line/70 bg-panel/50 px-3.5 py-2.5">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[#229ED9]/15 text-accent-2">
                  <TelegramIcon className="h-4 w-4" />
                </span>
                <div className="leading-tight">
                  <p className="text-[11px] font-medium text-ink">6point</p>
                  <p className="font-mono text-[9px] text-mist/60">@remember6point_bot · bot</p>
                </div>
                <span className="ml-auto flex items-center gap-1.5 font-mono text-[9px] text-mist/45 uppercase">
                  <span className="dot-pulse h-1 w-1 rounded-full bg-emerald-400" /> online
                </span>
              </div>

              <div className="space-y-2.5 p-3.5">
                <div className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-sm bg-[#229ED9] px-3 py-2 text-[11px] leading-relaxed text-ink">
                  Comecei a correr de manhã. Tô me sentindo leve.
                </div>
                <div className="w-fit max-w-[92%] rounded-2xl rounded-bl-sm border border-line bg-panel px-3 py-2 text-[11px] leading-relaxed text-mist">
                  Guardei. Isso entrou em{" "}
                  <span className="text-ink">alegria</span> e{" "}
                  <span className="text-ink">orgulho</span> — constelação amarela. Quer que eu conecte
                  com a memória da academia?
                  <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-ink-soft">
                      <span className="h-1 w-1 rounded-full bg-[#fbbf24]" /> alegria
                    </span>
                    <span className="flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-ink-soft">
                      <span className="h-1 w-1 rounded-full bg-[#f97316]" /> orgulho
                    </span>
                    <span className="text-mist/50">· salvo no mapa</span>
                  </span>
                </div>
                <div className="ml-auto flex w-fit items-center gap-1 rounded-2xl rounded-br-sm bg-[#229ED9]/70 px-3 py-2">
                  <span className="thinking-dot h-1 w-1 rounded-full bg-ink-soft" />
                  <span
                    className="thinking-dot h-1 w-1 rounded-full bg-ink-soft"
                    style={{ animationDelay: "0.18s" }}
                  />
                  <span
                    className="thinking-dot h-1 w-1 rounded-full bg-ink-soft"
                    style={{ animationDelay: "0.36s" }}
                  />
                </div>
                <p className="pt-1 text-center font-mono text-[9px] tracking-wide text-mist/40 uppercase">
                  mesmo cérebro · outro lugar
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* preview card: mapa de constelações + conversa */}
      <section className="relative z-10 mx-auto mt-14 max-w-5xl px-6">
        <div className="glass animate-slide-up stagger-4 overflow-hidden rounded-2xl p-3 shadow-2xl shadow-black/80">
          <div className="overflow-hidden rounded-xl border border-line/70 bg-void">
            <div className="flex h-9 items-center gap-1.5 border-b border-line/70 px-4">
              <span className="h-2 w-2 rounded-full bg-surface-2" />
              <span className="h-2 w-2 rounded-full bg-surface-2" />
              <span className="h-2 w-2 rounded-full bg-surface-2" />
              <span className="ml-3 font-mono text-[10px] tracking-widest text-mist/60 uppercase">
                6point / mapa emocional
              </span>
              <span className="ml-auto flex items-center gap-1.5 font-mono text-[9px] text-mist/50 uppercase">
                <span className="dot-pulse h-1 w-1 rounded-full bg-emerald-400" /> ao vivo
              </span>
            </div>
            <div className="grid gap-px bg-line/60 md:grid-cols-2">
              <div className="relative h-[300px] overflow-hidden bg-[radial-gradient(circle_at_50%_45%,rgba(139,92,246,0.12),transparent_68%)]">
                <svg viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} className="h-full w-full">
                  <defs>
                    <filter id="dot-glow" x="-90%" y="-90%" width="280%" height="280%">
                      <feGaussianBlur stdDeviation="5" />
                    </filter>
                  </defs>

                  {/* anel orbital lento */}
                  <g className="orbit-spin" opacity="0.28">
                    <ellipse
                      cx={VIEW.w / 2}
                      cy={150}
                      rx="176"
                      ry="104"
                      fill="none"
                      stroke="url(#orbit)"
                      strokeWidth="0.8"
                      strokeDasharray="1 8"
                    />
                  </g>
                  <defs>
                    <linearGradient id="orbit" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#ff5f8f" stopOpacity="0.7" />
                      <stop offset="50%" stopColor="#a78bfa" stopOpacity="0.5" />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.7" />
                    </linearGradient>
                  </defs>

                  {/* conexões coloridas por energia */}
                  <g strokeWidth="1" fill="none">
                    {previewLinks.map(([fromId, toId]) => {
                      const from = clusterById.get(fromId);
                      const to = clusterById.get(toId);
                      if (!from || !to) return null;
                      return (
                        <line
                          key={`${fromId}-${toId}`}
                          className="dash-flow"
                          x1={from.cx}
                          y1={from.cy}
                          x2={to.cx}
                          y2={to.cy}
                          stroke={from.color}
                          strokeOpacity="0.5"
                        />
                      );
                    })}
                  </g>

                  {/* constelações: halo + satélites + núcleo */}
                  <g>
                    {clusters.map((cluster, index) => (
                      <g key={cluster.id}>
                        <circle
                          cx={cluster.cx}
                          cy={cluster.cy}
                          r={cluster.r * 3.2}
                          fill={cluster.color}
                          fillOpacity="0.12"
                          filter="url(#dot-glow)"
                        />
                        <circle
                          className="ring-pulse"
                          cx={cluster.cx}
                          cy={cluster.cy}
                          r={cluster.r * 1.4}
                          fill="none"
                          stroke={cluster.color}
                          strokeWidth="0.9"
                          style={{ animationDelay: `${index * 0.37}s` }}
                        />
                        {cluster.satellites.map((satellite, satelliteIndex) => (
                          <circle
                            key={satelliteIndex}
                            cx={satellite.x}
                            cy={satellite.y}
                            r={satellite.r}
                            fill={cluster.color}
                            fillOpacity="0.7"
                          />
                        ))}
                        <circle
                          cx={cluster.cx}
                          cy={cluster.cy}
                          r={cluster.r}
                          fill={cluster.color}
                          fillOpacity="0.95"
                        />
                        <circle
                          cx={cluster.cx - cluster.r * 0.25}
                          cy={cluster.cy - cluster.r * 0.3}
                          r={cluster.r * 0.3}
                          fill="#fff"
                          fillOpacity="0.55"
                        />
                      </g>
                    ))}
                  </g>
                </svg>

                <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-x-2 gap-y-1">
                  {clusters.slice(0, 5).map((cluster) => (
                    <span
                      key={cluster.id}
                      className="flex items-center gap-1 font-mono text-[8.5px] tracking-wide text-mist/70 uppercase"
                    >
                      <span
                        className="h-1 w-1 rounded-full"
                        style={{ backgroundColor: cluster.color }}
                      />
                      {cluster.label.split(" ")[0]}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-3 bg-panel/40 p-4 text-left">
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-[11px] text-void">
                  Sinto falta da minha cidade natal.
                </div>
                <div className="w-fit max-w-[92%] rounded-2xl rounded-bl-sm border border-line bg-panel px-3 py-2 text-[11px] leading-relaxed text-mist">
                  Guardei isso. É uma lembrança afetiva com saudade — ela foi morar na constelação
                  azul, junto com as outras memórias de casa.
                  <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-ink-soft">
                      <span className="h-1 w-1 rounded-full bg-[#6366f1]" /> saudade
                    </span>
                    <span className="flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-ink-soft">
                      <span className="h-1 w-1 rounded-full bg-[#ff5f8f]" /> afeto
                    </span>
                    <span className="text-mist/50">· 2 conexões</span>
                  </span>
                </div>
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-[11px] text-void">
                  A meta do app novo me deixa animado.
                </div>
                <div className="flex items-center gap-2 overflow-hidden rounded-xl border border-line/70 bg-void/60 px-2.5 py-2">
                  <EmotionAvatar region="alegria" size={18} still label="" />
                  <span className="animate-shimmer font-mono text-[9.5px] text-mist/70">
                    classificando energia · <span className="text-ink-soft">entusiasmo</span> →
                    alegria
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    <span className="thinking-dot h-1 w-1 rounded-full bg-ink-soft" />
                    <span
                      className="thinking-dot h-1 w-1 rounded-full bg-ink-soft"
                      style={{ animationDelay: "0.18s" }}
                    />
                    <span
                      className="thinking-dot h-1 w-1 rounded-full bg-ink-soft"
                      style={{ animationDelay: "0.36s" }}
                    />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* faixa de sentimentos em movimento */}
      <section className="marquee relative z-10 mt-14 overflow-hidden py-1">
        <div className="marquee-track gap-1.5">
          {[0, 1].map((copy) => (
            <div key={copy} className="flex shrink-0 gap-1.5 pr-1.5" aria-hidden={copy === 1}>
              {marqueeEmotions.map(({ emotion, color, key }) => (
                <span
                  key={`${copy}-${key}`}
                  className="flex shrink-0 items-center gap-1.5 rounded-full border border-line/70 bg-panel/40 px-2.5 py-1 font-mono text-[10px] text-mist/70"
                >
                  <span className="h-1 w-1 rounded-full" style={{ backgroundColor: color }} />
                  {emotion}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* constelações por energia */}
      <section className="relative z-10 mx-auto mt-16 max-w-5xl px-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="font-mono text-[10px] tracking-[0.28em] text-mist/50 uppercase">
            separação por energia
          </span>
          <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
            Cada assunto cai na sua constelação
          </h2>
          <p className="max-w-xl text-balance text-sm leading-relaxed text-mist">
            A IA identifica o sentimento dominante e colore o assunto. Cada sentimento também ganha
            um rosto animado, que pisca, respira e segue o seu cursor.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {clusters.map((cluster, index) => (
            <div
              key={cluster.id}
              className={`region-card toon-pop animate-slide-up stagger-${(index % 6) + 1} group relative overflow-hidden rounded-2xl border-2 border-line bg-panel/70 p-3`}
              style={{ borderColor: `${cluster.color}22` }}
            >
              <span
                className="pointer-events-none absolute -right-6 -top-6 h-16 w-16 rounded-full opacity-20 blur-2xl transition-opacity duration-500 group-hover:opacity-50"
                style={{ backgroundColor: cluster.color }}
              />
              <div className="flex items-center justify-between gap-2">
                <EmotionAvatar region={cluster.id} size={38} lazy label={cluster.label} />
                <span className="font-mono text-[9px] text-mist/40">{cluster.emotions.length}</span>
              </div>
              <p className="mt-1 text-[11px] font-medium text-ink">
                {cluster.label.split(" & ")[0]}
              </p>
              <p className="mt-0.5 line-clamp-2 font-mono text-[9px] leading-relaxed text-mist/50">
                {cluster.emotions.slice(0, 4).join(" · ")}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="relative z-10 mx-auto mt-16 grid max-w-5xl gap-3 px-6 sm:grid-cols-3">
        {features.map((feature, i) => (
          <div
            key={feature.title}
            className={`toon-pop animate-slide-up stagger-${i + 2} group rounded-2xl border-2 border-line bg-panel/70 p-5 hover:bg-panel`}
          >
            <feature.icon className="h-5 w-5 text-ink-soft transition duration-300 group-hover:scale-110 group-hover:text-ink" />
            <h3 className="mt-3 text-sm font-semibold">{feature.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-mist">{feature.text}</p>
          </div>
        ))}
      </section>


      <section className="relative z-10 mx-auto mt-16 max-w-5xl px-6">
        <div className="toon-card relative overflow-hidden rounded-3xl bg-panel/80 p-8 text-center [background-image:radial-gradient(ellipse_at_top,rgba(217,70,239,0.18),transparent_65%)]">
          <Rainbow className="animate-bob mx-auto mb-3 h-12 w-20" />
          <div className="pointer-events-none absolute -left-20 top-1/2 h-52 w-52 -translate-y-1/2 rounded-full bg-[#0ea5e9]/[0.12] blur-[80px] animate-aurora" />
          <div className="pointer-events-none absolute -right-20 top-1/2 h-52 w-52 -translate-y-1/2 rounded-full bg-[#38bdf8]/[0.1] blur-[80px] animate-aurora-slow" />
          <h2 className="relative text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
            Sua memória não é uma lista. É um mapa vivo.
          </h2>
          <p className="relative mx-auto mt-3 max-w-xl text-balance text-sm leading-relaxed text-mist">
            Comece a conversar e veja seus assuntos ganharem lugar, cor e conexão — sem nunca
            precisar repetir o que você já contou.
          </p>
          <Link
            href="/login"
            className="sheen relative mt-6 inline-flex overflow-hidden rounded-xl bg-ink px-6 py-3 text-sm font-semibold text-void transition hover:bg-ink/85"
          >
            Criar minha conta
          </Link>
        </div>
      </section>

      <footer className="relative z-10 mx-auto mt-4 flex max-w-5xl flex-col items-center justify-between gap-3 border-t border-line/60 px-6 py-8 font-mono text-[10px] tracking-wide text-mist/50 uppercase sm:flex-row">
        <span className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoUrl} alt="" className="h-4 w-4 rounded-sm object-cover opacity-60" />
          6point · memória neural
        </span>
        <span className="flex items-center gap-4">
          <a href="/privacy" className="transition hover:text-mist">
            privacidade
          </a>
          <a href="/terms" className="transition hover:text-mist">
            termos
          </a>
          <span>feito para lembrar do que importa</span>
          <a
            href="https://www.instagram.com/datazeromi"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 normal-case transition hover:text-mist"
          >
            <InstagramIcon className="h-3.5 w-3.5" />
            siga o perfil do criador @datazeromi
          </a>
        </span>
      </footer>

      <CookieNotice />
    </main>
  );
}
