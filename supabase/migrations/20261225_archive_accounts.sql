alter table public.profiles add column deleted_at timestamptz;
alter table public.profiles add constraint archived_account_inactive
 check (deleted_at is null or (is_active is false and is_master is false));

-- Retain historical foreign keys when Auth performs a soft deletion.
create function public.archive_portal_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.profiles set is_active=false, deleted_at=new.deleted_at, password_required_at=null,
 updated_at=now() where id=new.id;
 return new;
end $$;
revoke all on function public.archive_portal_profile() from public,anon,authenticated;
create trigger archive_portal_profile after update of deleted_at on auth.users
 for each row when (old.deleted_at is null and new.deleted_at is not null)
 execute function public.archive_portal_profile();

create or replace function public.require_portal_password()
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.role()='authenticated' then
   if exists(select from public.profiles where id=auth.uid() and deleted_at is not null)
   then raise sqlstate 'PT401' using message='Conta excluída'; end if;
   if exists(select from public.profiles where id=auth.uid() and is_master)
   and not exists(select from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=auth.uid())
   then raise sqlstate 'PT401' using message='Sessão encerrada. Entre novamente.'; end if;
   if not (current_setting('request.path',true)='/profiles' and current_setting('request.method',true)='GET')
   and exists(select from public.profiles where id=auth.uid() and password_required_at is not null)
   then raise sqlstate 'PT403' using message='Troque a senha para acessar o portal'; end if;
 end if;
end $$;
notify pgrst, 'reload schema';
