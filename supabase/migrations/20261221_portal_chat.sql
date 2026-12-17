create index if not exists portal_direct_sender on public.portal_messages(sender,sent desc) where kind='direct';
create or replace function public.portal_chat(peer uuid default null, expanded boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if not exists(select from public.profiles where id=actor and is_active and coalesce(permissions->>'communication','true')='true')
 then raise exception 'Comunicação indisponível'; end if;
 select jsonb_build_object('alerts',coalesce(jsonb_agg(a order by a.sent desc),'[]')) into result from (
 select distinct on (m.sender) m.sender,m.id,m.sent,p.full_name as name,count(*) over(partition by m.sender) as total
 from public.portal_delivery d join public.portal_messages m on m.id=d.message join public.profiles p on p.id=m.sender
 where d.recipient=actor and d.seen is null and m.kind='direct'
 order by m.sender,m.sent desc,m.id desc) a;
 if expanded then
 result:=result||jsonb_build_object('contacts',(select coalesce(jsonb_agg(c order by c.name),'[]') from (
 select id,full_name as name,username from public.profiles where is_active and id<>actor and coalesce(permissions->>'communication','true')='true') c));
 if peer is not null then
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
