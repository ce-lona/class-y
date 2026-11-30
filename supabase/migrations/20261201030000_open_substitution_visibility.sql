-- Offene Vertretungen für Trainer:innen ausblenden (Handy-Prototyp trainer-mobil.html):
--
--   1. open_substitution_hidden: einzelne Ausschreibungen, die eine Person ausgeblendet hat.
--   2. open_substitution_studios: Studios, aus denen eine Person Ausschreibungen sehen will
--      (Profil › Benachrichtigungen). Keine Zeile = alle Studios. Alle anderen gelten als
--      ausgeblendet und bleiben über „ausgeblendete zeigen“ erreichbar.
--
-- Beides sind nur Anzeige-Wünsche der Person selbst: lesen und ändern nur die eigenen Zeilen.
-- get_open_substitutions() bleibt unverändert (liefert weiter alle), gefiltert wird im Client.

-- ─────────────────────────────────────────────────────────────────
-- 1. EINZELN AUSGEBLENDET
-- ─────────────────────────────────────────────────────────────────
create table open_substitution_hidden (
  user_id        uuid not null references auth.users(id) on delete cascade,
  assignment_id  uuid not null references substitute_assignments(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (user_id, assignment_id)
);

alter table open_substitution_hidden enable row level security;

create policy "open_substitution_hidden: eigene lesen"
  on open_substitution_hidden for select
  using (user_id = auth.uid());

create policy "open_substitution_hidden: eigene anlegen"
  on open_substitution_hidden for insert
  with check (user_id = auth.uid());

create policy "open_substitution_hidden: eigene löschen"
  on open_substitution_hidden for delete
  using (user_id = auth.uid());

revoke all on open_substitution_hidden from anon;
revoke update on open_substitution_hidden from authenticated;
grant select, insert, delete on open_substitution_hidden to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. STUDIO-AUSWAHL
-- ─────────────────────────────────────────────────────────────────
create table open_substitution_studios (
  user_id     uuid not null references auth.users(id) on delete cascade,
  studio_id   uuid not null references studios(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, studio_id)
);

alter table open_substitution_studios enable row level security;

create policy "open_substitution_studios: eigene lesen"
  on open_substitution_studios for select
  using (user_id = auth.uid());

create policy "open_substitution_studios: eigene anlegen"
  on open_substitution_studios for insert
  with check (user_id = auth.uid());

create policy "open_substitution_studios: eigene löschen"
  on open_substitution_studios for delete
  using (user_id = auth.uid());

revoke all on open_substitution_studios from anon;
revoke update on open_substitution_studios from authenticated;
grant select, insert, delete on open_substitution_studios to authenticated;
