-- Manual reconciliation of recorded transaction rows. No payment capture,
-- payout, gateway status changes or fabricated receipts occur in this migration.
begin;
create table if not exists public.payment_reconciliations(
 transaction_id uuid primary key references public.transactions(id) on delete cascade,
 reviewed_by uuid references public.profiles(id) on delete set null,
 decision text not null check(decision in ('reconciled','needs_review')),
 evidence_reference text not null check(char_length(btrim(evidence_reference)) between 4 and 120),
 note text check(char_length(note)<=500),
 reviewed_at timestamptz not null default now()
);
alter table public.payment_reconciliations enable row level security;
revoke all on public.payment_reconciliations from public,anon,authenticated;
grant select on public.payment_reconciliations to authenticated;
grant select on public.payment_reconciliations to service_role;
drop policy if exists reconciliation_admin_read on public.payment_reconciliations;
create policy reconciliation_admin_read on public.payment_reconciliations for select to authenticated using(public.is_superadmin());
create or replace function public.review_payment_transaction(p_transaction_id uuid,p_decision text,p_evidence_reference text,p_note text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_superadmin() then raise exception 'Administrator required'; end if;
 if p_decision is null or p_decision not in ('reconciled','needs_review') or p_evidence_reference is null or char_length(btrim(p_evidence_reference)) not between 4 and 120 or char_length(p_note)>500
 then raise exception 'Enter a valid decision and evidence reference'; end if;
 if not exists(select 1 from public.transactions t where t.id=p_transaction_id) then raise exception 'Recorded transaction not found'; end if;
 insert into public.payment_reconciliations(transaction_id,reviewed_by,decision,evidence_reference,note,reviewed_at)
 values(p_transaction_id,auth.uid(),p_decision,btrim(p_evidence_reference),nullif(btrim(p_note),''),now())
 on conflict(transaction_id) do update set reviewed_by=excluded.reviewed_by,decision=excluded.decision,evidence_reference=excluded.evidence_reference,note=excluded.note,reviewed_at=now();
 insert into public.audit_log(actor_id,action,target_type,target_id,payload) values(auth.uid(),'payment.manual_review','transaction',p_transaction_id,jsonb_build_object('decision',p_decision,'reference',btrim(p_evidence_reference)));
end $$;
revoke all on function public.review_payment_transaction(uuid,text,text,text) from public,anon;
grant execute on function public.review_payment_transaction(uuid,text,text,text) to authenticated;
commit;
