-- Migration 001 : schéma initial de la plateforme de vote Communautés SUP'RH.
-- À exécuter en premier dans le SQL Editor Supabase, puis 002_admin_workflows.sql.
--
-- Principes :
--  * toutes les tables ont la sécurité au niveau des lignes (RLS) activée ;
--  * les écritures sensibles (profil, validation, vote) passent uniquement par
--    des fonctions RPC « security definer » qui vérifient les droits ;
--  * le bulletin (ballots) n'est jamais relié à l'électeur : la table
--    participations dit QUI a voté, la table ballots dit POUR QUI, sans lien
--    entre les deux et sans horodatage sur le bulletin.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.communities (
  id    text primary key,
  label text not null
);

insert into public.communities(id, label) values
  ('RDC', 'République démocratique du Congo'),
  ('GABON', 'Gabon'),
  ('BENIN', 'Bénin'),
  ('COTE_IVOIRE', 'Côte d’Ivoire'),
  ('MAROC', 'Maroc')
on conflict (id) do update set label = excluded.label;

create table if not exists public.app_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role       text not null check (role in ('super_admin', 'community_admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.admin_communities (
  admin_user_id uuid not null references public.app_admins(user_id) on delete cascade,
  community_id  text not null references public.communities(id),
  primary key (admin_user_id, community_id)
);

create table if not exists public.voter_profiles (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  full_name             text not null check (char_length(full_name) between 2 and 120),
  email                 text,
  declared_community_id text not null references public.communities(id),
  community_id          text references public.communities(id),
  verification_status   text not null default 'pending'
                        check (verification_status in ('pending', 'approved', 'rejected')),
  review_note           text,
  reviewed_by           uuid references auth.users(id) on delete set null,
  reviewed_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  -- La communauté effective n'existe que pour un dossier validé.
  constraint approved_has_community check (
    (verification_status = 'approved') = (community_id is not null)
  )
);
create index if not exists voter_profiles_status_idx
  on public.voter_profiles(verification_status, declared_community_id);

create table if not exists public.elections (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 3 and 160),
  status     text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  opens_at   timestamptz,
  closes_at  timestamptz,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.candidates (
  id           uuid primary key default gen_random_uuid(),
  election_id  uuid not null references public.elections(id) on delete cascade,
  community_id text not null references public.communities(id),
  display_name text not null check (char_length(display_name) between 2 and 120),
  manifesto    text check (manifesto is null or char_length(manifesto) <= 2000),
  photo_url    text,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists candidates_election_idx on public.candidates(election_id, community_id);

-- Qui a voté (un compte = une participation par élection).
create table if not exists public.participations (
  election_id   uuid not null references public.elections(id) on delete cascade,
  voter_user_id uuid not null references auth.users(id) on delete cascade,
  community_id  text not null references public.communities(id),
  voted_at      timestamptz not null default now(),
  primary key (election_id, voter_user_id)
);

-- Pour qui (aucun lien avec l'électeur, aucun horodatage).
create table if not exists public.ballots (
  id           uuid primary key default gen_random_uuid(),
  election_id  uuid not null references public.elections(id) on delete cascade,
  community_id text not null references public.communities(id),
  candidate_id uuid not null references public.candidates(id) on delete restrict
);
create index if not exists ballots_election_idx on public.ballots(election_id, candidate_id);

-- ---------------------------------------------------------------------------
-- Fonctions d'aide (security definer pour éviter les boucles RLS)
-- ---------------------------------------------------------------------------

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.app_admins where user_id = auth.uid() and role = 'super_admin');
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.app_admins where user_id = auth.uid());
$$;

create or replace function public.is_admin_for_community(p_community_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or exists(
    select 1 from public.admin_communities ac
    join public.app_admins a on a.user_id = ac.admin_user_id
    where ac.admin_user_id = auth.uid() and ac.community_id = p_community_id
  );
$$;

create or replace function public.election_status(p_election_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select status from public.elections where id = p_election_id;
$$;

-- ---------------------------------------------------------------------------
-- Règles de cycle de vie des élections
-- brouillon → ouverte → clôturée, sans retour en arrière.
-- ---------------------------------------------------------------------------

create or replace function public.elections_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Une élection doit être créée en brouillon.';
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if not ((old.status = 'draft' and new.status = 'open')
         or (old.status = 'open' and new.status = 'closed')) then
      raise exception 'Transition de statut interdite (% → %).', old.status, new.status;
    end if;
    if new.status = 'open' then new.opens_at := coalesce(new.opens_at, now()); end if;
    if new.status = 'closed' then new.closes_at := now(); end if;
  end if;

  if old.status <> 'draft' and new.title is distinct from old.title then
    raise exception 'Le titre ne peut plus être modifié après l’ouverture.';
  end if;
  return new;
end;
$$;

drop trigger if exists elections_guard on public.elections;
create trigger elections_guard before insert or update on public.elections
for each row execute function public.elections_guard();

-- Les candidats ne se modifient que tant que l'élection est en brouillon.
create or replace function public.candidates_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  v_status := public.election_status(coalesce(new.election_id, old.election_id));
  if v_status is distinct from 'draft' then
    raise exception 'Les candidats ne peuvent être modifiés que lorsque l’élection est en brouillon.';
  end if;
  if tg_op = 'UPDATE' and new.election_id <> old.election_id then
    raise exception 'Un candidat ne peut pas changer d’élection.';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists candidates_guard on public.candidates;
create trigger candidates_guard before insert or update or delete on public.candidates
for each row execute function public.candidates_guard();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.communities       enable row level security;
alter table public.app_admins        enable row level security;
alter table public.admin_communities enable row level security;
alter table public.voter_profiles    enable row level security;
alter table public.elections         enable row level security;
alter table public.candidates        enable row level security;
alter table public.participations    enable row level security;
alter table public.ballots           enable row level security;

drop policy if exists communities_read on public.communities;
create policy communities_read on public.communities for select to anon, authenticated using (true);

drop policy if exists app_admins_read on public.app_admins;
create policy app_admins_read on public.app_admins for select to authenticated
using (user_id = auth.uid() or public.is_super_admin());

drop policy if exists admin_communities_read on public.admin_communities;
create policy admin_communities_read on public.admin_communities for select to authenticated
using (admin_user_id = auth.uid() or public.is_super_admin());

-- Un participant lit son dossier ; un responsable lit les dossiers de ses communautés.
drop policy if exists profile_read_self_or_admin on public.voter_profiles;
create policy profile_read_self_or_admin on public.voter_profiles for select to authenticated
using (user_id = auth.uid() or public.is_admin_for_community(declared_community_id));

-- Les participants voient les élections ouvertes ou clôturées (002 ajoute les brouillons pour les admins).
drop policy if exists elections_voter_read on public.elections;
create policy elections_voter_read on public.elections for select to authenticated
using (status in ('open', 'closed'));

-- Candidats : visibles par les électeurs validés de la même communauté, hors brouillon.
drop policy if exists candidates_voter_read on public.candidates;
create policy candidates_voter_read on public.candidates for select to authenticated
using (
  public.election_status(election_id) in ('open', 'closed')
  and exists (
    select 1 from public.voter_profiles vp
    where vp.user_id = auth.uid()
      and vp.verification_status = 'approved'
      and vp.community_id = candidates.community_id
  )
);

-- Candidats : gérés par les responsables de la communauté (le trigger impose le brouillon).
drop policy if exists candidates_admin_manage on public.candidates;
create policy candidates_admin_manage on public.candidates for all to authenticated
using (public.is_admin_for_community(community_id))
with check (public.is_admin_for_community(community_id));

-- participations et ballots : aucune policy → aucun accès direct.

-- Droits de base (la RLS reste le vrai filtre).
revoke all on public.participations, public.ballots from anon, authenticated;
revoke all on public.voter_profiles, public.app_admins, public.admin_communities,
              public.elections, public.candidates from anon;
revoke insert, update, delete on public.voter_profiles, public.app_admins,
              public.admin_communities from authenticated;
grant select on public.communities to anon, authenticated;
grant select on public.voter_profiles, public.app_admins, public.admin_communities,
               public.elections, public.candidates to authenticated;
grant insert, update, delete on public.candidates to authenticated;

-- ---------------------------------------------------------------------------
-- RPC
-- ---------------------------------------------------------------------------

-- Dépôt ou nouvel envoi du dossier (possible tant qu'il n'est pas validé).
create or replace function public.submit_voter_profile(p_full_name text, p_declared_community_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_name  text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_email text;
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Le nom doit contenir entre 2 et 120 caractères.';
  end if;
  if not exists(select 1 from public.communities where id = p_declared_community_id) then
    raise exception 'Communauté inconnue.';
  end if;
  if exists(select 1 from public.voter_profiles where user_id = v_uid and verification_status = 'approved') then
    raise exception 'Votre dossier est déjà validé et ne peut plus être modifié.';
  end if;

  select email into v_email from auth.users where id = v_uid;

  insert into public.voter_profiles as vp (user_id, full_name, email, declared_community_id)
  values (v_uid, v_name, v_email, p_declared_community_id)
  on conflict (user_id) do update set
    full_name             = excluded.full_name,
    email                 = excluded.email,
    declared_community_id = excluded.declared_community_id,
    community_id          = null,
    verification_status   = 'pending',
    review_note           = null,
    reviewed_by           = null,
    reviewed_at           = null,
    updated_at            = now();
end;
$$;

-- Validation ou rejet d'un dossier par un responsable.
create or replace function public.review_voter(p_user_id uuid, p_approved boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_profile public.voter_profiles%rowtype;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into v_profile from public.voter_profiles where user_id = p_user_id for update;
  if not found then raise exception 'Dossier introuvable.'; end if;
  if not public.is_admin_for_community(v_profile.declared_community_id) then
    raise exception 'Vous n’êtes pas responsable de cette communauté.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Vous ne pouvez pas valider votre propre dossier.';
  end if;
  if v_profile.verification_status <> 'pending' then
    raise exception 'Ce dossier a déjà été traité.';
  end if;
  if not p_approved and (v_note is null or char_length(v_note) < 3) then
    raise exception 'Un motif de rejet est obligatoire.';
  end if;

  update public.voter_profiles set
    verification_status = case when p_approved then 'approved' else 'rejected' end,
    community_id        = case when p_approved then declared_community_id else null end,
    review_note         = v_note,
    reviewed_by         = auth.uid(),
    reviewed_at         = now(),
    updated_at          = now()
  where user_id = p_user_id;
end;
$$;

-- Vote : un compte validé, une élection ouverte, un candidat de sa communauté, une seule fois.
create or replace function public.cast_vote(p_election_id uuid, p_candidate_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid       uuid := auth.uid();
  v_community text;
  v_election  public.elections%rowtype;
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;

  select community_id into v_community from public.voter_profiles
  where user_id = v_uid and verification_status = 'approved';
  if v_community is null then raise exception 'Votre dossier n’est pas validé.'; end if;

  select * into v_election from public.elections where id = p_election_id for share;
  if not found or v_election.status <> 'open' then raise exception 'Ce scrutin n’est pas ouvert.'; end if;
  if v_election.opens_at is not null and now() < v_election.opens_at then
    raise exception 'Ce scrutin n’a pas encore commencé.';
  end if;
  if v_election.closes_at is not null and now() > v_election.closes_at then
    raise exception 'Ce scrutin est terminé.';
  end if;

  if not exists(
    select 1 from public.candidates
    where id = p_candidate_id and election_id = p_election_id
      and community_id = v_community and active
  ) then
    raise exception 'Ce candidat n’est pas disponible pour votre communauté.';
  end if;

  begin
    insert into public.participations(election_id, voter_user_id, community_id)
    values (p_election_id, v_uid, v_community);
  exception when unique_violation then
    raise exception 'Votre participation est déjà enregistrée pour cette élection.';
  end;

  insert into public.ballots(election_id, community_id, candidate_id)
  values (p_election_id, v_community, p_candidate_id);
end;
$$;

-- Résultats : l'administrateur principal à tout moment ;
-- un responsable de communauté uniquement pour ses communautés et après clôture.
create or replace function public.admin_election_results(p_election_id uuid)
returns table(community_id text, candidate_id uuid, candidate_name text, votes bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Accès réservé aux administrateurs.'; end if;
  if not public.is_super_admin() and public.election_status(p_election_id) is distinct from 'closed' then
    raise exception 'Les résultats seront disponibles après la clôture du scrutin.';
  end if;

  return query
  select c.community_id, c.id, c.display_name, count(b.id)::bigint
  from public.candidates c
  left join public.ballots b on b.candidate_id = c.id and b.election_id = c.election_id
  where c.election_id = p_election_id
    and public.is_admin_for_community(c.community_id)
  group by c.community_id, c.id, c.display_name
  order by c.community_id, count(b.id) desc, c.display_name;
end;
$$;

-- Taux de participation par communauté (mêmes règles que les résultats).
create or replace function public.admin_election_turnout(p_election_id uuid)
returns table(community_id text, approved_voters bigint, participations bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Accès réservé aux administrateurs.'; end if;
  return query
  select cm.id,
         (select count(*) from public.voter_profiles vp
           where vp.community_id = cm.id and vp.verification_status = 'approved')::bigint,
         (select count(*) from public.participations p
           where p.election_id = p_election_id and p.community_id = cm.id)::bigint
  from public.communities cm
  where public.is_admin_for_community(cm.id)
  order by cm.id;
end;
$$;

revoke execute on function public.submit_voter_profile(text, text) from public, anon;
revoke execute on function public.review_voter(uuid, boolean, text) from public, anon;
revoke execute on function public.cast_vote(uuid, uuid) from public, anon;
revoke execute on function public.admin_election_results(uuid) from public, anon;
revoke execute on function public.admin_election_turnout(uuid) from public, anon;
grant execute on function public.submit_voter_profile(text, text) to authenticated;
grant execute on function public.review_voter(uuid, boolean, text) to authenticated;
grant execute on function public.cast_vote(uuid, uuid) to authenticated;
grant execute on function public.admin_election_results(uuid) to authenticated;
grant execute on function public.admin_election_turnout(uuid) to authenticated;

-- Fonctions internes : utilisables par les règles RLS des comptes connectés,
-- mais pas appelables par les visiteurs anonymes ni directement pour les triggers.
revoke execute on function public.is_super_admin() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_admin_for_community(text) from public, anon;
revoke execute on function public.election_status(uuid) from public, anon;
grant execute on function public.is_super_admin(), public.is_admin(),
  public.is_admin_for_community(text), public.election_status(uuid) to authenticated;
revoke execute on function public.candidates_guard() from public, anon, authenticated;
revoke execute on function public.elections_guard() from public, anon, authenticated;
