-- Synthetic fixture test. Run on an isolated/staging database.
begin;

insert into auth.users(id) values ('a1000000-0000-4000-8000-000000000001'), ('a1000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
insert into public.cardsplit_accounts(name,kind) values ('UPI test bank','bank'),('UPI test receivable','receivable'),('UPI test equity','equity');
insert into public.cardsplit_journals(id,debit_id,credit_id,amount,memo)
select 'b1000000-0000-4000-8000-000000000001',d.id,c.id,60000,'Synthetic receivable'
from public.cardsplit_accounts d cross join public.cardsplit_accounts c where d.kind='receivable' and c.kind='equity';
do $$
declare req uuid; bank uuid; share uuid; op uuid := 'b1000000-0000-4000-8000-000000000002'; payload jsonb;
begin
 select id into bank from public.cardsplit_accounts where kind='bank';
 req:=public.cardsplit_create_request((select id from public.cardsplit_accounts where kind='receivable'),'Sample payer','Sample recipient','example@test','Synthetic dinner',60000);
 select share_token into share from public.cardsplit_requests where id=req;
 perform set_config('cardsplit.test_token',share::text,true);
 payload:=public.cardsplit_public_request(share);
 if payload->>'status' <> 'pending' or payload ? 'friend' or payload ? 'owner_id' or payload ? 'receivable_id' then raise exception 'Invalid public output'; end if;
 perform public.cardsplit_confirm_receipt(req,op,bank,'TEST300001',30000);
 perform public.cardsplit_confirm_receipt(req,op,bank,'TEST300001',30000);
 if (select balance from public.cardsplit_balances where id=bank) <> '30000' then raise exception 'Receipt double posted'; end if;
 if (select balance from public.cardsplit_balances where kind='receivable') <> '30000' then raise exception 'Incorrect receivable'; end if;
 payload:=public.cardsplit_public_request(share);
 if payload->>'status' <> 'partial' or payload->>'remaining' <> '30000' then raise exception 'Partial status wrong'; end if;
 begin
  perform public.cardsplit_confirm_receipt(req,'b1000000-0000-4000-8000-000000000003',bank,'TEST300002',30001);
  raise exception 'Accepted overpayment' using errcode='XX000';
 exception when raise_exception then null; end;
 begin
  perform public.cardsplit_confirm_receipt(req,'b1000000-0000-4000-8000-000000000004',bank,'TEST300001',1);
  raise exception 'Accepted duplicate bank reference' using errcode='XX000';
 exception when unique_violation then null; end;
 perform public.cardsplit_revoke_request(req);
 payload:=public.cardsplit_public_request(share);
 if payload->>'status' <> 'revoked' or payload->>'upi_id' is not null then raise exception 'Revocation did not remove payment details'; end if;
end $$;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select from public.cardsplit_requests) or exists(select from public.cardsplit_receipts) then raise exception 'Owner isolation failed'; end if;
end $$;
reset role;
set local role anon;
select public.cardsplit_public_request(current_setting('cardsplit.test_token')::uuid)->>'status' as anonymous_status;

rollback;
