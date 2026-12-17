create table public.portal_contacts (
 profile_id uuid primary key references public.profiles(id) on delete cascade,
 email text not null check(length(email) between 3 and 254)
);
alter table public.portal_contacts enable row level security;
revoke all on public.portal_contacts from public,anon,authenticated;
grant select on public.portal_contacts to authenticated;
grant select,insert,update,delete on public.portal_contacts to service_role;
create policy admin_contacts on public.portal_contacts for select to authenticated using(public.is_admin());

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
declare p jsonb;
begin
 delete from public.portal_provisioning where id=new.id and created_at>now()-interval '5 minutes' returning payload into p;
 if p->>'username' is null or new.email is distinct from (p->>'username')||'@login.invalid' then raise exception 'Cadastro exclusivo da administração'; end if;
 insert into public.profiles(id,username,email,full_name,role,sector_id,permissions,is_active,password_required_at)
 values(new.id,p->>'username',new.email,p->>'full_name',p->>'role',p->>'sector_id',p->'permissions',true,(p->>'password_required_at')::timestamptz);
 if nullif(p->>'contact_email','') is not null then
 insert into public.portal_contacts(profile_id,email) values(new.id,p->>'contact_email');
 end if;
 return new;
end $$;
notify pgrst, 'reload schema';
