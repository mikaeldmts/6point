-- =============================================================
-- 6point — schema completo (tabelas, triggers, RLS, seed)
-- Rode este arquivo inteiro no SQL Editor do Supabase.
-- =============================================================

create extension if not exists pgcrypto;

-- -------------------------------------------------------------
-- Configurações globais (linha única, id = 1)
-- -------------------------------------------------------------
create table if not exists public.system_settings (
  id integer primary key default 1 check (id = 1),
  subscription_price numeric(10, 2) not null default 9.99 check (subscription_price >= 0),
  free_trial_enabled boolean not null default true,
  logo_url text not null default '',
  -- Admin pode fechar o cadastro (a rota /api/auth/signup recusa novos usuários).
  allow_signups boolean not null default true,
  -- Cota diária padrão de mensagens; 0 = sem limite. O perfil pode sobrescrever.
  daily_message_limit integer not null default 0 check (daily_message_limit >= 0),
  updated_at timestamptz not null default now()
);

-- Bancos criados antes da logo configurável: rode esta linha no SQL Editor.
alter table public.system_settings add column if not exists logo_url text not null default '';

-- Bancos criados antes do controle de cadastros e de cotas.
alter table public.system_settings add column if not exists allow_signups boolean not null default true;
alter table public.system_settings add column if not exists daily_message_limit integer not null default 0;

insert into public.system_settings (id, subscription_price, free_trial_enabled)
values (1, 9.99, true)
on conflict (id) do nothing;

-- -------------------------------------------------------------
-- Perfis de usuário (1:1 com auth.users)
-- -------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  is_admin boolean not null default false,
  subscription_status text not null default 'pending'
    check (subscription_status in ('trial', 'active', 'pending', 'expired', 'blocked', 'paused', 'cancelled')),
  trial_ends_at timestamptz,
  mp_preapproval_id text,
  -- Reset pedido pelo admin: o app exige criar uma nova senha no próximo login.
  password_reset_required boolean not null default false,
  -- Cota diária própria; null = usa a cota padrão de system_settings.
  daily_message_limit integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bancos criados antes do reset pelo admin: rode esta linha no SQL Editor.
alter table public.profiles add column if not exists password_reset_required boolean not null default false;

-- Bancos criados antes do controle de cotas: cota própria do usuário (0 = sem limite).
alter table public.profiles add column if not exists daily_message_limit integer;

create index if not exists profiles_email_idx on public.profiles (lower(email));

-- -------------------------------------------------------------
-- Nós e conexões da memória neural
-- -------------------------------------------------------------
create table if not exists public.memory_nodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default 'Novo nó',
  content text not null default '',
  -- energia emocional: sentimento específico + região cerebral (cor no mapa)
  emotion text,
  emotion_region text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bancos criados antes do mapa emocional: adiciona as colunas sem perder dados.
alter table public.memory_nodes add column if not exists emotion text;
alter table public.memory_nodes add column if not exists emotion_region text;

create index if not exists memory_nodes_user_idx on public.memory_nodes (user_id, updated_at desc);
create index if not exists memory_nodes_region_idx on public.memory_nodes (user_id, emotion_region);

create table if not exists public.memory_edges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  source_id uuid not null references public.memory_nodes (id) on delete cascade,
  target_id uuid not null references public.memory_nodes (id) on delete cascade,
  label text,
  created_at timestamptz not null default now(),
  constraint memory_edges_distinct_nodes check (source_id <> target_id),
  constraint memory_edges_unique_pair unique (user_id, source_id, target_id)
);

create index if not exists memory_edges_user_idx on public.memory_edges (user_id);
create index if not exists memory_edges_source_idx on public.memory_edges (source_id);
create index if not exists memory_edges_target_idx on public.memory_edges (target_id);

-- -------------------------------------------------------------
-- Links diretos revogáveis (guardamos apenas o hash do token)
-- -------------------------------------------------------------
create table if not exists public.access_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique,
  label text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists access_links_user_idx on public.access_links (user_id, is_active);

-- -------------------------------------------------------------
-- Consumo diário de mensagens (cota do painel admin)
-- Uma linha por mensagem enviada ao agente (app ou Telegram).
-- -------------------------------------------------------------
create table if not exists public.message_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  source text not null default 'app' check (source in ('app', 'telegram')),
  created_at timestamptz not null default now()
);

create index if not exists message_usage_user_day_idx on public.message_usage (user_id, created_at desc);

-- Acesso somente pelo service role (rotas do app e webhook do Telegram).
alter table public.message_usage enable row level security;

-- -------------------------------------------------------------
-- Cota diária atômica: decide E registra na mesma transação.
-- A rota do chat e o webhook do Telegram chamam esta função. Sem ela o app
-- cai para o caminho em JavaScript (conta, depois insere), que tem uma janela
-- de corrida entre envios simultâneos.
-- Rode este bloco também em bancos que já usavam o schema antigo.
-- -------------------------------------------------------------
create or replace function public.consume_message_quota(p_user_id uuid, p_source text default 'app')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_own integer;
  v_global integer;
  v_limit integer;
  v_used integer;
  v_source text := case when p_source in ('app', 'telegram') then p_source else 'app' end;
  -- Meia-noite UTC: é o horário em que o contador zera no app.
  v_day timestamptz := (date_trunc('day', now() at time zone 'utc') at time zone 'utc');
begin
  -- Trava a linha do perfil: dois envios simultâneos não somam a mesma vaga.
  select daily_message_limit into v_own
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    return jsonb_build_object(
      'allowed', false, 'limit', 0, 'used', 0, 'unlimited', false, 'error', 'profile_not_found'
    );
  end if;

  select daily_message_limit into v_global from public.system_settings where id = 1;
  -- Cota própria (mesmo 0) manda; 0 = sem limite.
  v_limit := coalesce(v_own, v_global, 0);
  if v_limit < 0 then
    v_limit := 0;
  end if;

  select count(*) into v_used
  from public.message_usage
  where user_id = p_user_id and created_at >= v_day;

  if v_limit > 0 and v_used >= v_limit then
    return jsonb_build_object(
      'allowed', false, 'limit', v_limit, 'used', v_used, 'unlimited', false
    );
  end if;

  insert into public.message_usage (user_id, source) values (p_user_id, v_source);

  return jsonb_build_object(
    'allowed', true,
    'limit', v_limit,
    'used', v_used + 1,
    'unlimited', v_limit = 0
  );
end;
$$;

grant execute on function public.consume_message_quota(uuid, text) to service_role;

-- -------------------------------------------------------------
-- updated_at automático
-- -------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists memory_nodes_set_updated_at on public.memory_nodes;
create trigger memory_nodes_set_updated_at
  before update on public.memory_nodes
  for each row execute function public.set_updated_at();

drop trigger if exists system_settings_set_updated_at on public.system_settings;
create trigger system_settings_set_updated_at
  before update on public.system_settings
  for each row execute function public.set_updated_at();

-- -------------------------------------------------------------
-- Trigger: cria perfil ao nascer um usuário no Supabase Auth
-- (respeita o teste grátis de 1 dia configurado em system_settings)
-- -------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trial_enabled boolean := true;
begin
  select coalesce(bool_or(free_trial_enabled), true) into trial_enabled
  from public.system_settings
  where id = 1;

  insert into public.profiles (id, email, subscription_status, trial_ends_at)
  values (
    new.id,
    new.email,
    case when trial_enabled then 'trial' else 'pending' end,
    case when trial_enabled then now() + interval '1 day' else null end
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -------------------------------------------------------------
-- RLS
-- -------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.memory_nodes enable row level security;
alter table public.memory_edges enable row level security;
alter table public.access_links enable row level security;
alter table public.system_settings enable row level security;

-- profiles: cada usuário lê e atualiza apenas o próprio perfil
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- memory_nodes: apenas dono
drop policy if exists "memory_nodes_select_own" on public.memory_nodes;
create policy "memory_nodes_select_own" on public.memory_nodes
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "memory_nodes_insert_own" on public.memory_nodes;
create policy "memory_nodes_insert_own" on public.memory_nodes
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "memory_nodes_update_own" on public.memory_nodes;
create policy "memory_nodes_update_own" on public.memory_nodes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "memory_nodes_delete_own" on public.memory_nodes;
create policy "memory_nodes_delete_own" on public.memory_nodes
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- memory_edges: apenas dono
drop policy if exists "memory_edges_select_own" on public.memory_edges;
create policy "memory_edges_select_own" on public.memory_edges
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "memory_edges_insert_own" on public.memory_edges;
create policy "memory_edges_insert_own" on public.memory_edges
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "memory_edges_delete_own" on public.memory_edges;
create policy "memory_edges_delete_own" on public.memory_edges
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- access_links: usuário vê seus próprios links (o token nunca é armazenado)
drop policy if exists "access_links_select_own" on public.access_links;
create policy "access_links_select_own" on public.access_links
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "access_links_insert_own" on public.access_links;
create policy "access_links_insert_own" on public.access_links
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "access_links_update_own" on public.access_links;
create policy "access_links_update_own" on public.access_links
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- system_settings: leitura pública autenticada (escrita só via service role / admin)
drop policy if exists "system_settings_select_authenticated" on public.system_settings;
create policy "system_settings_select_authenticated" on public.system_settings
  for select to authenticated
  using (true);

-- -------------------------------------------------------------
-- Permissões explícitas
-- -------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.memory_nodes to authenticated;
grant select, insert, delete on public.memory_edges to authenticated;
grant select, insert, update, delete on public.access_links to authenticated;
grant select on public.system_settings to authenticated;

-- -------------------------------------------------------------
-- Realtime para o grafo atualizar sozinho durante o chat
-- -------------------------------------------------------------
alter table public.memory_nodes replica identity full;
alter table public.memory_edges replica identity full;

do $$
begin
  begin
    alter publication supabase_realtime add table public.memory_nodes;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;

  begin
    alter publication supabase_realtime add table public.memory_edges;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
end;
$$;

-- -------------------------------------------------------------
-- (Opcional) marcar o admin principal pelo e-mail.
-- A aplicação também promove automaticamente o e-mail de ADMIN_EMAIL.
-- Troque o e-mail abaixo se quiser já deixar pronto no banco:
-- update public.profiles set is_admin = true where lower(email) = lower('voce@exemplo.com');
-- -------------------------------------------------------------

-- -------------------------------------------------------------
-- Telegram: bot que conversa com o mesmo cérebro do app
-- Rode este bloco também em bancos que já usavam o schema antigo.
-- -------------------------------------------------------------

-- Uma conta do 6point por Telegram e um Telegram por conta.
create table if not exists public.telegram_links (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null unique,
  telegram_username text,
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Códigos temporários mostrados no app e enviados ao bot com /vincular.
create table if not exists public.telegram_link_codes (
  code text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists telegram_link_codes_user_idx
  on public.telegram_link_codes (user_id, used_at);

-- Histórico da conversa no Telegram (contexto da IA; a memória fica em memory_nodes).
create table if not exists public.telegram_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  telegram_chat_id bigint not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists telegram_messages_chat_idx
  on public.telegram_messages (telegram_chat_id, created_at desc);

-- Deduplicação: o Telegram reenvia updates quando a resposta demora.
create table if not exists public.telegram_updates (
  update_id bigint primary key,
  created_at timestamptz not null default now()
);

-- Acesso somente pelo service role (o webhook e as rotas do app). Nenhuma policy:
-- o navegador nunca lê/escreve essas tabelas diretamente.
alter table public.telegram_links enable row level security;
alter table public.telegram_link_codes enable row level security;
alter table public.telegram_messages enable row level security;
alter table public.telegram_updates enable row level security;

-- -------------------------------------------------------------
-- Agenda: compromissos detectados na conversa (ou criados à mão)
-- Rode este bloco também em bancos que já usavam o schema antigo.
-- -------------------------------------------------------------
create table if not exists public.agenda_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  details text,
  starts_at timestamptz not null,
  -- de onde veio: chat do app, conversa no Telegram ou criação manual
  source text not null default 'chat' check (source in ('chat', 'telegram', 'manual')),
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  -- recebe o lembrete no dia (Telegram + sino do app)
  remind_on_day boolean not null default true,
  -- quando o lembrete do dia (resumo das 08:00) já foi enviado
  telegram_notified_at timestamptz,
  -- quando o lembrete de "1 hora antes" já foi enviado
  day_digest_sent_at timestamptz,
  hour_before_sent_at timestamptz,
  -- quando o usuário viu o aviso no app (some o destaque)
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bancos criados antes do sino de notificações.
alter table public.agenda_events add column if not exists acknowledged_at timestamptz;
-- Bancos criados antes dos lembretes 2x (resumo do dia + 1 hora antes).
alter table public.agenda_events add column if not exists day_digest_sent_at timestamptz;
alter table public.agenda_events add column if not exists hour_before_sent_at timestamptz;

alter table public.agenda_events replica identity full;

create index if not exists agenda_events_user_time_idx
  on public.agenda_events (user_id, starts_at);
create index if not exists agenda_events_reminder_idx
  on public.agenda_events (starts_at)
  where telegram_notified_at is null;

drop trigger if exists agenda_events_set_updated_at on public.agenda_events;
create trigger agenda_events_set_updated_at
  before update on public.agenda_events
  for each row execute function public.set_updated_at();

alter table public.agenda_events enable row level security;

drop policy if exists "agenda_events_select_own" on public.agenda_events;
create policy "agenda_events_select_own" on public.agenda_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "agenda_events_insert_own" on public.agenda_events;
create policy "agenda_events_insert_own" on public.agenda_events
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "agenda_events_update_own" on public.agenda_events;
create policy "agenda_events_update_own" on public.agenda_events
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "agenda_events_delete_own" on public.agenda_events;
create policy "agenda_events_delete_own" on public.agenda_events
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.agenda_events to authenticated;

-- O sino do app recebe os compromissos novos em tempo real.
do $$
begin
  begin
    alter publication supabase_realtime add table public.agenda_events;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
end;
$$;

-- -------------------------------------------------------------
-- Push do navegador (PWA): assinaturas geradas pelo navegador.
-- Rode este bloco também em bancos que já usavam o schema antigo.
-- -------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- o endpoint é único por navegador/dispositivo
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

-- Acesso somente pelo service role (as rotas /api/push). Nenhuma policy:
-- o navegador nunca lê/escreve essa tabela diretamente.
alter table public.push_subscriptions enable row level security;

-- -------------------------------------------------------------
-- Dois meios de assinatura no Mercado Pago:
-- - recurring:  débito automático (app com MERCADOPAGO_ACCESS_TOKEN)
-- - one_time:   pagamento único via Checkout Pro (MERCADOPAGO_ACCESS_TOKEN2),
--               renovado manualmente pelo usuário a cada 30 dias.
-- Rode este bloco também em bancos que já usavam o schema antigo.
-- -------------------------------------------------------------
alter table public.profiles add column if not exists subscription_method text
  check (subscription_method in ('recurring', 'one_time'));
alter table public.profiles add column if not exists access_paid_until timestamptz;
-- Checkout transparente: último pagamento único aplicado (idempotência do webhook/polling).
alter table public.profiles add column if not exists mp_last_payment_id text;

-- -------------------------------------------------------------
-- Notificações: preferências do usuário + "pergunta do dia".
-- Rode este bloco também em bancos que já usavam o schema antigo.
-- -------------------------------------------------------------
-- Lembretes de compromissos (push do navegador / notificação local no app).
alter table public.profiles add column if not exists notify_reminders boolean not null default true;
-- Pergunta do dia ("gostaria de anotar algo hoje?") — algumas vezes ao dia.
alter table public.profiles add column if not exists notify_nudges boolean not null default true;

-- Um registro por (usuário, dia, horário): a mesma pergunta nunca sai duas vezes.
create table if not exists public.nudge_log (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  slot text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, day, slot)
);

-- Acesso somente pelo service role (rotas de API e cron). Sem policies.
alter table public.nudge_log enable row level security;
