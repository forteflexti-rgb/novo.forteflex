alter table public.profiles add column is_master boolean not null default false;
create unique index profiles_one_master on public.profiles(is_master) where is_master;
alter table public.profiles add constraint master_requires_active_admin check(not is_master or (role='admin' and is_active is true and not coalesce((permissions->>'custom_menu')::boolean,false)));
