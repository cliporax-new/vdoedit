create extension if not exists pgcrypto;
do $$ begin create type public.app_role as enum ('admin','user'); exception when duplicate_object then null; end $$;

create table if not exists public.wallets(
 user_id uuid primary key references auth.users(id) on delete cascade,
 balance_cents int not null default 0 check(balance_cents>=0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.user_roles(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 role public.app_role not null, unique(user_id,role));
create table if not exists public.wallet_transactions(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 amount_cents int not null, kind text not null, ref text not null default '',
 created_at timestamptz not null default now());
create unique index if not exists wallet_tx_ref_uidx on public.wallet_transactions(user_id,kind,ref) where ref<>'';
create table if not exists public.wallet_payments(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 amount_cents int not null check(amount_cents>0), currency text not null default 'USD',
 provider text not null default 'oxapay', status text not null default 'pending',
 track_id text, created_at timestamptz not null default now(), paid_at timestamptz);
create table if not exists public.admin_wallet_credits(
 id uuid primary key, admin_id uuid not null, user_id uuid not null,
 amount_cents int not null, note text not null, created_at timestamptz not null default now());
create table if not exists public.telegram_jobs(
 id uuid primary key default gen_random_uuid(), chat_id bigint not null, file_id text not null,
 edits jsonb not null default '[]', replacements jsonb not null default '[]',
 state text not null default 'ready', error text not null default '',
 lease_id text, lease_until timestamptz, processor_id text, source_path text, output_path text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.telegram_updates(
 update_id bigint primary key, payload jsonb not null,
 created_at timestamptz not null default now(), handled_at timestamptz);

alter table public.wallets enable row level security;
alter table public.user_roles enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.wallet_payments enable row level security;
alter table public.admin_wallet_credits enable row level security;
alter table public.telegram_jobs enable row level security;
alter table public.telegram_updates enable row level security;
drop policy if exists own_wallet on public.wallets;
create policy own_wallet on public.wallets for select to authenticated using(user_id=auth.uid());
drop policy if exists own_role on public.user_roles;
create policy own_role on public.user_roles for select to authenticated using(user_id=auth.uid());
drop policy if exists own_tx on public.wallet_transactions;
create policy own_tx on public.wallet_transactions for select to authenticated using(user_id=auth.uid());
drop policy if exists own_pay on public.wallet_payments;
create policy own_pay on public.wallet_payments for select to authenticated using(user_id=auth.uid());
grant select on public.wallets,public.user_roles,public.wallet_transactions,public.wallet_payments to authenticated;
grant all on all tables in schema public to service_role;
grant usage on schema public to anon,authenticated,service_role;

create or replace function public.has_role(_user_id uuid,_role public.app_role) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.user_roles where user_id=_user_id and role=_role)$$;
create or replace function public.is_site_admin() returns boolean
language sql stable security definer set search_path=public as $$
 select public.has_role(auth.uid(),'admin')$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 insert into public.wallets(user_id) values(new.id) on conflict do nothing;
 insert into public.user_roles(user_id,role)
 values(new.id, case when lower(new.email) in ('admin@gmail.com','xbhishekh@gmail.com') then 'admin'::public.app_role else 'user'::public.app_role end)
 on conflict do nothing;
 return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
 for each row execute function public.handle_new_user();

create or replace function public.charge_video(_ref text) returns int
language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); bal int;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 insert into public.wallets(user_id) values(uid) on conflict do nothing;
 select balance_cents into bal from public.wallets where user_id=uid for update;
 if exists(select 1 from public.wallet_transactions where user_id=uid and kind='video' and ref=_ref) then return bal; end if;
 if bal<100 then raise exception 'INSUFFICIENT_BALANCE'; end if;
 update public.wallets set balance_cents=balance_cents-100,updated_at=now() where user_id=uid returning balance_cents into bal;
 insert into public.wallet_transactions(user_id,amount_cents,kind,ref) values(uid,-100,'video',_ref);
 return bal;
end $$;

create or replace function public.admin_add_wallet_funds(_user_id uuid,_amount_cents int,_note text,_request_id uuid) returns int
language plpgsql security definer set search_path=public as $$
declare bal int;
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 if _amount_cents=0 or abs(_amount_cents)>100000 then raise exception 'INVALID_AMOUNT'; end if;
 insert into public.wallets(user_id) values(_user_id) on conflict do nothing;
 select balance_cents into bal from public.wallets where user_id=_user_id for update;
 if exists(select 1 from public.admin_wallet_credits where id=_request_id) then return bal; end if;
 if bal+_amount_cents<0 then raise exception 'INSUFFICIENT_BALANCE'; end if;
 insert into public.admin_wallet_credits(id,admin_id,user_id,amount_cents,note) values(_request_id,auth.uid(),_user_id,_amount_cents,_note);
 update public.wallets set balance_cents=balance_cents+_amount_cents,updated_at=now() where user_id=_user_id returning balance_cents into bal;
 insert into public.wallet_transactions(user_id,amount_cents,kind,ref) values(_user_id,_amount_cents,'admin_credit',_request_id::text);
 return bal;
end $$;

create or replace function public.admin_list_users(_search text default '',_page int default 0) returns jsonb
language plpgsql security definer set search_path=public,auth as $$
declare total int; users jsonb;
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 select count(*) into total from auth.users u where coalesce(_search,'')='' or u.email ilike '%'||_search||'%';
 select coalesce(jsonb_agg(row_to_json(t)),'[]'::jsonb) into users from (
  select u.id,u.email,u.created_at,u.last_sign_in_at,coalesce(w.balance_cents,0) as balance_cents
  from auth.users u left join public.wallets w on w.user_id=u.id
  where coalesce(_search,'')='' or u.email ilike '%'||_search||'%'
  order by u.created_at desc limit 25 offset greatest(_page,0)*25) t;
 return jsonb_build_object('users',users,'total',total);
end $$;

create or replace function public.admin_user_history(_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 select coalesce(jsonb_agg(row_to_json(t)),'[]'::jsonb) into result from (
  select tx.id,tx.amount_cents,tx.kind,tx.created_at,c.note
  from public.wallet_transactions tx
  left join public.admin_wallet_credits c on c.id::text=tx.ref
  where tx.user_id=_user_id order by tx.created_at desc limit 100) t;
 return result;
end $$;

create or replace function public.confirm_oxapay_payment(_order_id uuid,_track_id text,_amount_cents int,_currency text) returns boolean
language plpgsql security definer set search_path=public as $$
declare p public.wallet_payments%rowtype;
begin
 select * into p from public.wallet_payments where id=_order_id for update;
 if not found then return false; end if;
 if p.status='paid' then return true; end if;
 if p.track_id is distinct from _track_id or p.amount_cents<>_amount_cents or upper(p.currency)<>upper(_currency) then return false; end if;
 update public.wallet_payments set status='paid',paid_at=now() where id=_order_id;
 insert into public.wallets(user_id) values(p.user_id) on conflict do nothing;
 update public.wallets set balance_cents=balance_cents+p.amount_cents,updated_at=now() where user_id=p.user_id;
 insert into public.wallet_transactions(user_id,amount_cents,kind,ref) values(p.user_id,p.amount_cents,'topup',_order_id::text)
 on conflict do nothing;
 return true;
end $$;

create or replace function public.claim_telegram_job(_lease_id text) returns setof public.telegram_jobs
language plpgsql security definer set search_path=public as $$
begin
 return query update public.telegram_jobs set state='rendering',lease_id=_lease_id,
  lease_until=now()+interval '10 minutes',updated_at=now()
 where id=(select id from public.telegram_jobs
   where state='render_queued' or (state='rendering' and lease_until<now())
   order by created_at limit 1 for update skip locked)
 returning *;
end $$;

revoke execute on function public.confirm_oxapay_payment(uuid,text,int,text) from public,anon,authenticated;
grant execute on function public.confirm_oxapay_payment(uuid,text,int,text) to service_role;
revoke execute on function public.claim_telegram_job(text) from public,anon,authenticated;
grant execute on function public.claim_telegram_job(text) to service_role;
grant execute on function public.has_role(uuid,public.app_role),public.is_site_admin(),public.charge_video(text),
 public.admin_add_wallet_funds(uuid,int,text,uuid),public.admin_list_users(text,int),public.admin_user_history(uuid)
 to authenticated;
notify pgrst,'reload schema';
