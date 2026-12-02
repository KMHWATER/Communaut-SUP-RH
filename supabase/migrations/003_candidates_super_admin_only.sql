-- Migration 003 : seuls les administrateurs principaux gèrent les candidats.
-- Les responsables de communauté valident les dossiers de leur communauté
-- et consultent les résultats après la clôture, sans accès à la gestion des scrutins.
drop policy if exists candidates_admin_manage on public.candidates;
create policy candidates_admin_manage on public.candidates for all to authenticated
using (public.is_super_admin())
with check (public.is_super_admin());
