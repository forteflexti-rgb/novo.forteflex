-- Journal only. Official downtime_reasons and production data are never updated.
create table public.stop_policy_log (
  revision bigint generated always as identity primary key,
  machine text not null,
  reason text not null,
  state text not null check (state in ('draft','approved','withdrawn')),
  machine_rule text not null check(machine_rule in ('reduce','exclude')),
  operator_rule text not null check(operator_rule in ('review','exclude','full','excess')),
  setup_minutes integer not null check(setup_minutes between 0 and 1440),
  department text not null,
  department_name text not null,
  note text not null check(length(btrim(note)) between 3 and 500),
  author uuid not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  check ((operator_rule='excess')=(setup_minutes>0))
);
create index stop_policy_lookup on public.stop_policy_log(machine,reason,revision desc);
alter table public.stop_policy_log enable row level security;
revoke all on public.stop_policy_log from public,anon,authenticated;

create function public.stop_policies(p_machine text, p_action text default 'list', p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor text;
  reason_id text:=p_args->>'reason';
  latest public.stop_policy_log%rowtype;
  dept text;
  start_day date;
  end_day date;
  result jsonb;
begin
  select p.full_name into actor from public.profiles p where p.id=auth.uid()
    and p.is_active and p.role='admin' and p.password_required_at is null
    and (coalesce(p.permissions->>'custom_menu','false')<>'true' or p.permissions->>'screen_admin-catalog'='true');
  if actor is null then raise exception 'Acesso restrito' using errcode='42501'; end if;
  if not exists(select from public.resources where id=p_machine and active) then raise exception 'Máquina inválida'; end if;
  if p_action='preview' then
    start_day:=(p_args->>'start')::date;
    end_day:=(p_args->>'end')::date;
    if start_day is null or end_day is null or end_day<start_day or end_day-start_day>365 then
      raise exception 'Escolha até 366 dias';
    end if;
    -- One bucket per duration and reason, so a setup allowance is applied once per occurrence.
    select coalesce(jsonb_agg(t),'[]'::jsonb) into result from (
      select d.reason_id as reason,
        case when d.status='closed' and d.duration_minutes>0 and d.ended_at>d.started_at
          and abs(extract(epoch from d.ended_at-d.started_at)/60-d.duration_minutes)<=1 then d.duration_minutes end as minutes,
        count(*) as occurrences
      from public.downtime_records d where d.resource_id=p_machine and d.source='iniflex_api'
        and d.production_date between start_day and end_day group by 1,2
    ) t;
    return result;
  elsif p_action in ('draft','approved','withdrawn') then
    if not exists(select from public.downtime_reasons r where r.id=reason_id and r.active)
      then raise exception 'Motivo inválido'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_machine,0));
    select l.* into latest from public.stop_policy_log l where l.machine=p_machine and l.reason=reason_id
      order by revision desc limit 1;
    if (p_args->>'revision')::bigint is distinct from coalesce(latest.revision,0) then
      raise exception 'Outra alteração foi salva. Recarregue o histórico.' using errcode='40001';
    end if;
    if p_action='draft' then
      select s.name into dept from public.sectors s where s.id=p_args->>'department' and s.active;
      if dept is null then raise exception 'Setor inválido'; end if;
      insert into public.stop_policy_log(machine,reason,state,machine_rule,operator_rule,setup_minutes,
        department,department_name,note,author,author_name)
      values(p_machine,reason_id,'draft',p_args->>'machine_rule',p_args->>'operator_rule',
        (p_args->>'setup_minutes')::integer,p_args->>'department',dept,btrim(p_args->>'note'),auth.uid(),actor);
    else
      if latest.revision is null or (p_action='approved' and latest.state<>'draft')
        or (p_action='withdrawn' and latest.state<>'approved') then raise exception 'Transição inválida'; end if;
      if p_action='approved' and not exists(select from public.sectors s where s.id=latest.department and s.active)
        then raise exception 'Setor inativo'; end if;
      insert into public.stop_policy_log(machine,reason,state,machine_rule,operator_rule,setup_minutes,
        department,department_name,note,author,author_name)
      values(p_machine,reason_id,p_action,latest.machine_rule,latest.operator_rule,latest.setup_minutes,
        latest.department,latest.department_name,latest.note,auth.uid(),actor);
    end if;
  elsif p_action is distinct from 'list' then raise exception 'Ação inválida'; end if;
  select coalesce(jsonb_agg(to_jsonb(l)-'author' order by revision desc),'[]'::jsonb) into result
    from public.stop_policy_log l where l.machine=p_machine;
  return result;
end $$;
revoke all on function public.stop_policies(text,text,jsonb) from public,anon;
grant execute on function public.stop_policies(text,text,jsonb) to authenticated;
