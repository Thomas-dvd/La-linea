-- TERRA : schéma initial. Chaque ligne appartient à un utilisateur (RLS : propriétaire uniquement).
-- Appliquer : supabase db push, ou coller dans le SQL Editor du projet.

do $$
declare t text;
begin
  foreach t in array array['farms','parcels','diagnostics','assumptions','scenarios','campaigns'] loop
    execute format($f$
      create table if not exists public.%1$I (
        id text not null check (char_length(id) between 1 and 100),
        owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
        data jsonb not null check (pg_column_size(data) < 2000000),
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        primary key (owner, id)
      );
      alter table public.%1$I enable row level security;
      alter table public.%1$I force row level security;
      revoke all on public.%1$I from anon;
      grant select, insert, update, delete on public.%1$I to authenticated;
      drop policy if exists "%1$s_owner_select" on public.%1$I;
      drop policy if exists "%1$s_owner_insert" on public.%1$I;
      drop policy if exists "%1$s_owner_update" on public.%1$I;
      drop policy if exists "%1$s_owner_delete" on public.%1$I;
      create policy "%1$s_owner_select" on public.%1$I for select to authenticated using (owner = (select auth.uid()));
      create policy "%1$s_owner_insert" on public.%1$I for insert to authenticated with check (owner = (select auth.uid()));
      create policy "%1$s_owner_update" on public.%1$I for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
      create policy "%1$s_owner_delete" on public.%1$I for delete to authenticated using (owner = (select auth.uid()));
    $f$, t);
  end loop;
end $$;

-- Colonnes dérivées utiles pour l'analyse (lecture seule, calculées depuis le JSON).
alter table public.parcels add column if not exists area_ha numeric
  generated always as (case when jsonb_typeof(data->'areaHa') = 'number' then (data->>'areaHa')::numeric end) stored;
alter table public.campaigns add column if not exists year int
  generated always as (case when jsonb_typeof(data->'year') = 'number' then (data->>'year')::numeric::int end) stored;
alter table public.campaigns add column if not exists parcel_id text generated always as (data->>'parcelId') stored;
create index if not exists campaigns_owner_parcel_year_idx on public.campaigns(owner, parcel_id, year);

create or replace function public.touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['farms','parcels','diagnostics','assumptions','scenarios','campaigns'] loop
    execute format('drop trigger if exists %1$s_touch on public.%1$I; create trigger %1$s_touch before update on public.%1$I for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;
