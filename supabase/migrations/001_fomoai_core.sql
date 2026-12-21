-- FOMOAI production persistence schema
-- Apply in the Supabase SQL Editor. All timestamps are UTC (timestamptz).
create extension if not exists pgcrypto;

create table if not exists public.tokens (
  id uuid primary key default gen_random_uuid(),
  chain text not null check (chain in ('solana','ethereum')),
  address text not null,
  pair_address text,
  name text,
  symbol text,
  image_url text,
  dex_id text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  unique(chain,address)
);
create index if not exists tokens_chain_last_seen_idx on public.tokens(chain,last_seen_at desc);

create table if not exists public.market_snapshots (
  id bigint generated always as identity primary key,
  token_id uuid not null references public.tokens(id) on delete cascade,
  captured_at timestamptz not null default now(),
  price_usd numeric,
  market_cap_usd numeric,
  fdv_usd numeric,
  liquidity_usd numeric,
  volume_5m_usd numeric,
  volume_1h_usd numeric,
  volume_24h_usd numeric,
  change_5m_pct numeric,
  change_1h_pct numeric,
  change_24h_pct numeric,
  buys_5m integer,
  sells_5m integer,
  buys_1h integer,
  sells_1h integer,
  source text not null default 'dexscreener',
  raw jsonb not null default '{}'::jsonb
);
create index if not exists market_snapshots_token_time_idx on public.market_snapshots(token_id,captured_at desc);

create table if not exists public.ai_signals (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references public.tokens(id) on delete cascade,
  created_at timestamptz not null default now(),
  signal text not null check(signal in ('BUY','SELL','WATCH','HIGH RISK')),
  score smallint not null check(score between 0 and 100),
  model_version text not null,
  reasons jsonb not null default '[]'::jsonb,
  risk_flags jsonb not null default '[]'::jsonb,
  feature_snapshot jsonb not null default '{}'::jsonb
);
create index if not exists ai_signals_created_idx on public.ai_signals(created_at desc);
create index if not exists ai_signals_token_created_idx on public.ai_signals(token_id,created_at desc);

create table if not exists public.security_scans (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references public.tokens(id) on delete cascade,
  scanned_at timestamptz not null default now(),
  provider text not null,
  risk_level text check(risk_level in ('low','medium','high','unknown')),
  risk_score numeric,
  checks jsonb not null default '{}'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  raw jsonb not null default '{}'::jsonb
);
create index if not exists security_scans_token_time_idx on public.security_scans(token_id,scanned_at desc);

create table if not exists public.whale_events (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references public.tokens(id) on delete cascade,
  observed_at timestamptz not null default now(),
  chain_tx_hash text,
  wallet_address text,
  side text check(side in ('buy','sell','unknown')),
  amount_usd numeric,
  token_amount numeric,
  source text not null,
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists whale_events_token_time_idx on public.whale_events(token_id,observed_at desc);

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'My watchlist',
  created_at timestamptz not null default now()
);
create index if not exists watchlists_user_idx on public.watchlists(user_id);
create table if not exists public.watchlist_items (
  watchlist_id uuid not null references public.watchlists(id) on delete cascade,
  token_id uuid not null references public.tokens(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key(watchlist_id,token_id)
);
create table if not exists public.user_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_id uuid references public.tokens(id) on delete set null,
  signal_id uuid references public.ai_signals(id) on delete set null,
  alert_type text not null,
  title text not null,
  body text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists user_alerts_user_time_idx on public.user_alerts(user_id,created_at desc);

alter table public.tokens enable row level security;
alter table public.market_snapshots enable row level security;
alter table public.ai_signals enable row level security;
alter table public.security_scans enable row level security;
alter table public.whale_events enable row level security;
alter table public.user_profiles enable row level security;
alter table public.watchlists enable row level security;
alter table public.watchlist_items enable row level security;
alter table public.user_alerts enable row level security;

-- Public market intelligence is read-only to browser clients.
drop policy if exists "Public can read tokens" on public.tokens;
create policy "Public can read tokens" on public.tokens for select to anon,authenticated using (true);
drop policy if exists "Public can read snapshots" on public.market_snapshots;
create policy "Public can read snapshots" on public.market_snapshots for select to anon,authenticated using (true);
drop policy if exists "Public can read signals" on public.ai_signals;
create policy "Public can read signals" on public.ai_signals for select to anon,authenticated using (true);
drop policy if exists "Public can read security scans" on public.security_scans;
create policy "Public can read security scans" on public.security_scans for select to anon,authenticated using (true);
drop policy if exists "Public can read whale events" on public.whale_events;
create policy "Public can read whale events" on public.whale_events for select to anon,authenticated using (true);

drop policy if exists "Users manage own profile" on public.user_profiles;
create policy "Users manage own profile" on public.user_profiles for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists "Users manage own watchlists" on public.watchlists;
create policy "Users manage own watchlists" on public.watchlists for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists "Users manage own watchlist items" on public.watchlist_items;
create policy "Users manage own watchlist items" on public.watchlist_items for all to authenticated using (
  exists(select 1 from public.watchlists w where w.id=watchlist_id and w.user_id=auth.uid())
) with check (
  exists(select 1 from public.watchlists w where w.id=watchlist_id and w.user_id=auth.uid())
);
drop policy if exists "Users manage own alerts" on public.user_alerts;
create policy "Users manage own alerts" on public.user_alerts for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);

-- No browser INSERT/UPDATE/DELETE policies on market tables.
-- Ingestion must run server-side using a Supabase service-role secret stored only
-- in the server environment or a secured Supabase Edge Function.
