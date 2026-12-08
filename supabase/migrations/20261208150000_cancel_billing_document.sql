-- Gutschrift stornieren ohne neue Gutschrift (Entscheidung jd, 08.12.2026).
--
-- Bisher entstand eine Stornogutschrift nur beim Neu-Ausstellen (billing_issue_internal: Storno +
-- neue Gutschrift). Neu: Admins (und die Kurskoordination mit Abrechnungsrecht) stornieren eine
-- Gutschrift mit Pflicht-Grund. Es entsteht eine Stornogutschrift mit eigener Nummer (Trigger
-- billing_documents_number_scheme), Grund und Hinweis „standalone“ im Snapshot (PDF-Texte).
--   • War die Gutschrift schon bezahlt, ist der Storno ein Verrechnungsposten
--     (20261206123000_payment_carry_over): der Betrag wird mit der nächsten Überweisung an die
--     Person verrechnet. Eine Rückzahlung wird nicht angefordert.
--   • Nicht bezahlt: es wird nichts überwiesen.
--   • Die Kurse gelten danach als nicht abgerechnet. Stehen sie weiter im Monat, erscheint die
--     Person wieder unter „Neu“ (dann Kurse korrigieren oder nicht neu ausstellen).
--   • Offene Korrekturwünsche zur Gutschrift gelten als erledigt.
--   • class-y-Rechnung: weniger aktive Personen werden nicht gutgeschrieben (20261207210000).

create or replace function cancel_billing_document(target_document_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_storno_id uuid;
  v_storno_number text;
begin
  select * into v_doc from billing_documents where id = target_document_id for update;
  if not found or not billing_can_issue(v_doc.company_id, v_doc.studio_id) then
    raise exception 'not_authorized';
  end if;
  if v_doc.kind <> 'credit_note'
     or v_doc.status not in ('open', 'approved', 'auto_approved', 'correction_requested') then
    raise exception 'document_not_cancellable';
  end if;
  if v_reason = '' then
    raise exception 'reason_required';
  end if;
  if length(v_reason) > 500 then
    raise exception 'reason_too_long';
  end if;

  update billing_documents set status = 'cancelled' where id = v_doc.id;

  insert into billing_documents (
    company_id, studio_id, trainer_id, month, kind, purpose, number, status, cancels_id,
    net, vat_rate, vat, gross, snapshot, created_by
  ) values (
    v_doc.company_id, v_doc.studio_id, v_doc.trainer_id, v_doc.month, 'cancellation', v_doc.purpose, null,
    'issued', v_doc.id, -v_doc.net, v_doc.vat_rate, -v_doc.vat, -v_doc.gross,
    v_doc.snapshot || jsonb_build_object(
      'issuer', billing_issuer_snapshot(v_doc.company_id),
      'cancels', jsonb_build_object(
        'number', v_doc.number, 'issue_date', v_doc.issue_date, 'paid', v_doc.paid_at is not null),
      'standalone', true,
      'cancel_reason', v_reason,
      'correction_request', null
    ),
    auth.uid()
  ) returning id, number into v_storno_id, v_storno_number;

  update billing_comments
  set resolved_at = now(), resolved_by = auth.uid()
  where document_id = v_doc.id and resolved_at is null;

  perform audit_write(
    v_doc.company_id, 'billing', 'cancel_document',
    audit_billing_doc_label(v_doc.kind, v_doc.number, v_doc.version) || ' von '
      || audit_person_label(v_doc.trainer_id) || ' storniert ('
      || case when v_doc.paid_at is not null then 'bezahlt, wird verrechnet' else 'nicht bezahlt' end
      || '): ' || v_reason,
    v_doc.id
  );

  return jsonb_build_object(
    'cancellation_id', v_storno_id,
    'cancellation_number', v_storno_number,
    'paid', v_doc.paid_at is not null);
end;
$$;

revoke all on function cancel_billing_document(uuid, text) from public, anon;
grant execute on function cancel_billing_document(uuid, text) to authenticated;

notify pgrst, 'reload schema';
