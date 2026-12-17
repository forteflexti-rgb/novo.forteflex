create or replace function public.portal_chat(peer uuid default null, expanded boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb; connected_ids uuid[]; contact_ids uuid[];
begin
 if not exists(select from public.profiles where id=actor and is_active and coalesce(permissions->>'communication','true')='true')
 then raise exception 'Comunicação indisponível'; end if;
 select array_agg(id) into contact_ids from public.profiles
 where id<>actor and is_active and coalesce(permissions->>'communication','true')='true';
 select array_agg(distinct p.id) into connected_ids
 from public.chat_presence h join auth.sessions s on s.id=h.session_id
 join public.profiles p on p.id=s.user_id
 where h.seen_at>now()-interval '90 seconds' and p.id<>actor and p.is_active
 and p.password_required_at is null and coalesce(p.permissions->>'communication','true')='true'
 and (coalesce(p.permissions->>'custom_menu','false')<>'true' or p.permissions->>'screen_communication'='true');
 select jsonb_build_object('alerts',coalesce(jsonb_agg(a order by a.sent desc),'[]')) into result from (
 select distinct on (m.sender) m.sender,m.id,m.sent,p.full_name as name,count(*) over(partition by m.sender) as total
 from public.portal_delivery d join public.portal_messages m on m.id=d.message join public.profiles p on p.id=m.sender
 where m.sender=any(contact_ids) and d.recipient=actor and d.seen is null and m.kind in ('direct','all')
 order by m.sender,m.sent desc,m.id desc) a;
 if expanded then
 result:=result||jsonb_build_object('contacts',(select coalesce(jsonb_agg(c order by c.online desc,c.name),'[]') from (
 select id,full_name as name,username,coalesce(id=any(connected_ids),false) as online from public.profiles where id=any(contact_ids)) c));
 if peer=any(contact_ids) then
 result:=result||jsonb_build_object('thread',(select coalesce(jsonb_agg(t order by t.sent,t.id),'[]') from (
 select m.id,m.kind,exists(select from public.portal_images i where i.message=m.id) as attached,m.sent,m.body,m.sender=actor as mine,d.seen
 from public.portal_delivery d join public.portal_messages m on m.id=d.message
 where (m.kind='direct' and m.sender=actor and d.recipient=peer)
 or (m.kind in ('direct','all') and m.sender=peer and d.recipient=actor)
 order by m.sent desc,m.id desc limit 60) t));
 end if;
 end if;
 return result;
end $$;
revoke all on function public.portal_chat(uuid,boolean) from public,anon;
grant execute on function public.portal_chat(uuid,boolean) to authenticated;
