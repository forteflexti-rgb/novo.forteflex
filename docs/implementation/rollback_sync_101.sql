-- Restaurar somente se a rotina ainda for a publicada em 15/12. Preserva dados.
CREATE OR REPLACE FUNCTION public.iniflex_refresh_records(p_agent_id text, p_secret text, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '60s'
AS $function$
declare
  v_owner uuid;
  v_res jsonb;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Período inválido para reconstruir registros (máx. 62 dias)';
  end if;
  select owner_profile_id into v_owner from integration_agents where id = p_agent_id;
  if v_owner is null then raise exception 'Agente sem perfil responsável (owner_profile_id)'; end if;

  v_res := iniflex_rebuild_records(p_from, p_to, v_owner);

  insert into sync_runs (
    source, endpoint, command, agent_id, period_start, period_end,
    status, inserted_count, removed_count, error_count, finished_at
  )
  values (
    'iniflex_api', 'integracao/iniflex/json', 'REGISTROS_DIARIOS', p_agent_id, p_from, p_to,
    'success',
    coalesce((v_res ->> 'criados')::int, 0),
    coalesce((v_res ->> 'removidos')::int, 0),
    0,
    now()
  );

  return v_res;
end $function$;
