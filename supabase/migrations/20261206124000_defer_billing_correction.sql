-- Korrekturwunsch zu einer (meist schon bezahlten) Gutschrift „Auf nächste Gutschrift“ erledigen.
--
-- Fehlende Kurse müssen nicht per Storno + neuer Gutschrift abgerechnet werden: Die noch nicht
-- abgerechneten Kurse der Person im Monat der Gutschrift gehen als Nachmeldung auf die nächste
-- Gutschrift (defer_billing_courses, 20261201180000). Die Gutschrift bleibt unverändert und wird
-- wieder freigegeben, der Korrekturwunsch gilt als erledigt.
-- Ohne nicht abgerechnete Kurse (Kurs noch nicht eingetragen) → nothing_to_defer.

create or replace function defer_billing_correction(target_document_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
  v_res jsonb;
begin
  select * into v_doc from billing_documents where id = target_document_id for update;
  if not found or not billing_can_issue(v_doc.company_id, v_doc.studio_id) then
    raise exception 'not_authorized';
  end if;
  if v_doc.kind <> 'credit_note' or v_doc.status <> 'correction_requested' then
    raise exception 'document_not_correction_requested';
  end if;

  v_res := defer_billing_courses(v_doc.company_id, v_doc.month, v_doc.trainer_id);

  update billing_documents set status = 'approved' where id = v_doc.id;

  update billing_comments
  set resolved_at = now(), resolved_by = auth.uid()
  where document_id = v_doc.id and resolved_at is null;

  perform audit_write(
    v_doc.company_id, 'billing', 'defer_correction',
    'Korrekturwunsch von ' || audit_person_label(v_doc.trainer_id) || ' zu '
      || audit_billing_doc_label(v_doc.kind, v_doc.number, v_doc.version)
      || ': ' || (v_res ->> 'count') || ' Kurs(e) auf die nächste Gutschrift ('
      || to_char((v_res ->> 'target_month')::date, 'MM/YYYY') || ')',
    v_doc.id
  );

  return v_res;
end;
$$;

revoke all on function defer_billing_correction(uuid) from public, anon;
grant execute on function defer_billing_correction(uuid) to authenticated;

notify pgrst, 'reload schema';
