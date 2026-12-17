-- Vistrel Cloud: AI graphics
--
-- Additive only. One row per "describe it and we'll make it" request: the job
-- queue for the background function, the per-church monthly allowance, and a
-- record of what each generation used. Only the server (service role) reads
-- or writes it; the app checks the caller's role first.

create table public.ai_generations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  prompt text not null check (char_length(prompt) between 1 and 600),
  -- Brand kit, screen size and clock captured at request time (see src/lib/ai/run.ts).
  input jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'working', 'done', 'failed')),
  error text,
  note text,
  template_id text,
  design_id uuid references public.designs (id) on delete set null,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index ai_generations_org_month_idx on public.ai_generations (org_id, created_at);
comment on table public.ai_generations is 'AI graphics: job queue, monthly allowance and usage. Service role only.';

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.ai_generations from anon, authenticated;
grant all on public.ai_generations to service_role;
alter table public.ai_generations enable row level security;
