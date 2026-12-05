-- TERRA — schéma initial. Chaque ligne appartient à un utilisateur (RLS : propriétaire uniquement).
-- Appliquer : supabase db push  (ou coller dans SQL Editor du projet Supabase)

create extension if not exists "pgcrypto";

do $$
declare t text;
begin
  foreach t in array array['farms','parcels','diagnostics','assumptions','scenarios','campaigns'] loop
    execute format($f$
      create table if not exists public.%1$I (
        id text primary key,
        owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
        data jsonb not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists %1$s_owner_idx on public.%1$I(owner);
      alter table public.%1$I enable row level security;
      drop policy if exists "%1$s_owner_all" on public.%1$I;
      create policy "%1$s_owner_all" on public.%1$I
        for all using (owner = auth.uid()) with check (owner = auth.uid());
    $f$, t);
  end loop;
end $$;

-- Colonnes dérivées utiles pour l'analyse (lecture seule, calculées depuis le JSON)
alter table public.parcels add column if not exists area_ha numeric generated always as ((data->>'areaHa')::numeric) stored;
alter table public.campaigns add column if not exists year int generated always as ((data->>'year')::int) stored;
alter table public.campaigns add column if not exists parcel_id text generated always as (data->>'parcelId') stored;
create index if not exists campaigns_parcel_year_idx on public.campaigns(parcel_id, year);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['farms','parcels','diagnostics','assumptions','scenarios','campaigns'] loop
    execute format('drop trigger if exists %1$s_touch on public.%1$I; create trigger %1$s_touch before update on public.%1$I for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;
