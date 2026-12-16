-- Ocorrências internas. Nenhuma alteração em ordens, pesos ou paradas do ERP.
create table public.industrial_cases (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 author uuid not null default auth.uid() references public.profiles(id),
 resource_id text not null references public.resources(id),
 kind text not null check(kind in ('inspection','nonconformity','preventive','corrective')),
 order_number text check(length(trim(order_number)) between 1 and 80),
 lot text check(length(trim(lot)) between 1 and 100),
 detail text not null check(length(trim(detail)) between 4 and 1200),
 due date,
 check(kind in ('preventive','corrective') or order_number is not null),
 check(kind <> 'preventive' or due is not null)
);
create index industrial_cases_resource on public.industrial_cases(resource_id,created_at desc);
create index industrial_cases_author on public.industrial_cases(author);
create table public.industrial_resolutions (
 case_id uuid primary key references public.industrial_cases(id),
 author uuid not null default auth.uid() references public.profiles(id),
 created_at timestamptz not null default now(),
 detail text not null check(length(trim(detail)) between 4 and 1200)
);
create index industrial_resolution_author on public.industrial_resolutions(author);
create table public.aps_scenarios (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 author uuid not null default auth.uid() references public.profiles(id),
 title text not null check(length(trim(title)) between 1 and 80),
 horizon integer not null check(horizon in (3,7,15,30)),
 factor numeric not null check(factor in (0.5,0.75,0.9,1,1.1,1.25)),
 priority text check(length(priority) between 1 and 80),
 resource_id text references public.resources(id),
 first_day integer not null,
 last_day integer not null,
 check(first_day between 0 and last_day and last_day<horizon)
);
create index aps_scenarios_author on public.aps_scenarios(author);
create index aps_scenarios_resource on public.aps_scenarios(resource_id);
alter table public.industrial_cases enable row level security;
alter table public.industrial_resolutions enable row level security;
alter table public.aps_scenarios enable row level security;
revoke all on public.industrial_cases,public.industrial_resolutions,public.aps_scenarios from public,anon,authenticated;
grant select on public.industrial_cases,public.industrial_resolutions,public.aps_scenarios to authenticated;
grant insert(resource_id,kind,order_number,lot,detail,due) on public.industrial_cases to authenticated;
grant insert(case_id,detail) on public.industrial_resolutions to authenticated;
grant insert(title,horizon,factor,priority,resource_id,first_day,last_day) on public.aps_scenarios to authenticated;
create policy case_read on public.industrial_cases for select to authenticated using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and (p.id=author or p.role in ('ti','admin')))
);
create policy case_write on public.industrial_cases for insert to authenticated with check (
 author=auth.uid() and exists(select 1 from public.profiles p join public.resources r on r.id=resource_id
 where p.id=auth.uid() and p.is_active and r.active and p.permissions->>'can_create_records'='true'
 and (p.sector_id is null or p.sector_id=r.sector_id or p.role in ('ti','admin')))
 and (order_number is null or exists(select 1 from public.production_order_operations o
 where o.resource_id=industrial_cases.resource_id and o.order_number=industrial_cases.order_number and o.source='iniflex_api'))
);
create policy resolution_read on public.industrial_resolutions for select to authenticated using (
 exists(select 1 from public.industrial_cases c join public.profiles p on p.id=auth.uid()
 where c.id=industrial_resolutions.case_id and p.is_active and (c.author=auth.uid() or p.role in ('ti','admin')))
);
create policy resolution_write on public.industrial_resolutions for insert to authenticated with check (
 author=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('ti','admin'))
);
create policy scenario_read on public.aps_scenarios for select to authenticated using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('ti','admin','industrial_manager','director'))
);
create policy scenario_write on public.aps_scenarios for insert to authenticated with check (
 author=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('ti','admin','industrial_manager'))
);
