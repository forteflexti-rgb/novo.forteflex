create table public.portal_templates(
 name text primary key check(length(btrim(name)) between 1 and 60),
 role text not null check(role in ('operator','sector_manager','industrial_manager','director','ti','admin')),
 permissions jsonb not null check(jsonb_typeof(permissions)='object'));
alter table public.portal_templates enable row level security;
revoke all on public.portal_templates from public,anon,authenticated;
grant select,insert on public.portal_templates to authenticated;
create policy templates_admin on public.portal_templates for all to authenticated
 using(exists(select 1 from public.profiles where id=auth.uid() and is_active and role='admin' and password_required_at is null));

create table public.portal_images(
 message uuid primary key references public.portal_messages on delete cascade,
 photo bytea not null check(octet_length(photo) between 4 and 786432 and substring(photo,1,3)=decode('ffd8ff','hex')));
alter table public.portal_images enable row level security;
revoke all on public.portal_images from public,anon,authenticated;

create or replace function public.portal_mail(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare me profiles; mid uuid; k text:=args->>'kind'; dest text:=args->>'target'; admin boolean;
begin
 select * into me from profiles where id=auth.uid() and is_active;
 if me.id is null or me.permissions->>'communication'='false' then raise exception 'Acesso indisponível'; end if;
 admin:=me.role='admin';
 if action='image' then
 return (select to_jsonb(encode(i.photo,'base64')) from portal_images i join portal_messages m on m.id=i.message
 where i.message=(args->>'id')::uuid and (m.sender=me.id or exists(
 select from portal_delivery d where d.message=i.message and d.recipient=me.id)));
 elsif action='read' then
 update portal_delivery set seen=now() where recipient=me.id and message=(args->>'id')::uuid and seen is null;
 return '{}'::jsonb;
 elsif action='send' then
 if k is null or not coalesce(case k
 when 'direct' then coalesce(me.permissions->>'direct','true')='true'
 when 'sector' then admin or me.permissions->>'announce_sector'='true' and me.sector_id=dest
 when 'all' then admin
 else false end,false) then raise exception 'Envio sem permissão';end if;
 insert into portal_messages(sender,kind,body,nonce) values(me.id,k,btrim(args->>'body'),(args->>'nonce')::uuid)
 on conflict(sender,nonce) do nothing returning id into mid;
 if mid is not null then
 if args->>'image' is not null then
   if k <> 'direct' or length(args->>'image') > 1048576 then raise exception 'Imagem inválida'; end if;
   insert into portal_images(message,photo) values(mid,decode(args->>'image','base64'));
 end if;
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
 select m.id,exists(select from portal_images i where i.message=m.id) as attached,m.body,m.sent,m.kind,m.sender,p.full_name as author,m.sender=me.id as mine,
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

create or replace function public.portal_chat(peer uuid default null, expanded boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb; connected_ids uuid[];
begin
 if not exists(select from public.profiles where id=actor and is_active and coalesce(permissions->>'communication','true')='true')
 then raise exception 'Comunicação indisponível'; end if;
 select array_agg(distinct p.id) into connected_ids
 from public.chat_presence h join auth.sessions s on s.id=h.session_id
 join public.profiles p on p.id=s.user_id
 where h.seen_at>now()-interval '40 seconds' and p.id<>actor and p.is_active
 and p.password_required_at is null and coalesce(p.permissions->>'communication','true')='true'
 and (coalesce(p.permissions->>'custom_menu','false')<>'true' or p.permissions->>'screen_communication'='true');
 select jsonb_build_object('alerts',coalesce(jsonb_agg(a order by a.sent desc),'[]')) into result from (
 select distinct on (m.sender) m.sender,m.id,m.sent,p.full_name as name,count(*) over(partition by m.sender) as total
 from public.portal_delivery d join public.portal_messages m on m.id=d.message join public.profiles p on p.id=m.sender
 where m.sender=any(connected_ids) and d.recipient=actor and d.seen is null and m.kind='direct'
 order by m.sender,m.sent desc,m.id desc) a;
 if expanded then
 result:=result||jsonb_build_object('contacts',(select coalesce(jsonb_agg(c order by c.name),'[]') from (
 select id,full_name as name,username from public.profiles where id=any(connected_ids)) c));
 if peer=any(connected_ids) then
 result:=result||jsonb_build_object('thread',(select coalesce(jsonb_agg(t order by t.sent,t.id),'[]') from (
 select m.id,exists(select from public.portal_images i where i.message=m.id) as attached,m.sent,m.body,m.sender=actor as mine,d.seen
 from public.portal_delivery d join public.portal_messages m on m.id=d.message
 where m.kind='direct' and ((m.sender=actor and d.recipient=peer) or (m.sender=peer and d.recipient=actor))
 order by m.sent desc,m.id desc limit 60) t));
 end if;
 end if;
 return result;
end $$;
revoke all on function public.portal_chat(uuid,boolean) from public,anon;
grant execute on function public.portal_chat(uuid,boolean) to authenticated;
