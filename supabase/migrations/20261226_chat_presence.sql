create table public.chat_presence (
 session_id uuid not null, tab_id uuid not null, seen_at timestamptz not null,
 primary key(session_id,tab_id)
);
alter table public.chat_presence enable row level security;
revoke all on public.chat_presence from public,anon,authenticated;
create index chat_presence_recent on public.chat_presence(seen_at);

create function public.chat_heartbeat(tab_id uuid, connected boolean)
returns void language plpgsql security definer set search_path='' as $$
declare sid uuid:=(auth.jwt()->>'session_id')::uuid;
begin
 if not connected then
 delete from public.chat_presence h where h.session_id=sid and h.tab_id=$1;
 return;
 end if;
 if not exists(select from auth.sessions s where s.id=sid and s.user_id=auth.uid()) then
 raise exception 'Sessão encerrada'; end if;
 delete from public.chat_presence where seen_at<now()-interval '2 minutes';
 insert into public.chat_presence values(sid,$1,now())
 on conflict on constraint chat_presence_pkey do update set seen_at=excluded.seen_at;
end $$;
revoke all on function public.chat_heartbeat(uuid,boolean) from public,anon;
grant execute on function public.chat_heartbeat(uuid,boolean) to authenticated;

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
 select m.id,m.sent,m.body,m.sender=actor as mine,d.seen
 from public.portal_delivery d join public.portal_messages m on m.id=d.message
 where m.kind='direct' and ((m.sender=actor and d.recipient=peer) or (m.sender=peer and d.recipient=actor))
 order by m.sent desc,m.id desc limit 60) t));
 end if;
 end if;
 return result;
end $$;
revoke all on function public.portal_chat(uuid,boolean) from public,anon;
grant execute on function public.portal_chat(uuid,boolean) to authenticated;
