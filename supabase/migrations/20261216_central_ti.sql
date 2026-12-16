-- Acesso exclusivamente por funções que conferem o perfil ativo e a propriedade do chamado.
alter table public.service_orders enable row level security;
drop policy if exists so_select on public.service_orders;
drop policy if exists so_insert on public.service_orders;
drop policy if exists so_update on public.service_orders;
drop policy if exists so_delete on public.service_orders;
revoke all on public.service_orders from public,anon,authenticated;
alter table public.service_orders
 add column revision integer not null default 1,
 add column first_response_at timestamptz,
 add column resolved_at timestamptz,
 add column response_due timestamptz,
 add column resolve_due timestamptz,
 add column rating smallint check(rating between 1 and 5),
 add column contact text,
 add column equipment text;
create sequence public.ti_protocol;
revoke all on sequence public.ti_protocol from public,anon,authenticated;
create index ti_requester on public.service_orders(requester_id,created_at desc);
create index ti_agent on public.service_orders(assigned_to_id,status);
create table public.ti_events(
 id bigint generated always as identity primary key,
 ticket text not null references public.service_orders(id),
 author uuid not null references public.profiles(id),
 author_name text not null,
 staff boolean not null,
 internal boolean not null default false,
 action text not null,
 message text not null,
 changes jsonb not null default '{}',
 at_time timestamptz not null default clock_timestamp(),
 nonce uuid not null,
 file_name text,
 file_type text,
 unique(author,nonce)
);
create index ti_history on public.ti_events(ticket,id desc);
create table public.ti_files(event_id bigint primary key references public.ti_events(id), bytes bytea not null check(octet_length(bytes) between 1 and 2097152));
create table public.ti_seen(
 reader uuid not null references public.profiles(id),
 ticket text not null references public.service_orders(id),
 last_event bigint not null, primary key(reader,ticket)
);
create index ti_seen_ticket on public.ti_seen(ticket);
create table public.ti_targets(
 priority text primary key check(priority in ('critical','high','medium','low')),
 response_h integer not null check(response_h between 1 and 8760),
 resolve_h integer not null check(resolve_h between response_h and 8760),
 configured_by uuid not null references public.profiles(id),
 configured_at timestamptz not null default now()
);
alter table public.ti_events enable row level security;
alter table public.ti_files enable row level security;
alter table public.ti_seen enable row level security;
alter table public.ti_targets enable row level security;
revoke all on public.ti_events,public.ti_files,public.ti_seen,public.ti_targets from public,anon,authenticated;

create function public.ti_portal(p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();
 me public.profiles%rowtype;
 tech boolean;
 t public.service_orders%rowtype;
 prev public.service_orders%rowtype;
 target public.ti_targets%rowtype;
 tid text:=p_data->>'id';
 msg text:=btrim(coalesce(p_data->>'message',''));
 pr text:=p_data->>'priority';
 cat text:=p_data->>'category';
 st text:=p_data->>'status';
 agent uuid;
 agent_name text;
 token uuid;
 out_id bigint;
 last_id bigint;
 body bytea;
 mime text:=p_data->>'mime';
 fname text;
 diff jsonb:='{}';
 data jsonb;
 ts timestamptz:=clock_timestamp();
begin
 select * into me from public.profiles where id=u and is_active;
 if not found then raise exception 'Perfil ativo necessário.'; end if;
 tech:=coalesce(me.role in ('admin','ti'),false);
 if p_action='settings' then
  return jsonb_build_object('staff',tech,
   'sectors',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from public.sectors where active),'[]'),
   'agents',case when tech then coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',full_name) order by full_name) from public.profiles where is_active and role in ('admin','ti')),'[]') else '[]'::jsonb end,
   'targets',coalesce((select jsonb_agg(jsonb_build_object('priority',priority,'response',response_h,'resolve',resolve_h)) from public.ti_targets),'[]'));
 elsif p_action='targets' and me.role='admin' then
  insert into public.ti_targets(priority,response_h,resolve_h,configured_by) values(pr,(p_data->>'response')::integer,(p_data->>'resolve')::integer,u)
  on conflict(priority) do update set response_h=excluded.response_h,resolve_h=excluded.resolve_h,configured_by=u,configured_at=ts;
  return '{"saved":true}';
 elsif p_action='badge' then
  return jsonb_build_object('count',(select count(*) from public.service_orders s
   where (tech or s.requester_id=u) and exists(select 1 from public.ti_events e
    where e.ticket=s.id and e.author<>u and (tech or not e.internal)
    and e.id>coalesce((select r.last_event from public.ti_seen r where r.reader=u and r.ticket=s.id),0))));
 elsif p_action='list' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]') into data from (
   select s.id,s.ticket_number,s.title,s.priority,s.status,s.category,s.created_at,s.updated_at,s.resolve_due,s.response_due,s.resolved_at,s.first_response_at,s.closed_at,s.rating,
    s.requester_id,s.assigned_to_id,s.line_or_location,s.equipment,p.full_name requester,a.full_name agent_name,sec.name sector,
    exists(select 1 from public.ti_events e where e.ticket=s.id and e.author<>u and (tech or not e.internal)
     and e.id>coalesce((select r.last_event from public.ti_seen r where r.reader=u and r.ticket=s.id),0)) unread
   from public.service_orders s join public.profiles p on p.id=s.requester_id left join public.profiles a on a.id=s.assigned_to_id
   join public.sectors sec on sec.id=s.sector_id where tech or s.requester_id=u
   order by s.created_at desc,s.id limit 200 offset greatest(0,coalesce((p_data->>'offset')::int,0))
  ) x;
  return data;
 end if;
 if p_action not in ('detail','file','open','reply','note','manage','cancel','reopen','close') or p_action is null then
  raise exception 'Ação não permitida.';
 end if;
 if p_action not in ('detail','file') then
  token:=(p_data->>'nonce')::uuid;
  if token is null then raise exception 'Identificador obrigatório.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text||token::text,0));
  select ticket into tid from public.ti_events where author=u and nonce=token;
  if found then return jsonb_build_object('id',tid); end if;
  tid:=p_data->>'id';
  if length(msg)>5000 then raise exception 'Mensagem acima de 5.000 caracteres.'; end if;
 end if;
 if p_action in ('open','manage') then
  if pr is null or pr not in ('low','medium','high','critical') or cat is null or cat not in
   ('hardware','systems_erp','network_internet','printers_labels','access_passwords','telephony','other') then
    raise exception 'Escolha categoria e prioridade válidas.';
  end if;
  select * into target from public.ti_targets where priority=pr;
 end if;
 if p_action='open' then
  if length(btrim(coalesce(p_data->>'title',''))) not between 4 and 140 or length(msg)<8 or
     length(p_data->>'contact')>120 or length(p_data->>'location')>160 or length(p_data->>'equipment')>120 then
    raise exception 'Confira assunto, descrição e contato.';
  end if;
  if not exists(select 1 from public.sectors where id=p_data->>'sector' and active) then raise exception 'Escolha um setor ativo.'; end if;
  insert into public.service_orders(ticket_number,title,description,priority,category,status,sector_id,line_or_location,requester_id,contact,equipment,response_due,resolve_due,created_at,updated_at)
  values('TI-'||to_char(ts at time zone 'America/Sao_Paulo','YYYY')||'-'||nextval('public.ti_protocol'),
   btrim(p_data->>'title'),msg,pr,cat,'open',p_data->>'sector',nullif(btrim(p_data->>'location'),''),u,
   nullif(btrim(p_data->>'contact'),''),nullif(btrim(p_data->>'equipment'),''),
   ts+make_interval(hours=>target.response_h),ts+make_interval(hours=>target.resolve_h),ts,ts) returning * into t;
  tid:=t.id;
 else
  if p_action in ('detail','file') then
    select * into t from public.service_orders where id=tid and (tech or requester_id=u);
  else
    select * into t from public.service_orders where id=tid and (tech or requester_id=u) for update;
  end if;
  if t.id is null then raise exception 'Chamado indisponível.'; end if;
  if p_action='file' then
   select jsonb_build_object('name',e.file_name,'mime',e.file_type,'bytes',encode(f.bytes,'base64')) into data
   from public.ti_events e join public.ti_files f on f.event_id=e.id
   where e.id=(p_data->>'event')::bigint and e.ticket=tid and (tech or not e.internal);
   if data is null then raise exception 'Arquivo indisponível.'; end if;
   return data;
  elsif p_action='detail' then
   select coalesce(jsonb_agg(to_jsonb(e)-'nonce' order by e.id),'[]'),max(e.id) into data,last_id
    from public.ti_events e where e.ticket=tid and (tech or not e.internal);
   if last_id is not null then
    insert into public.ti_seen(reader,ticket,last_event) values(u,tid,last_id)
    on conflict(reader,ticket) do update set last_event=greatest(public.ti_seen.last_event,excluded.last_event);
   end if;
   return jsonb_build_object('ticket',to_jsonb(t)-'notes','events',data);
  end if;
  prev:=t;
  if p_action in ('manage','note') and not tech then raise exception 'Ação reservada à TI.'; end if;
  if p_action not in ('note','reply') and t.revision is distinct from (p_data->>'revision')::int then
   raise exception 'Chamado alterado por outra pessoa. Atualize e confira antes de continuar.';
  end if;
  if p_action not in ('manage') and length(msg)=0 then raise exception 'Informe uma mensagem.'; end if;
  if p_action='note' then
   null;
  elsif p_action='reopen' then
   if t.status not in ('completed','closed','cancelled') then raise exception 'Chamado já ativo.'; end if;
   t.status:='open';t.closed_at:=null;t.resolved_at:=null;t.solution:=null;t.rating:=null;t.first_response_at:=null;
   select * into target from public.ti_targets where priority=t.priority;
   t.response_due:=ts+make_interval(hours=>target.response_h);t.resolve_due:=ts+make_interval(hours=>target.resolve_h);
  elsif p_action='close' then
   if t.requester_id<>u or t.status<>'completed' then raise exception 'Somente o solicitante pode confirmar a solução.'; end if;
   t.status:='closed';t.closed_at:=ts;t.rating:=(p_data->>'rating')::smallint;
   if t.rating is null then raise exception 'Informe a avaliação.';end if;
   diff:=jsonb_build_object('rating',t.rating);
  elsif t.status in ('completed','closed','cancelled') then raise exception 'Reabra o chamado para continuar.';
  elsif p_action='cancel' then
   t.status:='cancelled';t.closed_at:=ts;
  elsif p_action='reply' then
   if t.status='waiting' and u=t.requester_id then t.status:='in_progress';end if;
  elsif p_action='manage' then
   if st is null or st not in ('open','in_progress','waiting','completed') then raise exception 'Situação inválida.';end if;
   agent:=nullif(p_data->>'agent','')::uuid;
   if agent is not null then
    select full_name into agent_name from public.profiles where id=agent and is_active and role in ('admin','ti');
    if not found then raise exception 'Responsável indisponível.';end if;
   end if;
   if st<>'open' and agent is null then raise exception 'Defina o responsável.';end if;
   if st in ('waiting','completed') and length(msg)<4 then raise exception 'Informe a pergunta ou solução ao solicitante.';end if;
   if st='completed' then t.resolved_at:=ts;t.solution:=msg;end if;
   if t.assigned_to_id is distinct from agent then diff:=diff||jsonb_build_object('agent',coalesce(agent_name,'Sem responsável'));end if;
   if pr<>t.priority then
     t.response_due:=t.created_at+make_interval(hours=>target.response_h);
     t.resolve_due:=t.created_at+make_interval(hours=>target.resolve_h);
     diff:=diff||jsonb_build_object('priority',pr);
   end if;
   if cat<>t.category then diff:=diff||jsonb_build_object('category',cat);end if;
   t.category:=cat;t.priority:=pr;t.status:=st;t.assigned_to_id:=agent;
  end if;
  if t.status<>prev.status then diff:=diff||jsonb_build_object('status',t.status);end if;
  if p_action='manage' and diff='{}' and length(msg)=0 then raise exception 'Nenhuma alteração informada.';end if;
  if p_action<>'note' then
   if tech and u<>t.requester_id and p_action in ('manage','reply') and length(msg)>0 then t.first_response_at:=coalesce(t.first_response_at,ts);end if;
   update public.service_orders set status=t.status,category=t.category,priority=t.priority,assigned_to_id=t.assigned_to_id,
    solution=t.solution,closed_at=t.closed_at,resolved_at=t.resolved_at,rating=t.rating,first_response_at=t.first_response_at,
    response_due=t.response_due,resolve_due=t.resolve_due,updated_at=ts,revision=revision+1 where id=tid;
  end if;
 end if;
 if p_data->>'bytes' is not null then
   if length(p_data->>'bytes')>2796204 then raise exception 'Limite de 2 MB por arquivo.';end if;
   body:=decode(p_data->>'bytes','base64');
   if not coalesce((mime='image/png' and substring(body,1,8)=decode('89504e470d0a1a0a','hex')) or
     (mime='image/jpeg' and substring(body,1,3)=decode('ffd8ff','hex')) or
     (mime='application/pdf' and substring(body,1,5)=decode('255044462d','hex')),false)
     or octet_length(body)>2097152 then raise exception 'Use PNG, JPEG ou PDF de até 2 MB.';end if;
   fname:='anexo-'||token::text||case mime when 'image/png' then '.png' when 'image/jpeg' then '.jpg' else '.pdf' end;
 end if;
 insert into public.ti_events(ticket,author,author_name,staff,internal,action,message,changes,nonce,file_name,file_type)
 values(tid,u,me.full_name,tech,p_action='note',p_action,msg,diff,token,fname,mime) returning id into out_id;
 if body is not null then insert into public.ti_files values(out_id,body);end if;
 return jsonb_build_object('id',tid,'protocol',t.ticket_number);
end $$;
revoke all on function public.ti_portal(text,jsonb) from public,anon;
grant execute on function public.ti_portal(text,jsonb) to authenticated;
