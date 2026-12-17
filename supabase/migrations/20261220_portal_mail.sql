-- Provision only via verified admin service. Never trust editable user metadata.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
declare p jsonb:=new.raw_app_meta_data->'portal';
begin
 if p->>'username' is null or new.email is distinct from (p->>'username')||'@login.invalid' then raise exception 'Cadastro exclusivo da administração'; end if;
 insert into public.profiles(id,username,email,full_name,role,sector_id,permissions,is_active)
 values(new.id,p->>'username',new.email,p->>'full_name',p->>'role',p->>'sector_id',p->'permissions',true);
 return new;
end $$;
create unique index profiles_login_ci on public.profiles(lower(username));
revoke insert,update,delete,truncate on public.profiles from authenticated,anon,public;
create table public.portal_messages(
 id uuid primary key default gen_random_uuid(), sender uuid not null references public.profiles,
 kind text not null check(kind in ('direct','sector','all')), body text not null check(length(body) between 1 and 4000),
 sent timestamptz not null default now(), nonce uuid not null, unique(sender,nonce));
create table public.portal_delivery(
 recipient uuid references public.profiles, message uuid references public.portal_messages on delete cascade,
 seen timestamptz,primary key(recipient,message));
create index on public.portal_delivery(message);
create index on public.portal_messages(sent desc);
alter table public.portal_messages enable row level security;
alter table public.portal_delivery enable row level security;
revoke all on public.portal_messages,public.portal_delivery from public,anon,authenticated;
create function public.portal_mail(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare me profiles; mid uuid; k text:=args->>'kind'; dest text:=args->>'target'; admin boolean;
begin
 select * into me from profiles where id=auth.uid() and is_active;
 if me.id is null or me.permissions->>'communication'='false' then raise exception 'Acesso indisponível'; end if;
 admin:=me.role='admin';
 if action='read' then
 update portal_delivery set seen=now() where recipient=me.id and message=(args->>'id')::uuid and seen is null;
 return '{}'::jsonb;
 elsif action='send' then
 if k is null or not coalesce(case k
 when 'direct' then coalesce(me.permissions->>'direct','true')='true'
 when 'sector' then admin or me.permissions->>'announce_sector'='true' and me.sector_id=dest
 when 'all' then admin or me.permissions->>'announce_all'='true'
 else false end,false) then raise exception 'Envio sem permissão';end if;
 insert into portal_messages(sender,kind,body,nonce) values(me.id,k,btrim(args->>'body'),(args->>'nonce')::uuid)
 on conflict(sender,nonce) do nothing returning id into mid;
 if mid is not null then
 insert into portal_delivery(recipient,message)
 select id,mid from profiles where is_active and id<>me.id and coalesce(permissions->>'communication','true')='true'
 and (k='all' or k='sector' and sector_id=dest or k='direct' and id::text=dest);
 if not found then raise exception 'Nenhum destinatário ativo disponível';end if;
 end if;
 return '{}'::jsonb;
 elsif action='count' then return (select count(*) from portal_delivery where recipient=me.id and seen is null);
 elsif action='list' then
 return jsonb_build_object(
 'people',(select jsonb_agg(jsonb_build_object('id',id,'name',full_name||' · '||username) order by full_name) from profiles where id<>me.id and is_active and coalesce(permissions->>'communication','true')='true'),
 'items',(select jsonb_agg(x) from (
 select m.id,m.body,m.sent,m.kind,m.sender,p.full_name as author,m.sender=me.id as mine,
 (d.recipient is not null and d.seen is null) as unread,
 case when m.sender=me.id then (select jsonb_agg(jsonb_build_object('name',r.full_name,'seen',v.seen)) from portal_delivery v join profiles r on r.id=v.recipient where v.message=m.id) end as receipts
 from portal_messages m join profiles p on p.id=m.sender left join portal_delivery d on d.message=m.id and d.recipient=me.id
 where (m.sender=me.id or d.recipient is not null)
 and case args->>'folder' when 'sent' then m.sender=me.id when 'unread' then d.recipient is not null and d.seen is null when 'news' then m.kind<>'direct' else d.recipient is not null end
 and position(lower(coalesce(args->>'search','')) in lower(m.body||' '||p.full_name))>0
 order by m.sent desc,m.id limit 31 offset greatest(0,(args->>'offset')::int)) x));
 end if;
 raise exception 'Operação inválida';
end $$;
revoke all on function public.portal_mail(text,jsonb) from public,anon;
grant execute on function public.portal_mail(text,jsonb) to authenticated;
