import { redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import AuthForm from "@/components/AuthForm";
import ThemeToggle from "@/components/ThemeToggle";
import { Heart, Rainbow, Sparkle, Sprinkle } from "@/components/Doodles";
import { getAuthUser } from "@/lib/auth";
import { resolveLogoUrl } from "@/lib/branding";
import { getSystemSettings } from "@/lib/settings";
import { ArrowLeftIcon, BrainIcon, LinkIcon, SparkIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Entrar" };
export const dynamic = "force-dynamic";

/* Constelação decorativa: nós e conexões representando o mapa neural. */
const NODES = [
  { x: 88, y: 168, r: 5, c: "#a78bfa", d: "0s" },
  { x: 142, y: 108, r: 3.4, c: "#c4b5fd", d: "0.4s" },
  { x: 150, y: 214, r: 3.8, c: "#8b5cf6", d: "0.9s" },
  { x: 204, y: 150, r: 6.4, c: "#f5f3ff", d: "0.2s" },
  { x: 218, y: 92, r: 3, c: "#a78bfa", d: "1.2s" },
  { x: 250, y: 198, r: 4.2, c: "#7dd3fc", d: "0.6s" },
  { x: 292, y: 128, r: 4.8, c: "#f9a8d4", d: "1.5s" },
  { x: 300, y: 214, r: 3.2, c: "#fcd34d", d: "0.3s" },
  { x: 340, y: 166, r: 4, c: "#86efac", d: "1.1s" },
  { x: 186, y: 246, r: 2.8, c: "#a78bfa", d: "0.7s" },
  { x: 122, y: 152, r: 2.6, c: "#c4b5fd", d: "1.4s" },
  { x: 262, y: 74, r: 2.4, c: "#f5f3ff", d: "0.8s" },
];

const LINKS: [number, number][] = [
  [0, 1],
  [0, 2],
  [0, 10],
  [1, 3],
  [2, 3],
  [3, 4],
  [3, 5],
  [3, 10],
  [3, 9],
  [5, 6],
  [5, 7],
  [6, 8],
  [7, 8],
  [4, 11],
  [6, 11],
];

const highlights = [
  {
    icon: BrainIcon,
    title: "Memória que não esquece",
    text: "Cada conversa vira um nó permanente: contexto real, sem repetir história.",
  },
  {
    icon: SparkIcon,
    title: "Sentimento = cor",
    text: "249 sentimentos em 16 regiões. O mapa mostra onde a sua vida pulsa.",
  },
  {
    icon: LinkIcon,
    title: "Conexões por afinidade",
    text: "Ideias se ligam por energia, não por pasta. É o seu cérebro, só que visual.",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  const user = await getAuthUser();
  if (user) redirect("/app");

  const settings = await getSystemSettings();
  const logoUrl = resolveLogoUrl(settings.logo_url);
  const { next, erro } = await searchParams;

  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-void">
      {/* grid de fundo */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--color-line-bright) 1px, transparent 1px), linear-gradient(to bottom, var(--color-line-bright) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse at 50% 30%, black 25%, transparent 72%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 30%, black 25%, transparent 72%)",
        }}
      />

      {/* auroras */}
      <div className="pointer-events-none absolute -top-40 left-[8%] h-[520px] w-[520px] rounded-full bg-accent/25 blur-[150px] animate-aurora" />
      <div className="pointer-events-none absolute -bottom-52 right-[6%] h-[560px] w-[560px] rounded-full bg-accent-2/20 blur-[160px] animate-aurora-slow" />
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface blur-[120px]" />

      <div className="absolute right-4 top-4 z-20 flex items-center gap-2 sm:right-6 sm:top-6">
        <ThemeToggle showLabel />
      </div>

      <div className="relative z-10 grid min-h-[100dvh] lg:grid-cols-[1.05fr_1fr]">
        {/* painel esquerdo (desktop) */}
        <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-line/60 px-12 py-10 lg:flex xl:px-16">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-surface via-transparent to-transparent" />

          <Link href="/" className="relative flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoUrl}
              alt="6point"
              className="h-10 w-10 rounded-xl object-cover ring-1 ring-ink/20"
            />
            <span className="text-sm font-semibold tracking-tight">6point</span>
          </Link>

          <div className="relative max-w-md">
            <span className="toon-sticker inline-flex items-center gap-2 rounded-full bg-panel px-3 py-1 text-[10px] font-bold tracking-[0.18em] text-ink uppercase">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 dot-pulse" />
              Segundo cérebro
              <Sparkle className="h-3 w-3 text-accent-2" />
            </span>

            <h2 className="mt-6 text-[40px] leading-[1.05] font-semibold tracking-tight">
              Suas ideias merecem um cérebro que{" "}
              <span className="rainbow-text font-extrabold">lembra por você</span>.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-mist">
              Converse como sempre e veja cada assunto virar uma estrela colorida no seu próprio mapa
              neural — com a energia emocional de quem viveu aquilo.
            </p>

            {/* constelação */}
            <div className="relative mt-9">
              <Sprinkle />
              <Rainbow className="animate-bob absolute -left-6 -top-8 h-14 w-20 opacity-90" />
              <Heart className="heart-pop absolute -right-2 bottom-2 h-4 w-4 text-sky-400" />
              <svg
                viewBox="0 0 420 300"
                aria-hidden
                className="h-auto w-full max-w-[420px] overflow-visible"
              >
                <defs>
                  <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.55" />
                    <stop offset="100%" stopColor="#ffffff" stopOpacity="0.12" />
                  </linearGradient>
                  <radialGradient id="core" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
                    <stop offset="55%" stopColor="#a78bfa" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
                  </radialGradient>
                </defs>

                <circle cx="204" cy="150" r="86" fill="url(#core)" opacity="0.5" />

                {LINKS.map(([from, to]) => (
                  <line
                    key={`${from}-${to}`}
                    x1={NODES[from].x}
                    y1={NODES[from].y}
                    x2={NODES[to].x}
                    y2={NODES[to].y}
                    stroke="url(#edge)"
                    strokeWidth="1"
                  />
                ))}

                {[0, 3, 6].map((index) => (
                  <circle
                    key={`ring-${index}`}
                    cx={NODES[index].x}
                    cy={NODES[index].y}
                    r={NODES[index].r + 6}
                    fill="none"
                    stroke={NODES[index].c}
                    strokeWidth="1"
                    className="ring-pulse"
                    style={{ animationDelay: `${index * 0.8}s` }}
                  />
                ))}

                {NODES.map((node, index) => (
                  <g
                    key={index}
                    className="dot-pulse"
                    style={{
                      animationDelay: node.d,
                      transformBox: "fill-box",
                      transformOrigin: "center",
                    }}
                  >
                    <circle cx={node.x} cy={node.y} r={node.r + 4} fill={node.c} opacity={0.16} />
                    <circle cx={node.x} cy={node.y} r={node.r} fill={node.c} />
                  </g>
                ))}
              </svg>
            </div>

            <ul className="mt-8 space-y-3.5">
              {highlights.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border-2 border-line bg-panel/80">
                    <Icon className="h-4 w-4 text-accent-2" />
                  </span>
                  <div>
                    <p className="text-[13px] font-medium text-ink">{title}</p>
                    <p className="text-xs leading-relaxed text-mist">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative flex items-center gap-4 text-[11px] text-mist">
            <span className="font-mono">249 sentimentos</span>
            <span className="h-1 w-1 rounded-full bg-line" />
            <span className="font-mono">16 regiões</span>
            <span className="h-1 w-1 rounded-full bg-line" />
            <span className="font-mono">memória infinita</span>
          </div>
        </aside>

        {/* formulário */}
        <section className="relative flex flex-col items-center justify-center px-5 py-10 sm:px-8 lg:px-12">
          <div className="mb-5 w-full max-w-[400px]">
            <Link
              href="/"
              className="group inline-flex items-center gap-1.5 rounded-full border border-line/80 bg-panel/50 px-3 py-1.5 text-[11px] font-medium text-mist backdrop-blur transition hover:border-line-bright hover:text-ink"
            >
              <ArrowLeftIcon className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
              Voltar para a página de boas-vindas
            </Link>
          </div>
          <AuthForm
            initialError={erro}
            next={next ?? "/app"}
            logoUrl={logoUrl}
            allowSignups={settings.allow_signups}
          />
        </section>
      </div>
    </main>
  );
}
