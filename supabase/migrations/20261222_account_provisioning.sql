alter table public.profiles add column password_required_at timestamptz;
create table public.portal_provisioning(
 id uuid primary key, payload jsonb not null, created_at timestamptz not null default now()
);
alter table public.portal_provisioning enable row level security;
revoke all on public.portal_provisioning from public,anon,authenticated;
grant select,insert,delete on public.portal_provisioning to service_role;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
declare p jsonb;
begin
 delete from public.portal_provisioning where id=new.id and created_at>now()-interval '5 minutes' returning payload into p;
 if p->>'username' is null or new.email is distinct from (p->>'username')||'@login.invalid' then raise exception 'Cadastro exclusivo da administração'; end if;
 insert into public.profiles(id,username,email,full_name,role,sector_id,permissions,is_active,password_required_at)
 values(new.id,p->>'username',new.email,p->>'full_name',p->>'role',p->>'sector_id',p->'permissions',true,(p->>'password_required_at')::timestamptz);
 return new;
end $$;

-- Keep the profile lookup available for login. Block operational REST calls until rotation.
create function public.require_portal_password() returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.role()='authenticated' and not (
 current_setting('request.path',true)='/profiles' and current_setting('request.method',true)='GET'
 ) and exists(select from public.profiles where id=auth.uid() and password_required_at is not null)
 then raise sqlstate 'PT403' using message='Troque a senha para acessar o portal'; end if;
end $$;
grant execute on function public.require_portal_password() to anon,authenticated,service_role;
alter role authenticator set pgrst.db_pre_request='public.require_portal_password';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
