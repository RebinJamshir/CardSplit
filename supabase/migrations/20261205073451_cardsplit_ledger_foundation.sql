create table public.cardsplit_accounts (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id),
 name text not null check (char_length(btrim(name)) between 1 and 60),
 kind text not null check (kind in ('bank','cash','card_liability','receivable','expense','income','equity')),
 created_at timestamptz not null default now(),
 unique (owner_id, id)
);

create unique index cardsplit_account_name on public.cardsplit_accounts(owner_id, lower(btrim(name)));

create table public.cardsplit_journals (
 id uuid primary key,
 owner_id uuid not null default auth.uid() references auth.users(id),
 debit_id uuid not null,
 credit_id uuid not null,
 amount bigint not null check (amount between 1 and 1000000000000),
 memo text not null default '' check (char_length(memo) <= 120),
 created_at timestamptz not null default now(),
 check (debit_id <> credit_id),
 foreign key (owner_id,debit_id) references public.cardsplit_accounts(owner_id,id),
 foreign key (owner_id,credit_id) references public.cardsplit_accounts(owner_id,id)
);

create index cardsplit_debit_by_owner on public.cardsplit_journals(owner_id,debit_id);

create index cardsplit_credit_by_owner on public.cardsplit_journals(owner_id,credit_id);

create index cardsplit_recent_by_owner on public.cardsplit_journals(owner_id,created_at desc,id desc);

alter table public.cardsplit_accounts enable row level security;

alter table public.cardsplit_journals enable row level security;

create policy cardsplit_read_accounts on public.cardsplit_accounts for select to authenticated using (owner_id = (select auth.uid()));

create policy cardsplit_add_accounts on public.cardsplit_accounts for insert to authenticated with check (owner_id = (select auth.uid()));

create policy cardsplit_read_journals on public.cardsplit_journals for select to authenticated using (owner_id = (select auth.uid()));

create policy cardsplit_add_journals on public.cardsplit_journals for insert to authenticated with check (owner_id = (select auth.uid()));

create view public.cardsplit_balances with (security_invoker=true) as
 select a.id,a.owner_id,a.name,a.kind,a.created_at,
  (coalesce(d.amount, 0)-coalesce(c.amount, 0))::text as balance
 from public.cardsplit_accounts a
 left join lateral (
   select sum(j.amount) as amount from public.cardsplit_journals j
   where j.owner_id=a.owner_id and j.debit_id=a.id
 ) d on true
 left join lateral (
   select sum(j.amount) as amount from public.cardsplit_journals j
   where j.owner_id=a.owner_id and j.credit_id=a.id
 ) c on true;

revoke all on public.cardsplit_accounts, public.cardsplit_journals, public.cardsplit_balances from public, anon, authenticated;

grant select on public.cardsplit_accounts, public.cardsplit_journals, public.cardsplit_balances to authenticated;

grant insert (name,kind) on public.cardsplit_accounts to authenticated;

grant insert (id,debit_id,credit_id,amount,memo) on public.cardsplit_journals to authenticated;
