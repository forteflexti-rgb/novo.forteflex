create or replace function public.require_portal_password()
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.role()='authenticated' then
   if exists(select from public.profiles where id=auth.uid() and is_master)
   and not exists(select from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=auth.uid())
   then raise sqlstate 'PT401' using message='Sessão encerrada. Entre novamente.'; end if;
   if not (current_setting('request.path',true)='/profiles' and current_setting('request.method',true)='GET')
   and exists(select from public.profiles where id=auth.uid() and password_required_at is not null)
   then raise sqlstate 'PT403' using message='Troque a senha para acessar o portal'; end if;
 end if;
end $$;
