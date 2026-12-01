-- Migration 002 : accès aux écrans d'administration.
-- À exécuter après 001_initial_schema.sql.

-- Les administrateurs peuvent consulter les élections, y compris les brouillons.
drop policy if exists elections_admin_read on public.elections;
create policy elections_admin_read on public.elections
for select to authenticated using (
  public.is_super_admin()
  or exists (
    select 1 from public.admin_communities ac
    where ac.admin_user_id = auth.uid()
  )
);

-- Création/modification des élections réservée à l'administrateur principal.
drop policy if exists elections_super_admin_insert on public.elections;
create policy elections_super_admin_insert on public.elections
for insert to authenticated with check (public.is_super_admin());

drop policy if exists elections_super_admin_update on public.elections;
create policy elections_super_admin_update on public.elections
for update to authenticated using (public.is_super_admin())
with check (public.is_super_admin());

grant insert, update on public.elections to authenticated;
grant select on public.elections to authenticated;

-- Les responsables doivent pouvoir consulter les dossiers de leur communauté déclarée.
-- La policy profile_read_self_or_admin de la migration 001 couvre cette règle.
-- La fonction RPC review_voter vérifie à nouveau le périmètre avant décision.

-- Important : une fois les candidats ajoutés, les responsables secondaires
-- ne doivent gérer que les candidats de leurs communautés attribuées.
-- La policy candidates_admin_manage de la migration 001 applique ce contrôle.


-- Permet au participant de savoir si sa participation a déjà été enregistrée,
-- sans exposer les bulletins ni les identités des autres votants.
create or replace function public.voter_has_voted(p_election_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists(
    select 1 from public.participations
    where election_id = p_election_id and voter_user_id = auth.uid()
  );
$$;
revoke execute on function public.voter_has_voted(uuid) from public, anon;
grant execute on function public.voter_has_voted(uuid) to authenticated;
