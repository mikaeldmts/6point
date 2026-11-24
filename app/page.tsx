import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { getSystemSettings } from "@/lib/settings";
import { formatPrice } from "@/lib/format";
import { BrainIcon, LinkIcon, SparkIcon } from "@/components/icons";
import { EMOTION_REGIONS, TOTAL_EMOTIONS } from "@/lib/emotions";

export const dynamic = "force-dynamic";

const features = [
  {
    icon: BrainIcon,
    title: "Memória com energia",
    text: "Cada assunto ganha um sentimento — amor, medo, orgulho, saudade. A IA lê o tom do que você conta e classifica.",
  },
  {
    icon: SparkIcon,
    title: "Um cérebro que se organiza",
    text: "As memórias se distribuem pelo córtex conforme a emoção. Cada região tem sua cor e suas conexões.",
  },
  {
    icon: LinkIcon,
    title: "Contexto total, sempre",
    text: "O agente lê todo o mapa antes de responder e conecta ideias por afinidade, não por pasta.",
  },
];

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
];

export default async function LandingPage() {
  const user = await getAuthUser();
  if (user) redirect("/app");

  const settings = await getSystemSettings();
  const offer = settings.free_trial_enabled
    ? `1 dia grátis · depois ${formatPrice(settings.subscription_price)}/mês`
    : `Acesso por ${formatPrice(settings.subscription_price)}/mês`;

  // Projeção 2D dos centros das regiões para o mapa do hero.
  const dots = EMOTION_REGIONS.map((region) => ({
    id: region.id,
    label: region.label,
    color: region.color,
    emotions: region.emotions,
    cx: 200 + region.anchor[0] * 1.02 + region.anchor[2] * 0.2,
    cy: 130 - region.anchor[1] * 0.72 - region.anchor[2] * 0.09,
    r: 5.5 + region.emotions.length / 6,
  }));
  const dotById = new Map(dots.map((dot) => [dot.id, dot]));

  const emotionStrip = EMOTION_REGIONS.map((region) => region.emotions[0]).filter(Boolean);

  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-void">
      {/* grid background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
          backgroundSize: "48px 48px",
          maskImage: "radial-gradient(ellipse at center, black 40%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse at center, black 40%, transparent 75%)",
        }}
      />
      {/* aurora emocional */}
      <div className="pointer-events-none absolute left-1/2 top-[-280px] h-[620px] w-[620px] -translate-x-1/2 rounded-full bg-[#8b5cf6]/[0.13] blur-[160px]" />
      <div className="pointer-events-none absolute -left-40 top-[220px] h-[420px] w-[420px] rounded-full bg-[#ff5f8f]/[0.07] blur-[150px]" />
      <div className="pointer-events-none absolute -right-32 top-[120px] h-[420px] w-[420px] rounded-full bg-[#38bdf8]/[0.07] blur-[150px]" />
      <div className="pointer-events-none absolute bottom-[-220px] right-[10%] h-[420px] w-[420px] rounded-full bg-[#fbbf24]/[0.05] blur-[160px]" />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6 animate-fade-in">
        <Link href="/" className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.jpg"
            alt="6point"
            className="h-8 w-8 rounded-md object-cover ring-1 ring-white/10"
          />
          <span className="text-sm font-semibold tracking-[0.34em] text-ink uppercase">6point</span>
        </Link>
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/login" className="rounded-lg px-3 py-2 text-mist transition hover:text-ink">
            Entrar
          </Link>
          <Link
            href="/login"
            className="rounded-lg bg-ink px-4 py-2 font-medium text-void transition hover:bg-white/90"
          >
            Criar conta
          </Link>
        </nav>
      </header>

      <section className="relative z-10 mx-auto mt-10 max-w-6xl px-6 text-center">
        <span className="animate-slide-up inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 px-3 py-1 font-mono text-[10.5px] tracking-wide text-mist uppercase backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
          {offer}
        </span>

        <h1 className="animate-slide-up stagger-1 mx-auto mt-7 max-w-3xl text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
          Um segundo cérebro
          <br className="hidden sm:block" /> organizado por{" "}
          <span className="bg-gradient-to-r from-[#ff9bb8] via-[#c4b5fd] to-[#7dd3fc] bg-clip-text text-transparent">
            sentimento
          </span>
          .
        </h1>

        <p className="animate-slide-up stagger-2 mx-auto mt-6 max-w-2xl text-balance text-base leading-relaxed text-mist">
          Converse com um agente de IA que grava suas memórias, sente a energia de cada assunto e
          as distribui pelo córtex. Cada sentimento tem sua região — e sua cor.
        </p>

        <div className="animate-slide-up stagger-3 mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/login"
            className="group relative w-full overflow-hidden rounded-xl bg-ink px-6 py-3 text-sm font-semibold text-void transition hover:bg-white sm:w-auto"
          >
            <span className="relative z-10">Começar grátis</span>
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
          </Link>
          <Link
            href="/login"
            className="w-full rounded-xl border border-line bg-panel px-6 py-3 text-sm font-medium text-ink transition hover:bg-panel-2 sm:w-auto"
          >
            Já tenho conta
          </Link>
        </div>

        <div className="animate-slide-up stagger-4 mx-auto mt-8 flex max-w-lg flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono text-[10.5px] tracking-wide text-mist/60 uppercase">
          <span>
            <span className="text-ink">{TOTAL_EMOTIONS}</span> sentimentos
          </span>
          <span className="h-1 w-1 rounded-full bg-line" />
          <span>
            <span className="text-ink">{EMOTION_REGIONS.length}</span> regiões cerebrais
          </span>
          <span className="h-1 w-1 rounded-full bg-line" />
          <span>
            <span className="text-ink">∞</span> conexões
          </span>
        </div>
      </section>

      {/* preview card */}
      <section className="relative z-10 mx-auto mt-14 max-w-5xl px-6">
        <div className="glass animate-slide-up stagger-4 overflow-hidden rounded-2xl p-3 shadow-2xl shadow-black/80">
          <div className="overflow-hidden rounded-xl border border-line/70 bg-void">
            <div className="flex h-9 items-center gap-1.5 border-b border-line/70 px-4">
              <span className="h-2 w-2 rounded-full bg-white/20" />
              <span className="h-2 w-2 rounded-full bg-white/20" />
              <span className="h-2 w-2 rounded-full bg-white/20" />
              <span className="ml-3 font-mono text-[10px] tracking-widest text-mist/60 uppercase">
                6point / cérebro
              </span>
              <span className="ml-auto flex items-center gap-1.5 font-mono text-[9px] text-mist/50 uppercase">
                <span className="h-1 w-1 rounded-full bg-emerald-400" /> mapa emocional
              </span>
            </div>
            <div className="grid gap-px bg-line/60 md:grid-cols-2">
              <div className="relative h-[276px] overflow-hidden bg-[radial-gradient(circle_at_50%_45%,rgba(139,92,246,0.12),transparent_68%)]">
                <svg viewBox="0 0 400 260" className="h-full w-full">
                  <defs>
                    <filter id="dot-glow" x="-80%" y="-80%" width="260%" height="260%">
                      <feGaussianBlur stdDeviation="5" />
                    </filter>
                  </defs>

                  {/* contorno do cérebro */}
                  <path
                    d="M200 40 C 142 18, 72 50, 62 106 C 52 152, 82 190, 124 199 C 154 206, 176 190, 200 190 C 224 190, 246 206, 276 199 C 318 190, 348 152, 338 106 C 328 50, 258 18, 200 40 Z"
                    fill="rgba(255,255,255,0.015)"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="1"
                  />
                  <path
                    d="M200 42 C 196 88, 196 148, 200 188"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="1"
                  />
                  <path
                    d="M120 66 C 150 82, 168 104, 176 132 M280 66 C 250 82, 232 104, 224 132"
                    fill="none"
                    stroke="rgba(255,255,255,0.05)"
                    strokeWidth="1"
                  />

                  {/* conexões coloridas por região */}
                  <g strokeWidth="1">
                    {previewLinks.map(([fromId, toId]) => {
                      const from = dotById.get(fromId);
                      const to = dotById.get(toId);
                      if (!from || !to) return null;
                      return (
                        <line
                          key={`${fromId}-${toId}`}
                          x1={from.cx}
                          y1={from.cy}
                          x2={to.cx}
                          y2={to.cy}
                          stroke={from.color}
                          strokeOpacity="0.45"
                        />
                      );
                    })}
                  </g>

                  {/* nós/energias */}
                  <g>
                    {dots.map((dot) => (
                      <g key={dot.id}>
                        <circle
                          cx={dot.cx}
                          cy={dot.cy}
                          r={dot.r * 2.6}
                          fill={dot.color}
                          fillOpacity="0.16"
                          filter="url(#dot-glow)"
                        />
                        <circle
                          cx={dot.cx}
                          cy={dot.cy}
                          r={dot.r}
                          fill={dot.color}
                          fillOpacity="0.92"
                        />
                        <circle cx={dot.cx - dot.r * 0.25} cy={dot.cy - dot.r * 0.3} r={dot.r * 0.3} fill="#fff" fillOpacity="0.5" />
                      </g>
                    ))}
                  </g>
                </svg>
                <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-x-2 gap-y-1">
                  {dots.slice(0, 5).map((dot) => (
                    <span
                      key={dot.id}
                      className="flex items-center gap-1 font-mono text-[8.5px] tracking-wide text-mist/70 uppercase"
                    >
                      <span className="h-1 w-1 rounded-full" style={{ backgroundColor: dot.color }} />
                      {dot.label.split(" ")[0]}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-3 bg-panel/40 p-4 text-left">
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-[11px] text-void">
                  Sinto falta da minha cidade natal.
                </div>
                <div className="w-fit max-w-[92%] rounded-2xl rounded-bl-sm border border-line bg-panel px-3 py-2 text-[11px] leading-relaxed text-mist">
                  Guardei isso. É uma lembrança afetiva com saudade — ela foi morar no lobo temporal,
                  junto com as outras memórias de casa.
                  <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-white/70">
                      <span className="h-1 w-1 rounded-full bg-[#6366f1]" /> saudade
                    </span>
                    <span className="flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-white/70">
                      <span className="h-1 w-1 rounded-full bg-[#ff5f8f]" /> afeto
                    </span>
                    <span className="text-mist/50">· 2 conexões</span>
                  </span>
                </div>
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-[11px] text-void">
                  A meta do app novo me deixa animado.
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-line/70 bg-void/60 px-2.5 py-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#fbbf24] shadow-[0_0_8px_#fbbf24]" />
                  <span className="font-mono text-[9.5px] text-mist/70">
                    classificando energia · <span className="text-white/80">entusiasmo</span> → alegria
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* faixa de sentimentos */}
      <section className="relative z-10 mx-auto mt-14 max-w-5xl px-6">
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {emotionStrip.map((emotion, index) => {
            const region = EMOTION_REGIONS[index];
            return (
              <span
                key={emotion}
                className="flex items-center gap-1.5 rounded-full border border-line/70 bg-panel/40 px-2.5 py-1 font-mono text-[10px] text-mist/70"
              >
                <span
                  className="h-1 w-1 rounded-full"
                  style={{ backgroundColor: region.color }}
                />
                {emotion}
              </span>
            );
          })}
        </div>
      </section>

      <section className="relative z-10 mx-auto mt-14 grid max-w-5xl gap-3 px-6 sm:grid-cols-3">
        {features.map((feature, i) => (
          <div
            key={feature.title}
            className={`group rounded-2xl border border-line bg-panel/60 p-5 transition hover:border-white/20 hover:bg-panel animate-slide-up stagger-${i + 2}`}
          >
            <feature.icon className="h-5 w-5 text-white/80 transition group-hover:text-white" />
            <h3 className="mt-3 text-sm font-semibold">{feature.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-mist">{feature.text}</p>
          </div>
        ))}
      </section>

      <section className="relative z-10 mx-auto mt-14 max-w-5xl px-6">
        <div className="relative overflow-hidden rounded-2xl border border-line bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.16),transparent_65%)] p-8 text-center">
          <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
            Sua memória não é uma lista. É um cérebro.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-balance text-sm leading-relaxed text-mist">
            Comece a conversar e veja seus assuntos ganharem lugar, cor e conexão.
          </p>
          <Link
            href="/login"
            className="mt-6 inline-flex rounded-xl bg-ink px-6 py-3 text-sm font-semibold text-void transition hover:bg-white"
          >
            Criar minha conta
          </Link>
        </div>
      </section>

      <footer className="relative z-10 mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 border-t border-line/60 px-6 py-8 font-mono text-[10px] tracking-wide text-mist/50 uppercase sm:flex-row">
        <span className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.jpg" alt="" className="h-4 w-4 rounded-sm object-cover opacity-60" />
          6point · memória neural
        </span>
        <span>feito para lembrar do que importa</span>
      </footer>
    </main>
  );
}
