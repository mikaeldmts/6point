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
  updated_at timestamptz not null default now()
);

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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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
