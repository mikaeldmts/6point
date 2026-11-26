export type SubscriptionStatus =
  | "trial"
  | "active"
  | "pending"
  | "expired"
  | "blocked"
  | "paused"
  | "cancelled";

/** Meio de assinatura escolhido pelo usuário. */
export type SubscriptionMethod = "recurring" | "one_time";

export type Profile = {
  id: string;
  email: string | null;
  is_admin: boolean;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string | null;
  mp_preapproval_id: string | null;
  /** "recurring" = débito automático (MERCADOPAGO_ACCESS_TOKEN); "one_time" = pagamento único no checkout transparente. */
  subscription_method?: SubscriptionMethod | null;
  /** Último pagamento único aplicado (evita somar 30 dias duas vezes). */
  mp_last_payment_id?: string | null;
  /** Pagamento único válido até esta data; o acesso cai quando passa. */
  access_paid_until?: string | null;
  /** Admin resetou a senha: ao entrar, o app pede para criar uma nova. */
  password_reset_required?: boolean;
  /** Cota diária própria de mensagens; null/ausente = usa a cota global (0 = sem limite). */
  daily_message_limit?: number | null;
  created_at: string;
  updated_at: string;
};

export type MemoryNode = {
  id: string;
  user_id?: string;
  title: string;
  content: string;
  /** Sentimento específico do assunto (ex.: "saudade", "orgulho") */
  emotion?: string | null;
  /** Região cerebral que guarda esse sentimento (ex.: "saudade") */
  emotion_region?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type MemoryEdge = {
  id: string;
  user_id?: string;
  source_id: string;
  target_id: string;
  label: string | null;
  created_at?: string;
};

export type AgendaEvent = {
  id: string;
  user_id: string;
  title: string;
  details: string | null;
  starts_at: string;
  source: "chat" | "telegram" | "manual";
  status: "scheduled" | "done" | "cancelled";
  /** Recebe o lembrete no dia (Telegram + sino do app). */
  remind_on_day: boolean;
  telegram_notified_at: string | null;
  /** Resumo do dia (08:00 SP) já enviado pelo Telegram. */
  day_digest_sent_at?: string | null;
  /** Aviso de "1 hora antes" já enviado pelo Telegram. */
  hour_before_sent_at?: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AccessState = {
  hasAccess: boolean;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  isAdmin: boolean;
};

export type SystemSettings = {
  subscription_price: number;
  free_trial_enabled: boolean;
  /** Link da logo do site; vazio = logo padrão (`/logo.jpg`). */
  logo_url: string;
  /** Admin permitiu novos cadastros (a rota de cadastro recusa quando false). */
  allow_signups: boolean;
  /** Cota diária padrão de mensagens; 0 = sem limite. */
  daily_message_limit: number;
};

export type AccessLinkInfo = {
  id: string;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
};
