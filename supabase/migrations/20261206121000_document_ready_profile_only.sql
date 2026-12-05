-- „Neue Belege an Trainer:innen“ ist keine Firmen-Einstellung mehr.
--
-- Ob eine Trainer:in die Mail zu einer neuen Gutschrift bzw. einem neuen Nachweis bekommt, steht
-- nur noch in ihrem Profil (profiles.mail_document_ready, Standard an). Der Firmen-Schalter
-- company_billing_settings.notify_document_ready bleibt als Spalte stehen (Ops-Skripte lesen und
-- schreiben ihn), wirkt aber nicht mehr.
--
-- Achtung beim Einspielen: Firmen, deren Schalter aus ist (Ops-Pause aus
-- scripts/ops/gutschriften-spaeter-einladen), bekommen danach für jeden neuen Beleg wieder Mails
-- an alle Personen mit Profilwert an.

create or replace function enqueue_billing_document_ready()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('credit_note', 'statement')
     and billing_notify_recipient_ok(new.trainer_id, 'document_ready') then
    insert into billing_notifications (company_id, document_id, recipient_id, kind)
    values (new.company_id, new.id, new.trainer_id, 'document_ready')
    on conflict do nothing;
  end if;
  return new;
end;
$$;

comment on column company_billing_settings.notify_document_ready is
  'Ohne Wirkung seit 20261206121000: Beleg-Mails stellt jede Person im Profil ein (profiles.mail_document_ready).';
