create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code_hash text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  party_id uuid not null references public.parties(id) on delete cascade,
  username text not null,
  cups_count integer not null default 0 check (cups_count >= 0),
  is_admin boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (party_id, username)
);

create table if not exists public.cup_logs (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.parties(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  actor_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  delta integer not null default 0,
  previous_count integer not null default 0,
  new_count integer not null default 0,
  created_at timestamptz not null default now()
);

create or replace function public.is_party_admin(pid uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and party_id = pid and is_admin
  );
$$;

create or replace function public.current_party_id()
returns uuid
language sql stable security definer
set search_path = public
as $$
  select party_id from public.profiles where id = auth.uid();
$$;

alter table public.parties enable row level security;
alter table public.profiles enable row level security;
alter table public.cup_logs enable row level security;

drop policy if exists "party members read profiles" on public.profiles;
create policy "party members read profiles"
on public.profiles for select to authenticated
using (party_id = public.current_party_id());

drop policy if exists "members read party" on public.parties;
create policy "members read party"
on public.parties for select to authenticated
using (id = public.current_party_id());

drop policy if exists "admins read logs" on public.cup_logs;
create policy "admins read logs"
on public.cup_logs for select to authenticated
using (public.is_party_admin(party_id));

revoke insert, update, delete on public.profiles from anon, authenticated;
revoke all on public.cup_logs from anon, authenticated;
grant select on public.profiles, public.parties to authenticated;

create or replace function public.join_party(p_code text, p_username text)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  pid uuid;
begin
  if auth.uid() is null then
    raise exception 'Faça login primeiro';
  end if;
  if length(trim(p_username)) < 2 then
    raise exception 'Apelido muito curto';
  end if;

  select id into pid
  from public.parties
  where join_code_hash = encode(extensions.digest(upper(trim(p_code)), 'sha256'), 'hex');

  if pid is null then
    raise exception 'Código da festa inválido';
  end if;

  insert into public.profiles (id, party_id, username)
  values (auth.uid(), pid, trim(p_username))
  on conflict (id) do update set username = excluded.username;
end;
$$;

create or replace function public.change_cups(p_delta integer)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  oldc integer;
  newc integer;
  pid uuid;
begin
  if p_delta not in (-1, 1) then
    raise exception 'Use +1 ou -1';
  end if;

  select cups_count, party_id into oldc, pid
  from public.profiles where id = auth.uid() for update;

  if not found then
    raise exception 'Perfil não encontrado';
  end if;

  newc := greatest(0, oldc + p_delta);

  update public.profiles
  set cups_count = newc, updated_at = now()
  where id = auth.uid();

  insert into public.cup_logs
    (party_id, target_user_id, actor_user_id, action, delta, previous_count, new_count)
  values
    (pid, auth.uid(), auth.uid(),
     case when newc > oldc then 'ADD_CUP' else 'REMOVE_CUP' end,
     newc - oldc, oldc, newc);

  return newc;
end;
$$;

create or replace function public.admin_set_cups(p_target_user_id uuid, p_new_count integer)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  pid uuid;
  oldc integer;
begin
  if p_new_count < 0 then
    raise exception 'Valor inválido';
  end if;

  select party_id into pid
  from public.profiles
  where id = auth.uid() and is_admin;

  if pid is null then
    raise exception 'Apenas admin';
  end if;

  select cups_count into oldc
  from public.profiles
  where id = p_target_user_id and party_id = pid
  for update;

  if not found then
    raise exception 'Jogador não encontrado';
  end if;

  update public.profiles
  set cups_count = p_new_count, updated_at = now()
  where id = p_target_user_id;

  insert into public.cup_logs
    (party_id, target_user_id, actor_user_id, action, delta, previous_count, new_count)
  values
    (pid, p_target_user_id, auth.uid(), 'ADMIN_EDIT',
     p_new_count - oldc, oldc, p_new_count);
end;
$$;

create or replace function public.reset_party()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  pid uuid;
begin
  select party_id into pid
  from public.profiles
  where id = auth.uid() and is_admin;

  if pid is null then
    raise exception 'Apenas admin';
  end if;

  insert into public.cup_logs
    (party_id, target_user_id, actor_user_id, action, delta, previous_count, new_count)
  select party_id, id, auth.uid(), 'RESET_GAME',
         -cups_count, cups_count, 0
  from public.profiles
  where party_id = pid;

  update public.profiles
  set cups_count = 0, updated_at = now()
  where party_id = pid;
end;
$$;

revoke all on function public.join_party(text, text) from public;
revoke all on function public.change_cups(integer) from public;
revoke all on function public.admin_set_cups(uuid, integer) from public;
revoke all on function public.reset_party() from public;

grant execute on function public.join_party(text, text) to authenticated;
grant execute on function public.change_cups(integer) to authenticated;
grant execute on function public.admin_set_cups(uuid, integer) to authenticated;
grant execute on function public.reset_party() to authenticated;

-- Troque o código abaixo por um código secreto antes de executar.
insert into public.parties (name, join_code_hash)
values (
  'Party of the Beach',
  encode(extensions.digest(upper(trim('ALTERE-ESTE-CODIGO-ANTES-DE-EXECUTAR')), 'sha256'), 'hex')
)
on conflict (join_code_hash) do nothing;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end;
$$;
