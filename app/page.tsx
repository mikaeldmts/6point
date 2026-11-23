import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { getSystemSettings } from "@/lib/settings";
import { formatPrice } from "@/lib/format";
import { BrainIcon, LinkIcon, SparkIcon } from "@/components/icons";

export const dynamic = "force-dynamic";

const features = [
  {
    icon: BrainIcon,
    title: "Memória em grafo",
    text: "Cada conversa vira nós e conexões num mapa vivo, no estilo Obsidian. Nada se perde.",
  },
  {
    icon: SparkIcon,
    title: "IA que lembra de tudo",
    text: "O agente lê todo o seu grafo antes de responder. Contexto total, sem repetir histórias.",
  },
  {
    icon: LinkIcon,
    title: "Acesso em qualquer aparelho",
    text: "Gere um link direto revogável e entre no seu cérebro sem digitar senha de novo.",
  },
];

export default async function LandingPage() {
  const user = await getAuthUser();
  if (user) redirect("/app");

  const settings = await getSystemSettings();
  const offer = settings.free_trial_enabled
    ? `1 dia grátis · depois ${formatPrice(settings.subscription_price)}/mês`
    : `Acesso por ${formatPrice(settings.subscription_price)}/mês`;

  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-void">
      {/* grid background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
          backgroundSize: "48px 48px",
          maskImage: "radial-gradient(ellipse at center, black 40%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse at center, black 40%, transparent 75%)",
        }}
      />
      {/* glow */}
      <div className="pointer-events-none absolute left-1/2 top-[-260px] h-[600px] w-[600px] -translate-x-1/2 rounded-full bg-white/[0.04] blur-[160px]" />
      <div className="pointer-events-none absolute bottom-[-220px] right-[-140px] h-[460px] w-[460px] rounded-full bg-white/[0.03] blur-[160px]" />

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

      <section className="relative z-10 mx-auto mt-12 max-w-6xl px-6 text-center">
        <span className="animate-slide-up inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 px-3 py-1 text-[11px] tracking-wide text-mist uppercase backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
          {offer}
        </span>

        <h1 className="animate-slide-up stagger-1 mt-7 text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
          Um agente de IA com
          <span className="bg-gradient-to-r from-white via-white/80 to-white/40 bg-clip-text text-transparent">
            {" "}memória neural
          </span>
          <br className="hidden sm:block" /> que nunca esquece.
        </h1>

        <p className="animate-slide-up stagger-2 mx-auto mt-6 max-w-xl text-balance text-base leading-relaxed text-mist">
          Converse e veja suas ideias se transformarem em um grafo vivo de nós e conexões.
          A IA grava, conecta e consulta cada memória antes de responder.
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
      </section>

      {/* preview card */}
      <section className="relative z-10 mx-auto mt-16 max-w-5xl px-6">
        <div className="glass animate-slide-up stagger-4 overflow-hidden rounded-2xl p-3 shadow-2xl shadow-black/80">
          <div className="rounded-xl border border-line/70 bg-void">
            <div className="flex h-9 items-center gap-1.5 border-b border-line/70 px-4">
              <span className="h-2 w-2 rounded-full bg-white/20" />
              <span className="h-2 w-2 rounded-full bg-white/20" />
              <span className="h-2 w-2 rounded-full bg-white/20" />
              <span className="ml-3 text-[10px] tracking-widest text-mist/60 uppercase">6point / app</span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.jpg" alt="" className="ml-auto h-4 w-4 rounded-sm object-cover opacity-60" />
            </div>
            <div className="grid gap-px bg-line/60 md:grid-cols-2">
              <div className="relative h-56 overflow-hidden bg-[radial-gradient(circle_at_50%_45%,rgba(255,255,255,0.06),transparent_65%)]">
                <svg viewBox="0 0 400 240" className="h-full w-full">
                  <g stroke="#ffffff" strokeOpacity="0.25">
                    <line x1="200" y1="70" x2="120" y2="140" />
                    <line x1="200" y1="70" x2="290" y2="130" />
                    <line x1="120" y1="140" x2="180" y2="195" />
                    <line x1="290" y1="130" x2="275" y2="190" />
                    <line x1="180" y1="195" x2="200" y2="120" />
                    <line x1="275" y1="190" x2="200" y2="120" />
                  </g>
                  <g fill="#f5f5f5">
                    <circle cx="200" cy="70" r="7" />
                    <circle cx="120" cy="140" r="5" />
                    <circle cx="290" cy="130" r="5" />
                    <circle cx="180" cy="195" r="5" />
                    <circle cx="275" cy="190" r="5" />
                    <circle cx="200" cy="120" r="9" fill="#ffffff" />
                  </g>
                  <g fill="#8a8a8a" fontSize="8" fontFamily="system-ui">
                    <text x="212" y="68">projeto</text>
                    <text x="86" y="152">pessoas</text>
                    <text x="300" y="128">metas</text>
                    <text x="148" y="210">hábitos</text>
                    <text x="286" y="205">ideias</text>
                  </g>
                </svg>
              </div>
              <div className="space-y-3 bg-panel/40 p-4 text-left">
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-[11px] text-void">
                  Lembra do nome do meu gato?
                </div>
                <div className="w-fit max-w-[90%] rounded-2xl rounded-bl-sm border border-line bg-panel px-3 py-2 text-[11px] leading-relaxed text-mist">
                  Claro — o Pipoca. Você mencionou que ele é laranja e adora dormir no teclado.
                  <span className="mt-2 flex items-center gap-1.5 text-[10px] text-white/70">
                    <BrainIcon className="h-3 w-3" /> memória consultada · 2 conexões
                  </span>
                </div>
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-[11px] text-void">
                  Anota que comecei a correr às 6h.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="relative z-10 mx-auto mt-16 grid max-w-5xl gap-3 px-6 pb-20 sm:grid-cols-3">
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
    </main>
  );
}
