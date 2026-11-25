/**
 * Mapa de energia emocional do cérebro 6point.
 *
 * Cada assunto lembrado recebe um sentimento (ex.: "saudade", "orgulho").
 * O sentimento pertence a uma região cerebral — e cada região tem sua própria
 * cor, posição e raio no volume do cérebro 3D.
 */

export type EmotionRegion = {
  id: string;
  /** Nome humano da região energética */
  label: string;
  /** Cor da região (nós e conexões) */
  color: string;
  /** Centro da região no espaço do cérebro */
  anchor: [number, number, number];
  /** Raio de dispersão dos nós dentro da região */
  radius: number;
  /** Referência anatômica usada no prompt da IA */
  area: string;
  /** Sentimentos humanos mapeados para esta região */
  emotions: string[];
};

export const EMOTION_REGIONS: EmotionRegion[] = [
  {
    id: "amor",
    label: "Amor & Afeto",
    color: "#ff5f8f",
    anchor: [-36, -4, 16],
    radius: 30,
    area: "sistema límbico anterior",
    emotions: [
      "amor",
      "afeto",
      "carinho",
      "ternura",
      "afeição",
      "devoção",
      "compaixão",
      "empatia",
      "apego",
      "amizade",
      "cuidado",
      "proteção",
      "acolhimento",
      "admiração",
      "adoração",
      "vínculo",
      "intimidade",
      "pertencimento",
    ],
  },
  {
    id: "paixao",
    label: "Paixão & Desejo",
    color: "#e11d48",
    anchor: [30, -22, 26],
    radius: 26,
    area: "núcleo accumbens",
    emotions: [
      "paixão",
      "desejo",
      "atração",
      "tesão",
      "fascínio",
      "encantamento",
      "arrebatamento",
      "obsessão",
      "ciúme",
      "possessividade",
      "ardor",
      "romance",
      "sedução",
      "entrega",
      "êxtase",
    ],
  },
  {
    id: "alegria",
    label: "Alegria & Entusiasmo",
    color: "#fbbf24",
    anchor: [-56, 34, 44],
    radius: 28,
    area: "córtex pré-frontal esquerdo",
    emotions: [
      "alegria",
      "felicidade",
      "entusiasmo",
      "euforia",
      "júbilo",
      "contentamento",
      "satisfação",
      "prazer",
      "empolgação",
      "animação",
      "celebração",
      "bem-estar",
      "gozo",
      "deslumbramento",
      "vibração",
    ],
  },
  {
    id: "humor",
    label: "Humor & Leveza",
    color: "#fde047",
    anchor: [50, 26, 52],
    radius: 26,
    area: "giro frontal direito",
    emotions: [
      "humor",
      "leveza",
      "brincadeira",
      "graça",
      "diversão",
      "ironia",
      "zoeira",
      "descontração",
      "bom humor",
      "riso",
      "sarcasmo",
      "deboche",
      "espontaneidade",
      "malandragem",
    ],
  },
  {
    id: "gratidao",
    label: "Gratidão & Generosidade",
    color: "#fb923c",
    anchor: [62, 4, -8],
    radius: 28,
    area: "junção temporoparietal direita",
    emotions: [
      "gratidão",
      "reconhecimento",
      "apreço",
      "generosidade",
      "bondade",
      "altruísmo",
      "solidariedade",
      "retribuição",
      "reverência",
      "humildade",
      "plenitude",
      "bênção",
      "enlevo",
    ],
  },
  {
    id: "tristeza",
    label: "Tristeza & Melancolia",
    color: "#3b82f6",
    anchor: [-68, -26, 0],
    radius: 30,
    area: "córtex temporal esquerdo",
    emotions: [
      "tristeza",
      "melancolia",
      "luto",
      "pesar",
      "desânimo",
      "abatimento",
      "desolação",
      "amargura",
      "dor",
      "sofrimento",
      "desesperança",
      "desamparo",
      "solidão",
      "vazio",
      "depressão",
      "mágoa",
      "decepção",
      "frustração",
    ],
  },
  {
    id: "saudade",
    label: "Saudade & Nostalgia",
    color: "#6366f1",
    anchor: [70, -26, -18],
    radius: 26,
    area: "hipocampo posterior direito",
    emotions: [
      "saudade",
      "nostalgia",
      "ausência",
      "distância",
      "anseio",
      "lembrança afetiva",
      "memória doce",
      "apego ao passado",
      "retorno",
      "reencontro",
      "despedida",
      "exílio interior",
    ],
  },
  {
    id: "medo",
    label: "Medo & Proteção",
    color: "#8b5cf6",
    anchor: [-46, -46, 34],
    radius: 26,
    area: "amígdala esquerda",
    emotions: [
      "medo",
      "pavor",
      "terror",
      "pânico",
      "apreensão",
      "insegurança",
      "desconfiança",
      "alarme",
      "susto",
      "fobia",
      "receio",
      "hesitação",
      "cautela",
      "vulnerabilidade",
      "impotência",
    ],
  },
  {
    id: "ansiedade",
    label: "Ansiedade & Tensão",
    color: "#a855f7",
    anchor: [46, -44, 30],
    radius: 26,
    area: "amígdala direita",
    emotions: [
      "ansiedade",
      "angústia",
      "aflição",
      "nervosismo",
      "tensão",
      "inquietação",
      "preocupação",
      "estresse",
      "agonia",
      "desespero",
      "sobressalto",
      "pressa",
      "cobrança",
      "sobrecarga",
      "incerteza",
    ],
  },
  {
    id: "raiva",
    label: "Raiva & Indignação",
    color: "#dc2626",
    anchor: [-12, -52, 62],
    radius: 24,
    area: "córtex orbitofrontal",
    emotions: [
      "raiva",
      "ira",
      "fúria",
      "ódio",
      "indignação",
      "revolta",
      "irritação",
      "impaciência",
      "hostilidade",
      "rancor",
      "ressentimento",
      "desprezo",
      "desdém",
      "agressividade",
      "intolerância",
    ],
  },
  {
    id: "calma",
    label: "Calma & Presença",
    color: "#34d399",
    anchor: [0, 52, -30],
    radius: 30,
    area: "córtex parietal posterior",
    emotions: [
      "calma",
      "serenidade",
      "paz",
      "tranquilidade",
      "relaxamento",
      "equilíbrio",
      "centramento",
      "paciência",
      "aceitação",
      "presença",
      "silêncio interior",
      "harmonia",
      "suavidade",
      "descanso",
      "estabilidade",
    ],
  },
  {
    id: "esperanca",
    label: "Esperança & Coragem",
    color: "#a3e635",
    anchor: [-36, 54, 16],
    radius: 26,
    area: "córtex pré-frontal medial",
    emotions: [
      "esperança",
      "otimismo",
      "fé",
      "sonho",
      "aspiração",
      "idealismo",
      "crença",
      "perseverança",
      "resiliência",
      "coragem",
      "determinação",
      "ânimo",
      "inspiração",
      "motivação",
    ],
  },
  {
    id: "confianca",
    label: "Confiança & Orgulho",
    color: "#22d3ee",
    anchor: [28, 46, 8],
    radius: 26,
    area: "córtex cingulado anterior",
    emotions: [
      "confiança",
      "segurança",
      "orgulho",
      "autoestima",
      "autoconfiança",
      "firmeza",
      "autoridade",
      "competência",
      "credibilidade",
      "lealdade",
      "integridade",
      "honra",
      "dignidade",
      "soberania",
      "poder",
    ],
  },
  {
    id: "curiosidade",
    label: "Curiosidade & Descoberta",
    color: "#38bdf8",
    anchor: [4, 18, 94],
    radius: 28,
    area: "polo frontal",
    emotions: [
      "curiosidade",
      "interesse",
      "atenção",
      "exploração",
      "descoberta",
      "aprendizado",
      "dúvida produtiva",
      "questionamento",
      "investigação",
      "novidade",
      "surpresa",
      "assombro",
      "maravilhamento",
      "intriga",
      "abertura",
      "imaginação",
      "criatividade",
    ],
  },
  {
    id: "vergonha",
    label: "Vergonha & Culpa",
    color: "#d946ef",
    anchor: [-8, -10, 74],
    radius: 24,
    area: "córtex cingulado anterior rostral",
    emotions: [
      "vergonha",
      "culpa",
      "arrependimento",
      "remorso",
      "constrangimento",
      "humilhação",
      "embaraço",
      "autocrítica",
      "autopunição",
      "inadequação",
      "fracasso",
      "inferioridade",
      "timidez",
      "exposição",
      "desonra",
      "pecado",
    ],
  },
  {
    id: "tedio",
    label: "Tédio & Apatia",
    color: "#94a3b8",
    anchor: [0, -8, -100],
    radius: 26,
    area: "córtex occipital",
    emotions: [
      "tédio",
      "apatia",
      "indiferença",
      "desinteresse",
      "preguiça",
      "desmotivação",
      "monotonia",
      "rotina",
      "estagnação",
      "letargia",
      "desconexão",
      "indolência",
      "insensibilidade",
      "frieza",
      "distração",
      "dispersão",
      "cansaço",
      "exaustão",
      "burnout",
      "desencanto",
      "niilismo",
      "desapego",
    ],
  },
];

export const EMOTION_REGION_IDS = EMOTION_REGIONS.map((region) => region.id);

export const DEFAULT_REGION_ID = "curiosidade";

const REGIONS_BY_ID = new Map(EMOTION_REGIONS.map((region) => [region.id, region]));

export function normalizeEmotion(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const EMOTION_TO_REGION = new Map<string, string>();
for (const region of EMOTION_REGIONS) {
  for (const emotion of region.emotions) {
    EMOTION_TO_REGION.set(normalizeEmotion(emotion), region.id);
  }
}

/**
 * Léxico de assuntos: quando o sentimento não está no catálogo (ou o nó foi
 * criado à mão), descobrimos a região pelos temas do título e do conteúdo.
 */
const REGION_KEYWORDS: Record<string, string[]> = {
  amor: [
    "mãe",
    "pai",
    "filho",
    "filha",
    "família",
    "irmão",
    "irmã",
    "avó",
    "avô",
    "namorada",
    "namorado",
    "esposa",
    "esposo",
    "amigo",
    "amiga",
    "cachorro",
    "gato",
    "pet",
    "abraço",
    "amizade",
  ],
  paixao: [
    "paixão",
    "desejo",
    "beijo",
    "beijar",
    "crush",
    "atração",
    "romance",
    "encontro",
    "sexual",
    "sexo",
  ],
  alegria: [
    "festa",
    "celebração",
    "comemorei",
    "conquista",
    "notícia boa",
    "ganhei",
    "aprovado",
    "viagem",
    "música",
    "dança",
    "aniversário",
  ],
  humor: ["piada", "engraçado", "risada", "meme", "comédia", "zoeira", "brincadeira"],
  gratidao: ["obrigado", "obrigada", "agradeço", "gratidão", "presente", "conselho", "apoio"],
  tristeza: [
    "morte*",
    "morreu*",
    "perda*",
    "perdi*",
    "luto*",
    "chorar",
    "chorei",
    "solidão",
    "sozinho",
    "sozinha",
    "doença",
    "hospital",
    "terminei",
  ],
  saudade: [
    "saudade",
    "infância",
    "passado",
    "lembrança",
    "memória",
    "cidade natal",
    "antigo",
    "quando eu era",
  ],
  medo: ["medo*", "perigo*", "risco", "assustador", "pânico*", "ameaça", "demissão", "insegurança"],
  ansiedade: [
    "prazo",
    "dívida",
    "prova",
    "entrevista",
    "reunião",
    "chefe",
    "cobrança",
    "estresse",
    "preocupado",
    "preocupada",
    "pressão",
    "boleto",
    "conta a pagar",
  ],
  raiva: [
    "raiva*",
    "ódio*",
    "briga*",
    "briguei*",
    "injustiça*",
    "injusto",
    "irritado",
    "irritada",
    "discussão",
    "grosseiro",
  ],
  calma: [
    "calma",
    "paz",
    "meditação",
    "meditar",
    "yoga",
    "respirar",
    "tranquilo",
    "tranquila",
    "descanso",
    "praia",
    "natureza",
  ],
  esperanca: [
    "sonho",
    "meta",
    "objetivo",
    "futuro",
    "plano",
    "projeto",
    "recomeço",
    "vai dar certo",
    "espero",
  ],
  confianca: [
    "conquistei",
    "vitória",
    "promoção",
    "sucesso",
    "orgulho",
    "capacidade",
    "confio",
    "assumi",
  ],
  curiosidade: [
    "aprender",
    "estudar",
    "curso",
    "livro",
    "pesquisa",
    "curiosidade",
    "descoberta",
    "como funciona",
    "testar",
    "explorar",
    "ideia nova",
    "tecnologia",
  ],
  vergonha: [
    "vergonha",
    "culpa*",
    "errei*",
    "erro",
    "falhei",
    "fracassei",
    "arrependimento",
    "constrangimento",
  ],
  tedio: [
    "tédio",
    "sem vontade",
    "entediado",
    "entediada",
    "rotina",
    "cansado",
    "cansada",
    "exausto",
    "preguiça",
    "nada para fazer",
    "burnout",
  ],
};

const REGION_KEYWORDS_INDEX = EMOTION_REGIONS.map((region) => ({
  region,
  terms: (REGION_KEYWORDS[region.id] ?? []).map((term) => {
    // "briga*" é um sinal emocional forte e vale mais que um substantivo neutro.
    const strong = term.endsWith("*");
    const clean = strong ? term.slice(0, -1) : term;
    return {
      key: normalizeEmotion(clean),
      weight: strong ? 3.5 : clean.length >= 6 ? 2.5 : 1.5,
    };
  }),
}));

/** Região sugerida pelos assuntos do texto (título + conteúdo do nó). */
export function regionForText(text?: string | null): EmotionRegion | undefined {
  if (!text) return undefined;
  const haystack = normalizeEmotion(text);
  if (!haystack) return undefined;

  let best: EmotionRegion | undefined;
  let bestScore = 0;

  for (const entry of REGION_KEYWORDS_INDEX) {
    let score = 0;
    for (const term of entry.terms) {
      if (term.key && haystack.includes(term.key)) score += term.weight;
    }
    if (score > bestScore) {
      bestScore = score;
      best = entry.region;
    }
  }

  return best;
}

export function regionById(id?: string | null): EmotionRegion | undefined {
  if (!id) return undefined;
  return REGIONS_BY_ID.get(id.trim().toLowerCase());
}

/** Encontra a região de um sentimento, aceitando variações ("Muito feliz", "orgulhoso"). */
export function regionForEmotion(emotion?: string | null): EmotionRegion | undefined {
  if (!emotion) return undefined;
  const key = normalizeEmotion(emotion);
  if (!key) return undefined;

  const exact = EMOTION_TO_REGION.get(key);
  if (exact) return REGIONS_BY_ID.get(exact);

  // prefixo/sufixo: "feliz" -> "felicidade", "ansioso" -> "ansiedade"
  for (const [cataloged, regionId] of EMOTION_TO_REGION) {
    if (cataloged.startsWith(key) || key.startsWith(cataloged)) {
      return REGIONS_BY_ID.get(regionId);
    }
  }

  // radical: "orgulhoso" -> "orgulho"
  for (const [cataloged, regionId] of EMOTION_TO_REGION) {
    const stem = cataloged.slice(0, 6);
    if (stem.length >= 5 && key.includes(stem)) return REGIONS_BY_ID.get(regionId);
  }

  return undefined;
}

/** Hash determinístico (mulberry32) para posições estáveis por id. */
function seededRandom(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** Nós sem sentimento nem assunto reconhecível caem numa região estável pelo id. */
export function fallbackRegion(nodeId: string): EmotionRegion {
  const random = seededRandom(nodeId);
  const index = Math.floor(random() * EMOTION_REGIONS.length);
  return EMOTION_REGIONS[index] ?? REGIONS_BY_ID.get(DEFAULT_REGION_ID)!;
}

type NodeEmotion = {
  id: string;
  title?: string;
  content?: string;
  emotion?: string | null;
  emotion_region?: string | null;
};

/**
 * Região de um nó: sentimento > região salva > assuntos do texto > fallback.
 * O sentimento manda, para que a cor nunca contradiga a energia declarada.
 */
export function nodeRegion(node: NodeEmotion): EmotionRegion {
  return (
    regionForEmotion(node.emotion) ??
    regionById(node.emotion_region) ??
    regionForText([node.title, node.content].filter(Boolean).join(" ")) ??
    fallbackRegion(node.id || node.title || "6point")
  );
}

/** Deslocamento dentro da região (distribuição esférica determinística). */
export function nodeOffset(nodeId: string, radius: number): [number, number, number] {
  const random = seededRandom(`${nodeId}:offset`);
  const distance = radius * (0.28 + 0.72 * Math.cbrt(random()));
  const theta = random() * Math.PI * 2;
  const phi = Math.acos(2 * random() - 1);
  return [
    distance * Math.sin(phi) * Math.cos(theta),
    distance * Math.cos(phi) * 0.8,
    distance * Math.sin(phi) * Math.sin(theta),
  ];
}

/** Folga entre as constelações no mapa 3D, para as cores não se misturarem. */
export const REGION_SPREAD = 1.45;

/** Centro da constelação no mapa 3D. */
export function regionCenter(region: EmotionRegion): [number, number, number] {
  return [
    region.anchor[0] * REGION_SPREAD,
    region.anchor[1] * REGION_SPREAD,
    region.anchor[2] * REGION_SPREAD,
  ];
}

/** Posição-alvo do nó no mapa: sua constelação, com um desvio estável. */
export function nodeAnchor(node: NodeEmotion): [number, number, number] {
  const region = nodeRegion(node);
  const [cx, cy, cz] = regionCenter(region);
  const [dx, dy, dz] = nodeOffset(node.id, region.radius);
  return [cx + dx, cy + dy, cz + dz];
}

/**
 * Catálogo compacto para o system prompt da IA.
 *
 * Listar as 249 palavras em toda mensagem custa tokens em cada requisição.
 * Mandamos o id da região + exemplos de sentimentos dela: o modelo escolhe um
 * sentimento da mesma família e `regionForEmotion` resolve variações depois.
 */
export const EMOTION_PROMPT_SAMPLES = 10;

export function emotionCatalogForPrompt(samples = EMOTION_PROMPT_SAMPLES) {
  return EMOTION_REGIONS.map((region) => {
    const example = region.emotions.slice(0, samples).join(", ");
    const rest = region.emotions.length > samples ? ", …" : "";
    return `- ${region.id} (${region.label}, ${region.area}): ${example}${rest}`;
  }).join("\n");
}

/** Resumo das regiões presentes no grafo (para a legenda). */
export function regionUsage(nodes: NodeEmotion[]) {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    const region = nodeRegion(node);
    counts.set(region.id, (counts.get(region.id) ?? 0) + 1);
  }
  return EMOTION_REGIONS.filter((region) => counts.has(region.id))
    .map((region) => ({ region, count: counts.get(region.id) ?? 0 }))
    .sort((a, b) => b.count - a.count);
}

export const TOTAL_EMOTIONS = EMOTION_REGIONS.reduce(
  (total, region) => total + region.emotions.length,
  0,
);
