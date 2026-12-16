create function public.register_initial_shifts(machine text, first_day date, shifts jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare part jsonb; begins time; ends time; pause integer; duration integer; occupied int[]:='{}'; mins int[]; seq integer:=0;
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and is_active and role='admin') then raise exception 'Acesso restrito' using errcode='42501'; end if;
 perform 1 from public.resources where id=machine and active for update;
 if not found or first_day is null or not isfinite(first_day) or first_day < date '2000-01-01' then raise exception 'Confira a máquina e a data de início.'; end if;
 if exists(select 1 from public.operator_shift_schedules where resource_id=machine) then raise exception 'Máquina com turnos cadastrados. Preserve o histórico.'; end if;
 if shifts is null or jsonb_typeof(shifts)<>'array' or jsonb_array_length(shifts) not between 1 and 8 then raise exception 'Informe de um a oito turnos.'; end if;
 for part in select value from jsonb_array_elements(shifts) loop
   if coalesce(part->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(part->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(part->>'pause','') !~ '^[0-9]{1,4}$' then raise exception 'Horário ou intervalo inválido.'; end if;
   begins:=(part->>'start')::time; ends:=(part->>'end')::time; pause:=(part->>'pause')::integer;
   duration:=(extract(epoch from (ends-begins))::integer/60+1440)%1440;
   if pause>=duration then raise exception 'O turno deve ter duração líquida positiva.'; end if;
   select array_agg((extract(epoch from begins)::integer/60+i)%1440) into mins from generate_series(0,duration-1) i;
   if occupied && mins then raise exception 'Turnos sobrepostos.'; end if;
   occupied:=occupied||mins; seq:=seq+1;
   insert into public.operator_shift_schedules(resource_id,code,start_time,end_time,break_minutes,valid_from,created_by)
   values(machine,'T'||seq,begins,ends,pause,first_day,auth.uid());
 end loop;
 return seq;
end $$;
revoke all on function public.register_initial_shifts(text,date,jsonb) from public,anon;
grant execute on function public.register_initial_shifts(text,date,jsonb) to authenticated;

create function public.search_ti_solutions(term text)
returns table(ticket_id text,protocol text,subject text,answer text,finished timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and is_active and role in ('ti','admin')) then raise exception 'Acesso restrito' using errcode='42501'; end if;
 if term is null or length(trim(term))>150 then raise exception 'Busca inválida'; end if;
 return query select s.id::text,s.ticket_number::text,s.title::text,s.solution::text,s.closed_at::timestamptz from public.service_orders s
 where s.status='closed' and nullif(trim(s.solution),'') is not null
 and strpos(lower(concat_ws(' ',s.ticket_number,s.title,s.equipment,s.solution)),lower(trim(term)))>0
 order by s.closed_at desc,s.id limit 50;
end $$;
revoke all on function public.search_ti_solutions(text) from public,anon;
grant execute on function public.search_ti_solutions(text) to authenticated;
