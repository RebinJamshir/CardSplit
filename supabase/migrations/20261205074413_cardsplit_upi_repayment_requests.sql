
create schema if not exists cardsplit_private;
revoke all on schema cardsplit_private from public;
grant usage on schema cardsplit_private to anon, authenticated;

create table public.cardsplit_requests (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 share_token uuid not null unique default gen_random_uuid(),
 receivable_id uuid not null,
 friend text not null check (char_length(btrim(friend)) between 1 and 60),
 recipient text not null check (char_length(btrim(recipient)) between 1 and 60),
 upi_id text not null check (char_length(upi_id) <= 100 and upi_id ~ '^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$'),
 description text not null default '' check (char_length(description) <= 120),
 requested bigint not null check (requested between 1 and 1000000000000),
 received bigint not null default 0 check (received between 0 and requested),
 revoked_at timestamptz,
 created_at timestamptz not null default now(),
 unique(owner_id,id),
 foreign key(owner_id,receivable_id) references public.cardsplit_accounts(owner_id,id)
);
create unique index cardsplit_one_open_request on public.cardsplit_requests(owner_id,receivable_id)
 where revoked_at is null and received < requested;
create index cardsplit_requests_owner on public.cardsplit_requests(owner_id,created_at desc);

create table public.cardsplit_receipts (
 id uuid primary key references public.cardsplit_journals(id),
 owner_id uuid not null,
 request_id uuid not null,
 bank_id uuid not null,
 reference text not null check (reference ~ '^[A-Z0-9-]{6,40}$'),
 amount bigint not null check (amount between 1 and 1000000000000),
 created_at timestamptz not null default now(),
 unique(owner_id,reference),
 foreign key(owner_id,request_id) references public.cardsplit_requests(owner_id,id),
 foreign key(owner_id,bank_id) references public.cardsplit_accounts(owner_id,id)
);
create index cardsplit_receipts_request on public.cardsplit_receipts(owner_id,request_id,created_at desc);
alter table public.cardsplit_requests enable row level security;
alter table public.cardsplit_receipts enable row level security;
revoke all on public.cardsplit_requests,public.cardsplit_receipts from public,anon,authenticated;
grant select on public.cardsplit_requests,public.cardsplit_receipts to authenticated;
create policy cardsplit_request_owner on public.cardsplit_requests for select to authenticated using (owner_id=(select auth.uid()));
create policy cardsplit_receipt_owner on public.cardsplit_receipts for select to authenticated using (owner_id=(select auth.uid()));

create function cardsplit_private.create_request(account uuid, person text, payee text, vpa text, note text, paise bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner uuid := auth.uid(); available numeric; new_id uuid;
begin
 if owner is null then raise exception 'Sign in required' using errcode='42501'; end if;
 perform 1 from public.cardsplit_accounts where owner_id=owner and id=account and kind='receivable' for update;
 if not found then raise exception 'Select a receivable account'; end if;
 select coalesce(sum(case when debit_id=account then amount else -amount end),0) into available
 from public.cardsplit_journals where owner_id=owner and (debit_id=account or credit_id=account);
 if paise is null or paise < 1 or paise > least(available,1000000000000) then raise exception 'Amount exceeds the receivable'; end if;
 insert into public.cardsplit_requests(owner_id,receivable_id,friend,recipient,upi_id,description,requested)
 values(owner,account,btrim(person),btrim(payee),lower(btrim(vpa)),btrim(note),paise)
 returning id into new_id;
 return new_id;
end $$;

create function cardsplit_private.confirm_receipt(request_id uuid, operation_id uuid, bank_account uuid, bank_reference text, paise bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner uuid := auth.uid(); request public.cardsplit_requests%rowtype; prior public.cardsplit_receipts%rowtype;
 clean_ref text := upper(btrim(bank_reference)); available numeric;
begin
 if owner is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select * into request from public.cardsplit_requests where owner_id=owner and id=request_id for update;
 if not found then raise exception 'Payment request not found' using errcode='42501'; end if;
 select * into prior from public.cardsplit_receipts where id=operation_id and owner_id=owner;
 if found then
  if prior.request_id is distinct from request_id or prior.bank_id is distinct from bank_account
    or prior.reference is distinct from clean_ref or prior.amount is distinct from paise then
   raise exception 'Receipt retry does not match the original' using errcode='23505';
  end if;
  return prior.id;
 end if;
 if request.revoked_at is not null then raise exception 'Payment request was revoked'; end if;
 perform 1 from public.cardsplit_accounts where owner_id=owner and id=bank_account and kind='bank';
 if not found then raise exception 'Select your receiving bank account'; end if;
 perform 1 from public.cardsplit_accounts where owner_id=owner and id=request.receivable_id for update;
 select coalesce(sum(case when debit_id=request.receivable_id then amount else -amount end),0) into available
 from public.cardsplit_journals where owner_id=owner and (debit_id=request.receivable_id or credit_id=request.receivable_id);
 if paise is null or paise < 1 or paise > least(request.requested-request.received,available) then
  raise exception 'Amount exceeds the outstanding balance';
 end if;
 insert into public.cardsplit_journals(id,owner_id,debit_id,credit_id,amount,memo)
 values(operation_id,owner,bank_account,request.receivable_id,paise,'Verified UPI repayment');
 insert into public.cardsplit_receipts(id,owner_id,request_id,bank_id,reference,amount)
 values(operation_id,owner,request.id,bank_account,clean_ref,paise);
 update public.cardsplit_requests set received=received+paise where id=request.id and owner_id=owner;
 return operation_id;
end $$;

create function cardsplit_private.revoke_request(request_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.cardsplit_requests set revoked_at=clock_timestamp()
 where id=request_id and owner_id=auth.uid() and revoked_at is null and received<requested;
 if not found then raise exception 'No active payment request found'; end if;
end $$;

create function cardsplit_private.public_request(token uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('recipient',recipient,'description',description,
  'upi_id',case when revoked_at is null and received<requested then upi_id end,
  'requested',requested,'remaining',requested-received,'reference',left(share_token::text,8),
  'status',case when revoked_at is not null then 'revoked' when received=requested then 'paid' when received>0 then 'partial' else 'pending' end)
 from public.cardsplit_requests where share_token=token
$$;

create function public.cardsplit_create_request(account uuid, person text, payee text, vpa text, note text, paise bigint)
returns uuid language sql security invoker set search_path='' as $$
 select cardsplit_private.create_request(account,person,payee,vpa,note,paise)
$$;
create function public.cardsplit_confirm_receipt(request_id uuid,operation_id uuid,bank_account uuid,bank_reference text,paise bigint)
returns uuid language sql security invoker set search_path='' as $$
 select cardsplit_private.confirm_receipt(request_id,operation_id,bank_account,bank_reference,paise)
$$;
create function public.cardsplit_revoke_request(request_id uuid)
returns void language sql security invoker set search_path='' as $$ select cardsplit_private.revoke_request(request_id) $$;
create function public.cardsplit_public_request(token uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select cardsplit_private.public_request(token) $$;

revoke all on all functions in schema cardsplit_private from public,anon,authenticated;
revoke all on function public.cardsplit_create_request(uuid,text,text,text,text,bigint),public.cardsplit_confirm_receipt(uuid,uuid,uuid,text,bigint),public.cardsplit_revoke_request(uuid),public.cardsplit_public_request(uuid) from public,anon,authenticated;
grant execute on function cardsplit_private.create_request(uuid,text,text,text,text,bigint),cardsplit_private.confirm_receipt(uuid,uuid,uuid,text,bigint),cardsplit_private.revoke_request(uuid),public.cardsplit_create_request(uuid,text,text,text,text,bigint),public.cardsplit_confirm_receipt(uuid,uuid,uuid,text,bigint),public.cardsplit_revoke_request(uuid) to authenticated;
grant execute on function cardsplit_private.public_request(uuid),public.cardsplit_public_request(uuid) to anon,authenticated;
