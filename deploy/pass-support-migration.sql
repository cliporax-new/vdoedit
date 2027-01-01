-- Pass / subscription + device limit + support system (2027-01-02)
-- Plans: monthly $15/30d, 6month $49/182d, yearly $99/365d, lifetime $499/no expiry.
-- Pass = unlimited uploads on ONE device by default (admin can raise the limit).
-- Wallet top-up users keep unlimited-device login and $1/upload.
-- Safe to re-run. No secrets in this file.

create table if not exists public.user_passes(
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan_id text not null check(plan_id in ('monthly','six_month','yearly','lifetime')),
 starts_at timestamptz not null default now(),
 expires_at timestamptz,
 device_limit int not null default 1 check(device_limit>=1 and device_limit<=20),
 updated_at timestamptz not null default now());
create table if not exists public.pass_devices(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 device_id text not null,
 label text not null default '',
 created_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now(),
 unique(user_id,device_id));
create table if not exists public.support_tickets(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 category text not null default 'other' check(category in ('extra_device','pass','payment','other')),
 subject text not null,
 status text not null default 'open' check(status in ('open','answered','closed')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create table if not exists public.support_messages(
 id uuid primary key default gen_random_uuid(),
 ticket_id uuid not null references public.support_tickets(id) on delete cascade,
 sender_id uuid not null,
 is_admin boolean not null default false,
 body text not null,
 created_at timestamptz not null default now());
alter table public.wallet_payments add column if not exists kind text not null default 'topup';
alter table public.wallet_payments add column if not exists plan_id text;

alter table public.user_passes enable row level security;
alter table public.pass_devices enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
drop policy if exists own_pass on public.user_passes;
create policy own_pass on public.user_passes for select to authenticated using(user_id=auth.uid() or public.is_site_admin());
drop policy if exists own_devices on public.pass_devices;
create policy own_devices on public.pass_devices for select to authenticated using(user_id=auth.uid() or public.is_site_admin());
drop policy if exists own_tickets on public.support_tickets;
create policy own_tickets on public.support_tickets for select to authenticated using(user_id=auth.uid() or public.is_site_admin());
drop policy if exists own_messages on public.support_messages;
create policy own_messages on public.support_messages for select to authenticated using(
 public.is_site_admin() or exists(select 1 from public.support_tickets t where t.id=ticket_id and t.user_id=auth.uid()));
grant select on public.user_passes,public.pass_devices,public.support_tickets,public.support_messages to authenticated;
grant all on public.user_passes,public.pass_devices,public.support_tickets,public.support_messages to service_role;

-- Server-side plan catalogue: price/validity are decided here, never by the client.
create or replace function public.pass_plan_info(_plan text)
returns table(price_cents int, days int, rank int)
language sql immutable as $$
 select case _plan when 'monthly' then 1500 when 'six_month' then 4900
        when 'yearly' then 9900 when 'lifetime' then 49900 end,
        case _plan when 'monthly' then 30 when 'six_month' then 182
        when 'yearly' then 365 when 'lifetime' then null end,
        case _plan when 'monthly' then 1 when 'six_month' then 2
        when 'yearly' then 3 when 'lifetime' then 4 else 0 end
$$;

create or replace function public.pass_is_active(_user_id uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.user_passes
  where user_id=_user_id and (expires_at is null or expires_at>now()))$$;

-- Activate/extend a pass. Lifetime always wins; timed plans stack on remaining validity.
create or replace function public.activate_pass_internal(_user_id uuid,_plan text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare info record; cur public.user_passes%rowtype; new_exp timestamptz; new_plan text;
begin
 select * into info from public.pass_plan_info(_plan);
 if info.price_cents is null then raise exception 'INVALID_PLAN'; end if;
 select * into cur from public.user_passes where user_id=_user_id for update;
 if found and cur.plan_id='lifetime' and cur.expires_at is null then
   return jsonb_build_object('plan_id','lifetime','expires_at',null,'device_limit',cur.device_limit,'already_lifetime',true);
 end if;
 if _plan='lifetime' then new_exp:=null; new_plan:='lifetime';
 else
   new_exp:=greatest(now(),coalesce(cur.expires_at,now())) + make_interval(days=>info.days);
   if found and cur.expires_at>now()
      and (select rank from public.pass_plan_info(cur.plan_id))>info.rank
   then new_plan:=cur.plan_id; else new_plan:=_plan; end if;
 end if;
 insert into public.user_passes(user_id,plan_id,starts_at,expires_at,device_limit,updated_at)
 values(_user_id,new_plan,now(),new_exp,1,now())
 on conflict(user_id) do update set plan_id=excluded.plan_id,expires_at=excluded.expires_at,
   starts_at=case when public.user_passes.expires_at>now() or public.user_passes.expires_at is null
                  then public.user_passes.starts_at else now() end,
   updated_at=now();
 select * into cur from public.user_passes where user_id=_user_id;
 return jsonb_build_object('plan_id',cur.plan_id,'expires_at',cur.expires_at,'device_limit',cur.device_limit);
end $$;

-- Device gate for pass users. Registers the device if a slot is free.
create or replace function public.check_pass_device_internal(_user_id uuid,_device_id text,_label text)
returns boolean language plpgsql security definer set search_path=public as $$
declare lim int; cnt int;
begin
 if _device_id is null or length(trim(_device_id))<8 or length(_device_id)>200 then return false; end if;
 select device_limit into lim from public.user_passes where user_id=_user_id;
 if lim is null then return true; end if;
 if exists(select 1 from public.pass_devices where user_id=_user_id and device_id=_device_id) then
   update public.pass_devices set last_seen_at=now(),
     label=case when coalesce(_label,'')<>'' then left(_label,200) else label end
   where user_id=_user_id and device_id=_device_id;
   return true;
 end if;
 select count(*) into cnt from public.pass_devices where user_id=_user_id;
 if cnt>=lim then return false; end if;
 insert into public.pass_devices(user_id,device_id,label)
 values(_user_id,_device_id,left(coalesce(_label,''),200)) on conflict do nothing;
 return true;
end $$;

create or replace function public.get_my_pass() returns jsonb
language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); p public.user_passes%rowtype; devs jsonb;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 select * into p from public.user_passes where user_id=uid;
 if not found then return jsonb_build_object('active',false,'plan_id',null,'expires_at',null,'device_limit',1,'devices','[]'::jsonb); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'created_at',created_at,'last_seen_at',last_seen_at) order by created_at),'[]'::jsonb)
   into devs from public.pass_devices where user_id=uid;
 return jsonb_build_object('active',(p.expires_at is null or p.expires_at>now()),
   'plan_id',p.plan_id,'starts_at',p.starts_at,'expires_at',p.expires_at,
   'device_limit',p.device_limit,'devices',devs);
end $$;

create or replace function public.register_pass_device(_device_id text,_label text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); allowed boolean;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 if not public.pass_is_active(uid) then
   return jsonb_build_object('active',false,'allowed',true) || public.get_my_pass();
 end if;
 allowed:=public.check_pass_device_internal(uid,_device_id,_label);
 return jsonb_build_object('active',true,'allowed',allowed) || public.get_my_pass();
end $$;

-- Buy a pass from wallet balance (atomic deduct + activate).
create or replace function public.buy_pass_wallet(_plan text,_device_id text default '',_label text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); info record; bal int; result jsonb;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 select * into info from public.pass_plan_info(_plan);
 if info.price_cents is null then raise exception 'INVALID_PLAN'; end if;
 if exists(select 1 from public.user_passes where user_id=uid and plan_id='lifetime' and expires_at is null)
   then raise exception 'ALREADY_LIFETIME'; end if;
 insert into public.wallets(user_id) values(uid) on conflict do nothing;
 select balance_cents into bal from public.wallets where user_id=uid for update;
 if bal<info.price_cents then raise exception 'INSUFFICIENT_BALANCE'; end if;
 update public.wallets set balance_cents=balance_cents-info.price_cents,updated_at=now()
  where user_id=uid returning balance_cents into bal;
 insert into public.wallet_transactions(user_id,amount_cents,kind,ref)
  values(uid,-info.price_cents,'pass_purchase',_plan||':'||gen_random_uuid()::text);
 result:=public.activate_pass_internal(uid,_plan);
 perform public.check_pass_device_internal(uid,_device_id,_label);
 return result || jsonb_build_object('balance_cents',bal);
end $$;

-- Upload charge: active pass + allowed device = $0 unlimited.
-- Pass on a blocked device raises DEVICE_BLOCKED unless the user explicitly
-- chooses the wallet path (_use_wallet), which charges the normal $1.
drop function if exists public.charge_video(text);
create or replace function public.charge_video(_ref text,_device_id text default '',_use_wallet boolean default false)
returns int language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); bal int;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 insert into public.wallets(user_id) values(uid) on conflict do nothing;
 select balance_cents into bal from public.wallets where user_id=uid for update;
 if exists(select 1 from public.wallet_transactions where user_id=uid and kind in ('video','pass_video') and ref=_ref)
   then return bal; end if;
 if public.pass_is_active(uid) and not coalesce(_use_wallet,false) then
   if not public.check_pass_device_internal(uid,_device_id,'') then
     raise exception 'DEVICE_BLOCKED';
   end if;
   insert into public.wallet_transactions(user_id,amount_cents,kind,ref) values(uid,0,'pass_video',_ref);
   return bal;
 end if;
 if bal<100 then raise exception 'INSUFFICIENT_BALANCE'; end if;
 update public.wallets set balance_cents=balance_cents-100,updated_at=now() where user_id=uid returning balance_cents into bal;
 insert into public.wallet_transactions(user_id,amount_cents,kind,ref) values(uid,-100,'video',_ref);
 return bal;
end $$;

-- OxaPay confirmation: top-up credits wallet, pass order activates the pass. Idempotent.
create or replace function public.confirm_oxapay_payment(_order_id uuid,_track_id text,_amount_cents int,_currency text)
returns boolean language plpgsql security definer set search_path=public as $$
declare p public.wallet_payments%rowtype;
begin
 select * into p from public.wallet_payments where id=_order_id for update;
 if not found then return false; end if;
 if p.status='paid' then return true; end if;
 if p.track_id is distinct from _track_id or p.amount_cents<>_amount_cents or upper(p.currency)<>upper(_currency) then return false; end if;
 update public.wallet_payments set status='paid',paid_at=now() where id=_order_id;
 if p.kind='pass' and p.plan_id is not null then
   perform public.activate_pass_internal(p.user_id,p.plan_id);
   insert into public.wallet_transactions(user_id,amount_cents,kind,ref)
    values(p.user_id,0,'pass_purchase',_order_id::text) on conflict do nothing;
 else
   insert into public.wallets(user_id) values(p.user_id) on conflict do nothing;
   update public.wallets set balance_cents=balance_cents+p.amount_cents,updated_at=now() where user_id=p.user_id;
   insert into public.wallet_transactions(user_id,amount_cents,kind,ref)
    values(p.user_id,p.amount_cents,'topup',_order_id::text) on conflict do nothing;
 end if;
 return true;
end $$;

-- Admin pass management
create or replace function public.admin_grant_pass(_user_id uuid,_plan text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 result:=public.activate_pass_internal(_user_id,_plan);
 insert into public.wallet_transactions(user_id,amount_cents,kind,ref)
  values(_user_id,0,'pass_grant',_plan||':'||gen_random_uuid()::text);
 return result;
end $$;
create or replace function public.admin_revoke_pass(_user_id uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 update public.user_passes set expires_at=now(),updated_at=now() where user_id=_user_id;
 return true;
end $$;
create or replace function public.admin_set_device_limit(_user_id uuid,_limit int) returns int
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 if _limit<1 or _limit>20 then raise exception 'INVALID_LIMIT'; end if;
 insert into public.user_passes(user_id,plan_id,expires_at,device_limit)
  values(_user_id,'monthly',now(),_limit)
  on conflict(user_id) do update set device_limit=_limit,updated_at=now();
 return _limit;
end $$;
create or replace function public.admin_remove_device(_user_id uuid,_device_row_id uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 delete from public.pass_devices where user_id=_user_id and id=_device_row_id;
 return true;
end $$;
create or replace function public.admin_user_pass(_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare p public.user_passes%rowtype; devs jsonb;
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 select * into p from public.user_passes where user_id=_user_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'created_at',created_at,'last_seen_at',last_seen_at) order by created_at),'[]'::jsonb)
   into devs from public.pass_devices where user_id=_user_id;
 if not found then return jsonb_build_object('active',false,'plan_id',null,'expires_at',null,'device_limit',1,'devices',devs); end if;
 return jsonb_build_object('active',(p.expires_at is null or p.expires_at>now()),
  'plan_id',p.plan_id,'starts_at',p.starts_at,'expires_at',p.expires_at,'device_limit',p.device_limit,'devices',devs);
end $$;

-- Admin user list now carries pass status too.
create or replace function public.admin_list_users(_search text default '',_page int default 0) returns jsonb
language plpgsql security definer set search_path=public,auth as $$
declare total int; users jsonb;
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 select count(*) into total from auth.users u where coalesce(_search,'')='' or u.email ilike '%'||_search||'%';
 select coalesce(jsonb_agg(row_to_json(t)),'[]'::jsonb) into users from (
  select u.id,u.email,u.created_at,u.last_sign_in_at,coalesce(w.balance_cents,0) as balance_cents,
   p.plan_id as pass_plan,p.expires_at as pass_expires_at,
   (p.user_id is not null and (p.expires_at is null or p.expires_at>now())) as pass_active,
   coalesce(p.device_limit,1) as device_limit,
   (select count(*)::int from public.pass_devices d where d.user_id=u.id) as device_count
  from auth.users u left join public.wallets w on w.user_id=u.id
  left join public.user_passes p on p.user_id=u.id
  where coalesce(_search,'')='' or u.email ilike '%'||_search||'%'
  order by u.created_at desc limit 25 offset greatest(_page,0)*25) t;
 return jsonb_build_object('users',users,'total',total);
end $$;

-- Support system
create or replace function public.create_support_ticket(_category text,_subject text,_body text)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); tid uuid;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 if _category not in ('extra_device','pass','payment','other') then raise exception 'INVALID_CATEGORY'; end if;
 if length(trim(coalesce(_subject,'')))<3 or length(_subject)>200 then raise exception 'INVALID_SUBJECT'; end if;
 if length(trim(coalesce(_body,'')))<3 or length(_body)>5000 then raise exception 'INVALID_BODY'; end if;
 insert into public.support_tickets(user_id,category,subject) values(uid,_category,trim(_subject)) returning id into tid;
 insert into public.support_messages(ticket_id,sender_id,is_admin,body) values(tid,uid,false,trim(_body));
 return tid;
end $$;
create or replace function public.reply_support_ticket(_ticket_id uuid,_body text) returns boolean
language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); t public.support_tickets%rowtype; admin boolean;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 if length(trim(coalesce(_body,'')))<1 or length(_body)>5000 then raise exception 'INVALID_BODY'; end if;
 select * into t from public.support_tickets where id=_ticket_id for update;
 if not found then raise exception 'TICKET_NOT_FOUND'; end if;
 admin:=public.is_site_admin();
 if not admin and t.user_id<>uid then raise exception 'TICKET_NOT_FOUND'; end if;
 insert into public.support_messages(ticket_id,sender_id,is_admin,body) values(_ticket_id,uid,admin,trim(_body));
 update public.support_tickets set status=case when admin then 'answered' else 'open' end,updated_at=now() where id=_ticket_id;
 return true;
end $$;
create or replace function public.my_support_tickets() returns jsonb
language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); result jsonb;
begin
 if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
 select coalesce(jsonb_agg(row_to_json(t) order by t.updated_at desc),'[]'::jsonb) into result from (
  select tk.id,tk.category,tk.subject,tk.status,tk.created_at,tk.updated_at,
   (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'is_admin',m.is_admin,'body',m.body,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
    from public.support_messages m where m.ticket_id=tk.id) as messages
  from public.support_tickets tk where tk.user_id=uid order by tk.updated_at desc limit 100) t;
 return result;
end $$;
create or replace function public.admin_support_tickets(_status text default '') returns jsonb
language plpgsql security definer set search_path=public,auth as $$
declare result jsonb;
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 select coalesce(jsonb_agg(row_to_json(t) order by t.updated_at desc),'[]'::jsonb) into result from (
  select tk.id,tk.user_id,u.email,tk.category,tk.subject,tk.status,tk.created_at,tk.updated_at,
   p.plan_id as pass_plan,p.expires_at as pass_expires_at,coalesce(p.device_limit,1) as device_limit,
   (select count(*)::int from public.pass_devices d where d.user_id=tk.user_id) as device_count,
   (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'is_admin',m.is_admin,'body',m.body,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
    from public.support_messages m where m.ticket_id=tk.id) as messages
  from public.support_tickets tk join auth.users u on u.id=tk.user_id
  left join public.user_passes p on p.user_id=tk.user_id
  where coalesce(_status,'')='' or tk.status=_status
  order by tk.updated_at desc limit 200) t;
 return result;
end $$;
create or replace function public.admin_set_ticket_status(_ticket_id uuid,_status text) returns boolean
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_site_admin() then raise exception 'ADMIN_REQUIRED'; end if;
 if _status not in ('open','answered','closed') then raise exception 'INVALID_STATUS'; end if;
 update public.support_tickets set status=_status,updated_at=now() where id=_ticket_id;
 return true;
end $$;

revoke execute on function public.activate_pass_internal(uuid,text),
 public.check_pass_device_internal(uuid,text,text),public.pass_is_active(uuid)
 from public,anon,authenticated;
revoke execute on function public.confirm_oxapay_payment(uuid,text,int,text) from public,anon,authenticated;
grant execute on function public.confirm_oxapay_payment(uuid,text,int,text) to service_role;
grant execute on function public.get_my_pass(),public.register_pass_device(text,text),
 public.buy_pass_wallet(text,text,text),public.charge_video(text,text,boolean),
 public.admin_grant_pass(uuid,text),public.admin_revoke_pass(uuid),
 public.admin_set_device_limit(uuid,int),public.admin_remove_device(uuid,uuid),
 public.admin_user_pass(uuid),public.create_support_ticket(text,text,text),
 public.reply_support_ticket(uuid,text),public.my_support_tickets(),
 public.admin_support_tickets(text),public.admin_set_ticket_status(uuid,text)
 to authenticated;
notify pgrst,'reload schema';
