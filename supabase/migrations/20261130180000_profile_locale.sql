-- UI-Sprache pro Person (Deutsch/Englisch), umschaltbar im Benutzermenü.
-- Die eigene Zeile darf jede:r über die bestehende Policy "profiles: eigene Zeile bearbeiten"
-- ändern; neue Policies sind nicht nötig.
alter table profiles
  add column locale text not null default 'de'
  constraint profiles_locale_check check (locale in ('de', 'en'));
