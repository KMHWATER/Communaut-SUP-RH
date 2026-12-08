-- Migration 004 : ajout de la communauté marocaine.
insert into public.communities(id, label)
values ('MAROC', 'Maroc')
on conflict (id) do update set label = excluded.label;
