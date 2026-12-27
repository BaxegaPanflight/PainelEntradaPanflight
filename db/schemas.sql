-- db/schemas.sql (PostgreSQL / Supabase)

-- --------------------------------------------------------------------
-- 0. Extensões
-- --------------------------------------------------------------------
create extension if not exists pg_trgm with schema extensions;

-- --------------------------------------------------------------------
-- 1. Função de updated_at, usada por todas as tabelas
-- --------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- --------------------------------------------------------------------
-- 2. Tipos
-- --------------------------------------------------------------------
create type validation_status as enum ('pending', 'ok', 'not_ok');
create type user_role as enum ('viewer', 'receiving', 'admin', 'entry_approver');
create type import_status as enum ('imported', 'duplicate', 'rejected', 'error');
create type invoice_entry_status as enum ('pending_entry', 'entered', 'ignored');
create type document_kind as enum ('nfe', 'cancellation_event', 'correction_event', 'other');

-- --------------------------------------------------------------------
-- 3. Tabelas, com Row Level Security ligado
-- --------------------------------------------------------------------

create table public.company_settings (
  id uuid primary key default gen_random_uuid(),
  company_cnpj varchar(14) not null check (company_cnpj ~ '^[0-9]{14}$'),
  company_name text not null,
  watched_folder_path text not null,
  purchase_order_regex text not null default 'pedido\s*de\s*compra\s*:?\s*(\d{2}\s*/\s*\d{6})',
  agent_poll_interval_seconds int not null default 60 check (agent_poll_interval_seconds > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.company_settings enable row level security;
create trigger trg_company_settings_updated_at
  before update on public.company_settings
  for each row execute function public.set_updated_at();

create table public.profiles (
  id uuid primary key,
  full_name text not null,
  email text not null,
  department text,
  role user_role not null default 'viewer',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create unique index idx_profiles_email on public.profiles (email);
create index idx_profiles_role on public.profiles (role);
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.local_agents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  api_key_hash text not null,
  hostname text,
  is_active boolean not null default true,
  last_heartbeat_at timestamptz,
  agent_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.local_agents enable row level security;
create unique index idx_local_agents_api_key_hash on public.local_agents (api_key_hash);
create trigger trg_local_agents_updated_at
  before update on public.local_agents
  for each row execute function public.set_updated_at();

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  cnpj varchar(14) not null unique,
  legal_name text not null,
  trade_name text,
  state_registration text,
  city text,
  state char(2),
  erp_supplier_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.suppliers enable row level security;
create index idx_suppliers_legal_name_gin_trgm_ops on public.suppliers using gin (legal_name extensions.gin_trgm_ops);
create trigger trg_suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

create table public.xml_import_batches (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  files_found int not null default 0 check (files_found >= 0),
  files_imported int not null default 0 check (files_imported >= 0),
  files_duplicated int not null default 0 check (files_duplicated >= 0),
  files_rejected int not null default 0 check (files_rejected >= 0),
  files_error int not null default 0 check (files_error >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (finished_at is null or finished_at >= started_at)
);
alter table public.xml_import_batches enable row level security;
create index idx_xml_import_batches_started_at_desc on public.xml_import_batches (started_at desc);
create index idx_xml_import_batches_agent_id on public.xml_import_batches (agent_id);
create trigger trg_xml_import_batches_updated_at
  before update on public.xml_import_batches
  for each row execute function public.set_updated_at();

create table public.xml_import_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  file_name text not null,
  file_hash varchar(64) not null,
  access_key varchar(44),
  document_kind document_kind,
  status import_status not null,
  reason text,
  invoice_id uuid,
  storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.xml_import_logs enable row level security;
create index idx_xml_import_logs_status on public.xml_import_logs (status);
create index idx_xml_import_logs_file_hash on public.xml_import_logs (file_hash);
create index idx_xml_import_logs_created_at_desc on public.xml_import_logs (created_at desc);
create index idx_xml_import_logs_batch_id on public.xml_import_logs (batch_id);
create index idx_xml_import_logs_invoice_id on public.xml_import_logs (invoice_id);
create trigger trg_xml_import_logs_updated_at
  before update on public.xml_import_logs
  for each row execute function public.set_updated_at();

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  access_key varchar(44) not null unique check (access_key ~ '^[0-9]{44}$'),
  invoice_number text not null,
  series text not null,
  model varchar(2) default '55',
  issue_date timestamptz not null,
  supplier_id uuid not null,
  recipient_cnpj varchar(14) not null,
  operation_nature text,
  total_products numeric(15,2),
  total_freight numeric(15,2) default 0,
  total_discount numeric(15,2) default 0,
  total_amount numeric(15,2) not null,
  additional_info text,
  purchase_order_number varchar(9) check (purchase_order_number is null or purchase_order_number ~ '^[0-9]{2}/[0-9]{6}$'),
  purchase_order_raw_match text,
  supplier_status validation_status not null default 'pending',
  purchase_order_status validation_status not null default 'not_ok',
  taxes_status validation_status not null default 'pending',
  arrival_status validation_status not null default 'pending',
  entry_status invoice_entry_status not null default 'pending_entry',
  is_cancelled boolean not null default false,
  entered_at timestamptz,
  entered_by uuid,
  xml_storage_path text not null,
  last_erp_check_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (entry_status <> 'entered' or entered_at is not null)
);
alter table public.invoices enable row level security;
create index idx_invoices_entry_status_issue_date_desc on public.invoices (entry_status, issue_date desc);
create index idx_invoices_invoice_number on public.invoices (invoice_number);
create index idx_invoices_purchase_order_number on public.invoices (purchase_order_number);
create index idx_invoices_supplier_status_purchase_order_status_taxes_status on public.invoices (supplier_status, purchase_order_status, taxes_status, arrival_status);
create index idx_invoices_supplier_id on public.invoices (supplier_id);
create index idx_invoices_entered_by on public.invoices (entered_by);
create trigger trg_invoices_updated_at
  before update on public.invoices
  for each row execute function public.set_updated_at();

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  item_number int not null check (item_number > 0),
  product_code text,
  description text not null,
  ncm varchar(8),
  cfop varchar(4),
  unit text,
  quantity numeric(15,4) not null,
  unit_price numeric(15,6) not null,
  total_price numeric(15,2) not null,
  item_additional_info text,
  item_purchase_order_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (invoice_id, item_number)
);
alter table public.invoice_items enable row level security;
create index idx_invoice_items_invoice_id on public.invoice_items (invoice_id);
create trigger trg_invoice_items_updated_at
  before update on public.invoice_items
  for each row execute function public.set_updated_at();

create table public.invoice_taxes (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  invoice_item_id uuid,
  tax_type text not null check (tax_type in ('ICMS', 'ICMS_ST', 'IPI', 'PIS', 'COFINS', 'FCP')),
  tax_base numeric(15,2) default 0,
  tax_rate numeric(7,4),
  tax_amount numeric(15,2) not null default 0,
  cst varchar(3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.invoice_taxes enable row level security;
create index idx_invoice_taxes_invoice_id on public.invoice_taxes (invoice_id);
create index idx_invoice_taxes_invoice_item_id on public.invoice_taxes (invoice_item_id);
create trigger trg_invoice_taxes_updated_at
  before update on public.invoice_taxes
  for each row execute function public.set_updated_at();

create table public.invoice_validations (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  validation_type text not null check (validation_type in ('supplier', 'purchase_order', 'taxes', 'arrival')),
  status validation_status not null,
  source text not null check (source in ('xml_regex', 'erp_odbc', 'manual')),
  details jsonb,
  validated_by uuid,
  agent_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.invoice_validations enable row level security;
create index idx_invoice_validations_invoice_id_validation_type_created_at_d on public.invoice_validations (invoice_id, validation_type, created_at desc);
create index idx_invoice_validations_invoice_id on public.invoice_validations (invoice_id);
create index idx_invoice_validations_validated_by on public.invoice_validations (validated_by);
create index idx_invoice_validations_agent_id on public.invoice_validations (agent_id);
create trigger trg_invoice_validations_updated_at
  before update on public.invoice_validations
  for each row execute function public.set_updated_at();

create table public.invoice_events (
  id uuid primary key default gen_random_uuid(),
  access_key varchar(44) not null,
  invoice_id uuid,
  event_type text not null check (event_type in ('110111', '110110')),
  event_sequence int default 1,
  event_date timestamptz,
  description text,
  xml_storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (access_key, event_type, event_sequence)
);
alter table public.invoice_events enable row level security;
create index idx_invoice_events_access_key on public.invoice_events (access_key);
create index idx_invoice_events_invoice_id on public.invoice_events (invoice_id);
create trigger trg_invoice_events_updated_at
  before update on public.invoice_events
  for each row execute function public.set_updated_at();

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.audit_logs enable row level security;
create index idx_audit_logs_entity_entity_id on public.audit_logs (entity, entity_id);
create index idx_audit_logs_created_at_desc on public.audit_logs (created_at desc);
create index idx_audit_logs_actor_id on public.audit_logs (actor_id);
create trigger trg_audit_logs_updated_at
  before update on public.audit_logs
  for each row execute function public.set_updated_at();

-- --------------------------------------------------------------------
-- 4. Relacionamentos
-- --------------------------------------------------------------------
alter table public.profiles add constraint profiles_id_fkey
  foreign key (id) references auth.users(id) on delete cascade;
alter table public.xml_import_batches add constraint xml_import_batches_agent_id_fkey
  foreign key (agent_id) references public.local_agents(id) on delete restrict;
alter table public.xml_import_logs add constraint xml_import_logs_batch_id_fkey
  foreign key (batch_id) references public.xml_import_batches(id) on delete cascade;
alter table public.xml_import_logs add constraint xml_import_logs_invoice_id_fkey
  foreign key (invoice_id) references public.invoices(id) on delete set null;
alter table public.invoices add constraint invoices_supplier_id_fkey
  foreign key (supplier_id) references public.suppliers(id) on delete restrict;
alter table public.invoices add constraint invoices_entered_by_fkey
  foreign key (entered_by) references public.profiles(id) on delete set null;
alter table public.invoice_items add constraint invoice_items_invoice_id_fkey
  foreign key (invoice_id) references public.invoices(id) on delete cascade;
alter table public.invoice_taxes add constraint invoice_taxes_invoice_id_fkey
  foreign key (invoice_id) references public.invoices(id) on delete cascade;
alter table public.invoice_taxes add constraint invoice_taxes_invoice_item_id_fkey
  foreign key (invoice_item_id) references public.invoice_items(id) on delete cascade;
alter table public.invoice_validations add constraint invoice_validations_invoice_id_fkey
  foreign key (invoice_id) references public.invoices(id) on delete cascade;
alter table public.invoice_validations add constraint invoice_validations_validated_by_fkey
  foreign key (validated_by) references public.profiles(id) on delete set null;
alter table public.invoice_validations add constraint invoice_validations_agent_id_fkey
  foreign key (agent_id) references public.local_agents(id) on delete set null;
alter table public.invoice_events add constraint invoice_events_invoice_id_fkey
  foreign key (invoice_id) references public.invoices(id) on delete set null;
alter table public.audit_logs add constraint audit_logs_actor_id_fkey
  foreign key (actor_id) references public.profiles(id) on delete set null;

-- --------------------------------------------------------------------
-- 5. Funções usadas pelas regras de acesso
-- --------------------------------------------------------------------
create or replace function public.current_user_role() returns user_role language sql stable security definer set search_path = public as $$ select role from public.profiles where id = auth.uid() and is_active $$;

create or replace function public.is_active_user() returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.profiles where id = auth.uid() and is_active) $$;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.profiles where id = auth.uid() and is_active and role = 'admin') $$;

create or replace function public.can_enter_invoice() returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.profiles where id = auth.uid() and is_active and role in ('admin', 'entry_approver')) $$;

-- --------------------------------------------------------------------
-- 6. Regras de acesso
-- --------------------------------------------------------------------

create policy "company_settings_select" on public.company_settings
  for select to authenticated using (public.is_active_user());
create policy "company_settings_update" on public.company_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "profiles_select" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "profiles_update" on public.profiles
  for update to authenticated using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

create policy "local_agents_select" on public.local_agents
  for select to authenticated using (public.is_admin());
create policy "local_agents_insert" on public.local_agents
  for insert to authenticated with check (public.is_admin());
create policy "local_agents_update" on public.local_agents
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "local_agents_delete" on public.local_agents
  for delete to authenticated using (public.is_admin());

create policy "suppliers_select" on public.suppliers
  for select to authenticated using (public.is_active_user());

create policy "xml_import_batches_select" on public.xml_import_batches
  for select to authenticated using (public.is_admin());

create policy "xml_import_logs_select" on public.xml_import_logs
  for select to authenticated using (public.is_admin());

create policy "invoices_select" on public.invoices
  for select to authenticated using (public.is_active_user());

create policy "invoice_items_select" on public.invoice_items
  for select to authenticated using (public.is_active_user());

create policy "invoice_taxes_select" on public.invoice_taxes
  for select to authenticated using (public.is_active_user());

create policy "invoice_validations_select" on public.invoice_validations
  for select to authenticated using (public.is_active_user());

create policy "invoice_events_select" on public.invoice_events
  for select to authenticated using (public.is_active_user());

create policy "audit_logs_select" on public.audit_logs
  for select to authenticated using (public.is_admin());

-- --------------------------------------------------------------------
-- 7. company_settings: linha única (seed manual, sem INSERT via RLS)
-- --------------------------------------------------------------------
create unique index idx_company_settings_singleton on public.company_settings ((true));

-- --------------------------------------------------------------------
-- 8. Triggers de perfil (handle_new_user, protect_profile_role)
-- --------------------------------------------------------------------

-- Cria o profile ao inserir em auth.users. role = 'viewer'.
-- Defesa em profundidade contra cadastro público: o profile nasce
-- is_active = false. Quem ativa é a Edge Function admin-invite-user (ou um
-- admin via set_user_role). Assim, mesmo que o signup público fique ligado
-- por engano, a conta criada não lê nenhuma nota.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, department, role, is_active)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), new.email),
    new.email,
    nullif(trim(new.raw_user_meta_data ->> 'department'), ''),
    'viewer',
    false
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Impede que um não-admin altere role / is_active (o usuário só edita
-- full_name e department). Service role e funções SECURITY DEFINER
-- (executadas como postgres) passam.
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active
      or new.email is distinct from old.email or new.id is distinct from old.id)
     and not public.is_admin()
     and coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and current_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trg_profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- --------------------------------------------------------------------
-- 9. RPC set_user_role
-- --------------------------------------------------------------------
create or replace function public.set_user_role(p_user_id uuid, p_role user_role, p_is_active boolean)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.profiles;
  v_new public.profiles;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_old from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  if p_user_id = auth.uid() and (p_role <> 'admin' or not p_is_active) then
    raise exception 'cannot_demote_or_deactivate_self' using errcode = '42501';
  end if;

  if v_old.role = 'admin' and v_old.is_active and (p_role <> 'admin' or not p_is_active)
     and not exists (select 1 from public.profiles
                     where role = 'admin' and is_active and id <> p_user_id) then
    raise exception 'last_active_admin' using errcode = '42501';
  end if;

  update public.profiles
     set role = p_role, is_active = p_is_active
   where id = p_user_id
  returning * into v_new;

  insert into public.audit_logs (actor_id, action, entity, entity_id, payload)
  values (auth.uid(), 'user_role_changed', 'profiles', p_user_id,
          jsonb_build_object('old_role', v_old.role, 'new_role', p_role,
                             'old_is_active', v_old.is_active, 'new_is_active', p_is_active));

  return v_new;
end;
$$;

revoke execute on function public.set_user_role(uuid, user_role, boolean) from public, anon;
grant execute on function public.set_user_role(uuid, user_role, boolean) to authenticated;

-- --------------------------------------------------------------------
-- 10. View pending_invoices_view (fonte da lista principal)
-- --------------------------------------------------------------------
create or replace view public.pending_invoices_view
with (security_invoker = true)
as
select
  i.id,
  i.access_key,
  i.invoice_number,
  i.series,
  i.issue_date,
  i.total_amount,
  i.purchase_order_number,
  i.supplier_status,
  i.purchase_order_status,
  i.taxes_status,
  i.arrival_status,
  i.created_at,
  i.supplier_id,
  s.cnpj       as supplier_cnpj,
  s.legal_name as supplier_legal_name,
  s.trade_name as supplier_trade_name
from public.invoices i
join public.suppliers s on s.id = i.supplier_id
where i.entry_status = 'pending_entry'
  and i.is_cancelled = false;

-- --------------------------------------------------------------------
-- 11. Storage: bucket privado nfe-xml (upload só via service role)
-- --------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('nfe-xml', 'nfe-xml', false)
on conflict (id) do nothing;

create policy "nfe_xml_select_active_users" on storage.objects
  for select to authenticated
  using (bucket_id = 'nfe-xml' and public.is_active_user());

-- --------------------------------------------------------------------
-- 12. Permissões das funções
-- --------------------------------------------------------------------
-- handle_new_user só roda como trigger; ninguém chama por RPC.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Funções das regras de acesso: só usuários logados (as policies precisam delas).
revoke execute on function public.current_user_role() from public, anon;
revoke execute on function public.is_active_user() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.can_enter_invoice() from public, anon;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.can_enter_invoice() to authenticated;

-- --------------------------------------------------------------------
-- 13. RPC list_panel_users (tela /admin/usuarios)
-- --------------------------------------------------------------------
-- invite_pending vem de auth.users (sem senha definida), que o frontend não lê.
create or replace function public.list_panel_users()
returns table (
  id uuid, full_name text, email text, department text,
  role public.user_role, is_active boolean, created_at timestamptz, invite_pending boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.email, p.department, p.role, p.is_active, p.created_at,
           coalesce(u.encrypted_password, '') = ''
      from public.profiles p
      join auth.users u on u.id = p.id
     order by p.full_name;
end;
$$;

revoke execute on function public.list_panel_users() from public, anon;
grant execute on function public.list_panel_users() to authenticated;

-- --------------------------------------------------------------------
-- 14. RPCs das functions do agente (só service role)
-- --------------------------------------------------------------------

-- Fecha o lote recalculando os contadores a partir de xml_import_logs.
-- Não devolve linha se o lote não existir ou for de outro agente.
create or replace function public.finish_import_batch(p_batch_id uuid, p_agent_id uuid, p_files_found int default null)
returns table (batch_id uuid, files_imported int, files_duplicated int, files_rejected int, files_error int)
language sql
set search_path = ''
as $$
  update public.xml_import_batches b
     set finished_at = coalesce(b.finished_at, now()),
         files_found = coalesce(p_files_found, b.files_found),
         files_imported = c.imported,
         files_duplicated = c.duplicated,
         files_rejected = c.rejected,
         files_error = c.error
    from (select count(*) filter (where l.status = 'imported')::int as imported,
                 count(*) filter (where l.status = 'duplicate')::int as duplicated,
                 count(*) filter (where l.status = 'rejected')::int as rejected,
                 count(*) filter (where l.status = 'error')::int as error
            from public.xml_import_logs l
           where l.batch_id = p_batch_id) c
   where b.id = p_batch_id and b.agent_id = p_agent_id
  returning b.id, b.files_imported, b.files_duplicated, b.files_rejected, b.files_error;
$$;

-- Abre um lote; antes, fecha os do mesmo agente abertos há mais de 1 hora.
create or replace function public.start_import_batch(p_agent_id uuid, p_files_found int)
returns table (batch_id uuid, started_at timestamptz)
language plpgsql
set search_path = ''
as $$
begin
  perform public.finish_import_batch(b.id, p_agent_id)
     from public.xml_import_batches b
    where b.agent_id = p_agent_id and b.finished_at is null and b.started_at < now() - interval '1 hour';

  return query
    insert into public.xml_import_batches as n (agent_id, files_found)
    values (p_agent_id, p_files_found)
    returning n.id, n.started_at;
end;
$$;

-- Conhecido = importado, duplicado ou rejeitado. Arquivo com erro pode ser reenviado.
create or replace function public.known_file_hashes(p_hashes text[])
returns text[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(distinct l.file_hash::text), '{}')
    from public.xml_import_logs l
   where l.file_hash = any (p_hashes::varchar[]) and l.status in ('imported', 'duplicate', 'rejected');
$$;

create or replace function public.known_file_hashes_page(p_cursor text, p_limit int)
returns text[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(h.file_hash order by h.file_hash), '{}')
    from (select distinct l.file_hash::text collate "C" as file_hash
            from public.xml_import_logs l
           where l.status in ('imported', 'duplicate', 'rejected')
             and l.created_at > now() - interval '365 days'
             and l.file_hash::text collate "C" > p_cursor
           order by 1
           limit p_limit) h;
$$;

revoke execute on function public.finish_import_batch(uuid, uuid, int) from public, anon, authenticated;
revoke execute on function public.start_import_batch(uuid, int) from public, anon, authenticated;
revoke execute on function public.known_file_hashes(text[]) from public, anon, authenticated;
revoke execute on function public.known_file_hashes_page(text, int) from public, anon, authenticated;
grant execute on function public.finish_import_batch(uuid, uuid, int) to service_role;
grant execute on function public.start_import_batch(uuid, int) to service_role;
grant execute on function public.known_file_hashes(text[]) to service_role;
grant execute on function public.known_file_hashes_page(text, int) to service_role;

-- --------------------------------------------------------------------
-- 15. RPC update_company_settings (tela /admin/configuracoes)
-- --------------------------------------------------------------------
create or replace function public.is_valid_cnpj(p_cnpj text)
returns boolean
language sql immutable
set search_path = ''
as $$
  select case when p_cnpj ~ '^[0-9]{14}$' and p_cnpj !~ '^(.)\1{13}$' then (
    select bool_and(
      substr(p_cnpj, n.len + 1, 1)::int = case when d.rest < 2 then 0 else 11 - d.rest end)
      from (values (12), (13)) as n(len)
     cross join lateral (
       select sum(substr(p_cnpj, i, 1)::int * ((n.len - i) % 8 + 2)) % 11 as rest
         from generate_series(1, n.len) i) d
  ) else false end;
$$;

-- O primeiro salvamento cria a linha única; os seguintes atualizam.
create or replace function public.update_company_settings(
  p_company_cnpj text, p_company_name text, p_watched_folder_path text,
  p_purchase_order_regex text, p_agent_poll_interval_seconds int)
returns public.company_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.company_settings;
  v_new public.company_settings;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not coalesce(public.is_valid_cnpj(p_company_cnpj), false) then
    raise exception 'invalid_cnpj' using errcode = '22023';
  end if;
  if coalesce(trim(p_company_name), '') = '' then
    raise exception 'invalid_company_name' using errcode = '22023';
  end if;
  if coalesce(trim(p_watched_folder_path), '') = '' then
    raise exception 'invalid_folder' using errcode = '22023';
  end if;
  if p_agent_poll_interval_seconds is null or p_agent_poll_interval_seconds not between 30 and 3600 then
    raise exception 'invalid_interval' using errcode = '22023';
  end if;
  -- "regex|" sempre casa com ''. Com grupo de captura o 1o elemento é nulo; sem grupo, é ''.
  begin
    if coalesce(p_purchase_order_regex, '') = ''
       or (regexp_match('', p_purchase_order_regex || '|'))[1] is not null then
      raise exception 'invalid_regex' using errcode = '22023';
    end if;
  exception when invalid_regular_expression then
    raise exception 'invalid_regex' using errcode = '22023';
  end;

  select * into v_old from public.company_settings for update;

  insert into public.company_settings as s
    (company_cnpj, company_name, watched_folder_path, purchase_order_regex, agent_poll_interval_seconds)
  values (p_company_cnpj, trim(p_company_name), trim(p_watched_folder_path),
          p_purchase_order_regex, p_agent_poll_interval_seconds)
  on conflict ((true)) do update
    set company_cnpj = excluded.company_cnpj,
        company_name = excluded.company_name,
        watched_folder_path = excluded.watched_folder_path,
        purchase_order_regex = excluded.purchase_order_regex,
        agent_poll_interval_seconds = excluded.agent_poll_interval_seconds
  returning * into v_new;

  insert into public.audit_logs (actor_id, action, entity, entity_id, payload)
  values (auth.uid(), 'settings_updated', 'company_settings', v_new.id,
          jsonb_build_object('before', case when v_old.id is null then null else to_jsonb(v_old) end,
                             'after', to_jsonb(v_new)));
  return v_new;
end;
$$;

revoke execute on function public.is_valid_cnpj(text) from public, anon, authenticated;
revoke execute on function public.update_company_settings(text, text, text, text, int) from public, anon;
grant execute on function public.update_company_settings(text, text, text, text, int) to authenticated;

-- --------------------------------------------------------------------
-- 16. Importação dos XMLs (agent-ingest-xml)
-- --------------------------------------------------------------------

-- Desde julho/2026 a raiz do CNPJ pode ter letras, e a chave de acesso acompanha.
alter table public.invoices drop constraint invoices_access_key_check;
alter table public.invoices add constraint invoices_access_key_check
  check (access_key ~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$');

-- Itens e impostos do XML, usada na importação e no reprocessamento.
create or replace function public.insert_invoice_lines(p_payload jsonb, p_invoice_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.invoice_items (
    invoice_id, item_number, product_code, description, ncm, cfop, unit, quantity, unit_price, total_price,
    item_additional_info, item_purchase_order_ref)
  select p_invoice_id, x.item_number, x.product_code, x.description, x.ncm, x.cfop, x.unit, x.quantity,
         x.unit_price, x.total_price, x.item_additional_info, x.item_purchase_order_ref
    from jsonb_to_recordset(p_payload -> 'items') as x (
      item_number int, product_code text, description text, ncm text, cfop text, unit text, quantity numeric,
      unit_price numeric, total_price numeric, item_additional_info text, item_purchase_order_ref text);

  insert into public.invoice_taxes (invoice_id, invoice_item_id, tax_type, tax_base, tax_rate, tax_amount, cst)
  select p_invoice_id, it.id, x.tax_type, x.tax_base, x.tax_rate, x.tax_amount, x.cst
    from jsonb_to_recordset(p_payload -> 'taxes') as x (
      item_number int, tax_type text, tax_base numeric, tax_rate numeric, tax_amount numeric, cst text)
    left join public.invoice_items it on it.invoice_id = p_invoice_id and it.item_number = x.item_number;
end;
$$;

-- Grava fornecedor, nota, itens, impostos e validação do pedido numa transação só.
create or replace function public.ingest_invoice_payload(p_payload jsonb, p_agent_id uuid)
returns table (status text, invoice_id uuid)
language plpgsql
set search_path = ''
as $$
declare
  v_supplier jsonb := p_payload -> 'supplier';
  v_key text := p_payload ->> 'access_key';
  v_order text := p_payload ->> 'purchase_order_number';
  v_order_status public.validation_status := case when v_order is null then 'not_ok' else 'ok' end;
  v_supplier_id uuid;
  v_invoice_id uuid;
begin
  insert into public.suppliers as s (cnpj, legal_name, trade_name, state_registration, city, state)
  values (v_supplier ->> 'cnpj', v_supplier ->> 'legal_name', v_supplier ->> 'trade_name',
          v_supplier ->> 'state_registration', v_supplier ->> 'city', v_supplier ->> 'state')
  on conflict (cnpj) do update
    set legal_name = excluded.legal_name,
        trade_name = coalesce(excluded.trade_name, s.trade_name),
        state_registration = coalesce(excluded.state_registration, s.state_registration),
        city = coalesce(excluded.city, s.city),
        state = coalesce(excluded.state, s.state)
  returning s.id into v_supplier_id;

  insert into public.invoices as i (
    access_key, invoice_number, series, model, issue_date, supplier_id, recipient_cnpj, operation_nature,
    total_products, total_freight, total_discount, total_amount, additional_info,
    purchase_order_number, purchase_order_raw_match, purchase_order_status, is_cancelled, xml_storage_path)
  values (
    v_key, p_payload ->> 'invoice_number', p_payload ->> 'series', p_payload ->> 'model',
    (p_payload ->> 'issue_date')::timestamptz, v_supplier_id, p_payload ->> 'recipient_cnpj',
    p_payload ->> 'operation_nature', (p_payload ->> 'total_products')::numeric,
    coalesce((p_payload ->> 'total_freight')::numeric, 0), coalesce((p_payload ->> 'total_discount')::numeric, 0),
    (p_payload ->> 'total_amount')::numeric, p_payload ->> 'additional_info',
    v_order, p_payload ->> 'purchase_order_raw_match', v_order_status,
    exists (select 1 from public.invoice_events e where e.access_key = v_key and e.event_type = '110111'),
    p_payload ->> 'xml_storage_path')
  on conflict (access_key) do nothing
  returning i.id into v_invoice_id;

  if v_invoice_id is null then
    return query select 'duplicate'::text, i.id from public.invoices i where i.access_key = v_key;
    return;
  end if;

  perform public.insert_invoice_lines(p_payload, v_invoice_id);

  insert into public.invoice_validations (invoice_id, validation_type, status, source, details, agent_id)
  values (v_invoice_id, 'purchase_order', v_order_status, 'xml_regex',
          jsonb_strip_nulls(jsonb_build_object('match', p_payload ->> 'purchase_order_raw_match',
                                               'regex', p_payload ->> 'purchase_order_regex')),
          p_agent_id);

  -- Eventos que chegaram antes da nota passam a apontar para ela.
  update public.invoice_events e set invoice_id = v_invoice_id
   where e.access_key = v_key and e.invoice_id is null;

  return query select 'imported'::text, v_invoice_id;
end;
$$;

-- Evento gravado: vincula à nota e, se for cancelamento, tira a nota dos pendentes.
create or replace function public.apply_cancellation_event()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.invoice_events e set invoice_id = i.id
    from public.invoices i
   where e.id = new.id and e.invoice_id is null and i.access_key = new.access_key;
  if new.event_type = '110111' then
    update public.invoices set is_cancelled = true where access_key = new.access_key;
  end if;
  return null;
end;
$$;

create trigger trg_invoice_events_apply_cancellation
  after insert on public.invoice_events
  for each row execute function public.apply_cancellation_event();

-- Registra o resultado do arquivo e soma no contador do lote.
create or replace function public.log_xml_import(
  p_batch_id uuid, p_file_name text, p_file_hash text, p_status public.import_status,
  p_document_kind public.document_kind default null, p_access_key text default null, p_reason text default null,
  p_invoice_id uuid default null, p_storage_path text default null)
returns void
language sql
set search_path = ''
as $$
  insert into public.xml_import_logs
    (batch_id, file_name, file_hash, access_key, document_kind, status, reason, invoice_id, storage_path)
  values (p_batch_id, p_file_name, p_file_hash, p_access_key, p_document_kind, p_status, p_reason, p_invoice_id, p_storage_path);

  update public.xml_import_batches
     set files_imported = files_imported + (p_status = 'imported')::int,
         files_duplicated = files_duplicated + (p_status = 'duplicate')::int,
         files_rejected = files_rejected + (p_status = 'rejected')::int,
         files_error = files_error + (p_status = 'error')::int
   where id = p_batch_id;
$$;

revoke execute on function public.ingest_invoice_payload(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.apply_cancellation_event() from public, anon, authenticated;
revoke execute on function public.log_xml_import(uuid, text, text, public.import_status, public.document_kind, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.ingest_invoice_payload(jsonb, uuid) to service_role;
grant execute on function public.log_xml_import(uuid, text, text, public.import_status, public.document_kind, text, text, uuid, text) to service_role;

-- --------------------------------------------------------------------
-- 17. Lista de notas pendentes e tempo real
-- --------------------------------------------------------------------
create or replace function public.get_pending_invoices(
  p_search text default null, p_supplier_id uuid default null,
  p_date_from date default null, p_date_to date default null,
  p_purchase_order_status public.validation_status default null,
  p_supplier_status public.validation_status default null,
  p_taxes_status public.validation_status default null,
  p_arrival_status public.validation_status default null,
  p_limit int default 50, p_offset int default 0,
  p_imported_from date default null)
returns table (
  id uuid, access_key text, invoice_number text, series text, issue_date timestamptz, total_amount numeric,
  supplier_id uuid, supplier_name text, supplier_cnpj text, purchase_order_number text,
  supplier_status public.validation_status, purchase_order_status public.validation_status,
  taxes_status public.validation_status, arrival_status public.validation_status, total_count bigint)
language plpgsql stable
set search_path = ''
as $$
declare
  v_search text := nullif(trim(p_search), '');
  -- %, _ e \ digitados pelo usuário são texto comum.
  v_like text := '%' || regexp_replace(v_search, '([\\%_])', '\\\1', 'g') || '%';
  v_code text := upper(regexp_replace(v_search, '[^0-9A-Za-z]', '', 'g'));
begin
  if not public.is_active_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  select v.id, v.access_key::text, v.invoice_number, v.series, v.issue_date, v.total_amount,
         v.supplier_id, v.supplier_legal_name, v.supplier_cnpj::text, v.purchase_order_number::text,
         v.supplier_status, v.purchase_order_status, v.taxes_status, v.arrival_status,
         count(*) over ()
    from public.pending_invoices_view v
   where (v_search is null
          or v.invoice_number ilike v_like
          or v.purchase_order_number ilike v_like
          or v.supplier_legal_name ilike v_like
          or v.supplier_trade_name ilike v_like
          -- Chave e CNPJ só a partir de 8 caracteres: um número curto casaria por acaso.
          or (length(v_code) >= 8 and (v.access_key like '%' || v_code || '%' or v.supplier_cnpj like '%' || v_code || '%')))
     and (p_supplier_id is null or v.supplier_id = p_supplier_id)
     and (p_date_from is null or v.issue_date >= p_date_from::timestamp at time zone 'America/Sao_Paulo')
     and (p_date_to is null or v.issue_date < (p_date_to + 1)::timestamp at time zone 'America/Sao_Paulo')
     and (p_purchase_order_status is null or v.purchase_order_status = p_purchase_order_status)
     and (p_supplier_status is null or v.supplier_status = p_supplier_status)
     and (p_taxes_status is null or v.taxes_status = p_taxes_status)
     and (p_arrival_status is null or v.arrival_status = p_arrival_status)
     and (p_imported_from is null or v.created_at >= p_imported_from::timestamp at time zone 'America/Sao_Paulo')
   order by v.issue_date desc, v.id
   limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.get_pending_invoices(text, uuid, date, date, public.validation_status, public.validation_status, public.validation_status, public.validation_status, int, int, date) from public, anon;
grant execute on function public.get_pending_invoices(text, uuid, date, date, public.validation_status, public.validation_status, public.validation_status, public.validation_status, int, int, date) to authenticated;

-- O Realtime respeita a RLS: cada pessoa só recebe o que pode ler.
alter publication supabase_realtime add table public.invoices, public.xml_import_batches;

-- --------------------------------------------------------------------
-- 18. Detalhe da nota
-- --------------------------------------------------------------------
-- SECURITY DEFINER só para mostrar o nome de quem validou (a RLS de profiles
-- esconde os colegas). O acesso é o mesmo da RLS das notas: usuário ativo.
create or replace function public.get_invoice_detail(p_invoice_id uuid)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'invoice', to_jsonb(i) - 'supplier_id' - 'entered_by',
      'supplier', to_jsonb(s),
      'items', coalesce((
        select jsonb_agg(to_jsonb(it) - 'invoice_id' - 'created_at' - 'updated_at' order by it.item_number)
          from public.invoice_items it where it.invoice_id = i.id), '[]'),
      'taxes', (
        select jsonb_build_object(
          'totals', coalesce(jsonb_agg(x.tax order by x.pos) filter (where x.item_number is null), '[]'),
          'by_item', coalesce(jsonb_agg(x.tax order by x.item_number, x.pos) filter (where x.item_number is not null), '[]'))
          from (
            select it.item_number, array_position(array['ICMS', 'ICMS_ST', 'IPI', 'PIS', 'COFINS', 'FCP'], t.tax_type) as pos,
                   jsonb_build_object('id', t.id, 'item_number', it.item_number, 'tax_type', t.tax_type, 'cst', t.cst,
                                      'tax_base', t.tax_base, 'tax_rate', t.tax_rate, 'tax_amount', t.tax_amount) as tax
              from public.invoice_taxes t
              left join public.invoice_items it on it.id = t.invoice_item_id
             where t.invoice_id = i.id) x),
      'validations', coalesce((
        select jsonb_agg(jsonb_build_object('id', v.id, 'validation_type', v.validation_type, 'status', v.status,
                                            'source', v.source, 'created_at', v.created_at, 'validated_by_name', p.full_name)
                         order by v.created_at desc, v.id)
          from public.invoice_validations v
          left join public.profiles p on p.id = v.validated_by
         where v.invoice_id = i.id), '[]'),
      'events', coalesce((
        select jsonb_agg(jsonb_build_object('id', e.id, 'event_type', e.event_type, 'event_sequence', e.event_sequence,
                                            'event_date', e.event_date, 'description', e.description)
                         order by e.event_date desc nulls last, e.event_sequence desc)
          from public.invoice_events e where e.access_key = i.access_key), '[]'))
      from public.invoices i
      join public.suppliers s on s.id = i.supplier_id
     where i.id = p_invoice_id);
end;
$$;

revoke execute on function public.get_invoice_detail(uuid) from public, anon;
grant execute on function public.get_invoice_detail(uuid) to authenticated;

-- --------------------------------------------------------------------
-- 19. Resumo e fornecedores
-- --------------------------------------------------------------------
create or replace function public.get_dashboard_summary()
returns jsonb
language plpgsql stable
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'pending_count', count(*),
      'without_po_count', count(*) filter (where v.purchase_order_status = 'not_ok'),
      'pending_total_amount', coalesce(sum(v.total_amount), 0),
      'imported_today', count(*) filter (
        where v.created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),
      'has_invoices', exists (select 1 from public.invoices))
      from public.pending_invoices_view v);
end;
$$;

-- Fornecedores com mais notas pendentes primeiro, no máximo 500 por consulta.
create or replace function public.get_suppliers_summary(p_search text default null)
returns table (
  supplier_id uuid, cnpj text, legal_name text, trade_name text, city text, state text,
  erp_supplier_code text, pending_count bigint, pending_amount numeric)
language plpgsql stable
set search_path = ''
as $$
declare
  v_search text := nullif(trim(p_search), '');
  v_like text := '%' || regexp_replace(v_search, '([\\%_])', '\\\1', 'g') || '%';
  v_code text := upper(regexp_replace(v_search, '[^0-9A-Za-z]', '', 'g'));
begin
  if not public.is_active_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.id, s.cnpj::text, s.legal_name, s.trade_name, s.city, s.state::text, s.erp_supplier_code,
         count(v.id), coalesce(sum(v.total_amount), 0)
    from public.suppliers s
    left join public.pending_invoices_view v on v.supplier_id = s.id
   where v_search is null
      or s.legal_name ilike v_like
      or s.trade_name ilike v_like
      -- Só busca no CNPJ quando o texto tem algum número.
      or (v_code ~ '[0-9]' and s.cnpj like '%' || v_code || '%')
   group by s.id
   order by count(v.id) desc, s.legal_name, s.id
   limit 500;
end;
$$;

revoke execute on function public.get_dashboard_summary() from public, anon;
revoke execute on function public.get_suppliers_summary(text) from public, anon;
grant execute on function public.get_dashboard_summary() to authenticated;
grant execute on function public.get_suppliers_summary(text) to authenticated;

-- --------------------------------------------------------------------
-- 20. Importações (gráfico) e reprocessamento
-- --------------------------------------------------------------------
-- Arquivos por dia (Brasília) e resultado, nos últimos p_days dias, contando hoje.
create or replace function public.get_import_stats(p_days int default 30)
returns table (day date, status public.import_status, total int)
language plpgsql stable
set search_path = ''
as $$
declare
  v_days int := least(greatest(coalesce(p_days, 30), 1), 365);
  v_from timestamptz := (date_trunc('day', now() at time zone 'America/Sao_Paulo') - make_interval(days => v_days - 1))
                        at time zone 'America/Sao_Paulo';
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select (l.created_at at time zone 'America/Sao_Paulo')::date, l.status, count(*)::int
    from public.xml_import_logs l
   where l.created_at >= v_from
   group by 1, 2
   order by 1, 2;
end;
$$;
revoke execute on function public.get_import_stats(int) from public, anon;
grant execute on function public.get_import_stats(int) to authenticated;

-- Reaplica o XML guardado em uma nota pendente. Chamada só pela Edge Function reprocess-invoice-xml.
-- O pedido já decidido pelo ERP ou manualmente não muda; do fornecedor, só completa campos vazios.
create or replace function public.reprocess_invoice_payload(p_payload jsonb, p_invoice_id uuid, p_actor_id uuid)
returns table (status text, changed boolean)
language plpgsql
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_supplier jsonb := p_payload -> 'supplier';
  v_order text := p_payload ->> 'purchase_order_number';
  v_order_status public.validation_status := case when v_order is null then 'not_ok' else 'ok' end;
  v_locked boolean;
  v_changed boolean;
begin
  select * into v_invoice from public.invoices i where i.id = p_invoice_id for update;
  if not found then
    return query select 'not_found'::text, false;
    return;
  end if;
  if v_invoice.entry_status <> 'pending_entry' then
    return query select 'not_pending'::text, false;
    return;
  end if;
  if v_invoice.access_key is distinct from p_payload ->> 'access_key' then
    return query select 'wrong_xml'::text, false;
    return;
  end if;

  v_locked := exists (
    select 1 from public.invoice_validations v
     where v.invoice_id = p_invoice_id and v.validation_type = 'purchase_order' and v.source <> 'xml_regex');
  v_changed := not v_locked
    and (v_invoice.purchase_order_number, v_invoice.purchase_order_status) is distinct from (v_order, v_order_status);

  update public.suppliers s
     set trade_name = coalesce(s.trade_name, v_supplier ->> 'trade_name'),
         state_registration = coalesce(s.state_registration, v_supplier ->> 'state_registration'),
         city = coalesce(s.city, v_supplier ->> 'city'),
         state = coalesce(s.state, v_supplier ->> 'state')
   where s.id = v_invoice.supplier_id;

  update public.invoices i
     set invoice_number = p_payload ->> 'invoice_number',
         series = p_payload ->> 'series',
         model = p_payload ->> 'model',
         issue_date = (p_payload ->> 'issue_date')::timestamptz,
         operation_nature = p_payload ->> 'operation_nature',
         total_products = (p_payload ->> 'total_products')::numeric,
         total_freight = coalesce((p_payload ->> 'total_freight')::numeric, 0),
         total_discount = coalesce((p_payload ->> 'total_discount')::numeric, 0),
         total_amount = (p_payload ->> 'total_amount')::numeric,
         additional_info = p_payload ->> 'additional_info',
         purchase_order_number = case when v_locked then i.purchase_order_number else v_order end,
         purchase_order_raw_match = case when v_locked then i.purchase_order_raw_match
                                         else p_payload ->> 'purchase_order_raw_match' end,
         purchase_order_status = case when v_locked then i.purchase_order_status else v_order_status end
   where i.id = p_invoice_id;

  delete from public.invoice_taxes t where t.invoice_id = p_invoice_id;
  delete from public.invoice_items it where it.invoice_id = p_invoice_id;
  perform public.insert_invoice_lines(p_payload, p_invoice_id);

  if not v_locked then
    insert into public.invoice_validations (invoice_id, validation_type, status, source, details, validated_by)
    values (p_invoice_id, 'purchase_order', v_order_status, 'xml_regex',
            jsonb_strip_nulls(jsonb_build_object('match', p_payload ->> 'purchase_order_raw_match',
                                                 'regex', p_payload ->> 'purchase_order_regex',
                                                 'reprocessed', true)),
            p_actor_id);
  end if;

  insert into public.audit_logs (actor_id, action, entity, entity_id, payload)
  values (p_actor_id, 'invoice_reprocessed', 'invoices', p_invoice_id,
          jsonb_build_object('changed', v_changed,
                             'purchase_order_before', v_invoice.purchase_order_number,
                             'purchase_order_after', case when v_locked then v_invoice.purchase_order_number else v_order end));

  return query select 'processed'::text, v_changed;
end;
$$;
revoke execute on function public.insert_invoice_lines(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.reprocess_invoice_payload(jsonb, uuid, uuid) from public, anon, authenticated;
grant execute on function public.insert_invoice_lines(jsonb, uuid) to service_role;
grant execute on function public.reprocess_invoice_payload(jsonb, uuid, uuid) to service_role;

-- --------------------------------------------------------------------
-- 21. Rotinas automáticas (pg_cron, horários em UTC)
-- --------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;

-- Registra um alerta por queda de agente ativo (15 min sem sinal), no máximo um por hora por agente.
create or replace function public.cron_mark_stale_agents()
returns void
language sql
set search_path = ''
as $$
  insert into public.audit_logs (action, entity, entity_id, payload)
  select 'agent_offline_alert', 'local_agents', a.id,
         jsonb_build_object('name', a.name, 'last_heartbeat_at', a.last_heartbeat_at)
    from public.local_agents a
   where a.is_active
     and a.last_heartbeat_at < now() - interval '15 minutes'
     and not exists (
       select 1 from public.audit_logs l
        where l.entity = 'local_agents' and l.entity_id = a.id and l.action = 'agent_offline_alert'
          and l.created_at > least(a.last_heartbeat_at, now() - interval '1 hour'));
$$;

-- Apaga duplicados com mais de 90 dias. Mantém o último registro de cada arquivo: sem ele, o agente
-- deixaria de reconhecer o arquivo e o enviaria de novo.
create or replace function public.cron_purge_old_import_logs()
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.xml_import_logs l
   where l.status = 'duplicate'
     and l.created_at < now() - interval '90 days'
     and exists (
       select 1 from public.xml_import_logs k
        where k.file_hash = l.file_hash and k.id <> l.id
          and (k.status in ('imported', 'rejected')
               or (k.status = 'duplicate' and (k.created_at, k.id) > (l.created_at, l.id))));

  -- Histórico de execução das próprias rotinas.
  delete from cron.job_run_details d where d.start_time < now() - interval '30 days';
end;
$$;

-- Fecha varreduras abertas há mais de 2 horas (agente desligado no meio do envio).
create or replace function public.cron_close_orphan_batches()
returns void
language sql
set search_path = ''
as $$
  select public.finish_import_batch(b.id, b.agent_id)
    from public.xml_import_batches b
   where b.finished_at is null and b.started_at < now() - interval '2 hours';
$$;

revoke execute on function public.cron_mark_stale_agents() from public, anon, authenticated;
revoke execute on function public.cron_purge_old_import_logs() from public, anon, authenticated;
revoke execute on function public.cron_close_orphan_batches() from public, anon, authenticated;

select cron.schedule('cron_mark_stale_agents', '*/10 * * * *', 'select public.cron_mark_stale_agents()');
select cron.schedule('cron_close_orphan_batches', '0 * * * *', 'select public.cron_close_orphan_batches()');
-- Dia 1 às 03:00 de Brasília.
select cron.schedule('cron_purge_old_import_logs', '0 6 1 * *', 'select public.cron_purge_old_import_logs()');

-- --------------------------------------------------------------------
-- 22. Atualizar agora (tela /notas-pendentes)
-- --------------------------------------------------------------------
alter table public.local_agents
  add column scan_requested_at timestamptz,
  add column scan_taken_at timestamptz,
  add column scan_finished_at timestamptz,
  add column last_scan_at timestamptz;
comment on column public.local_agents.scan_requested_at is 'Último clique em Atualizar agora';
comment on column public.local_agents.scan_taken_at is 'Quando o agente recebeu o último pedido';
comment on column public.local_agents.scan_finished_at is 'Fim da última leitura da pasta, com ou sem sucesso';
comment on column public.local_agents.last_scan_at is 'Fim da última leitura completa da pasta';

create or replace function public.report_agent_scan(p_agent_id uuid, p_ok boolean)
returns void
language sql
set search_path = ''
as $$
  update public.local_agents a
     set scan_finished_at = now(),
         last_scan_at = case when p_ok then now() else a.last_scan_at end
   where a.id = p_agent_id;
$$;

-- Verdadeiro se há um pedido novo; o mesmo pedido só é entregue uma vez.
create or replace function public.take_scan_request(p_agent_id uuid)
returns boolean
language sql
set search_path = ''
as $$
  with taken as (
    update public.local_agents a
       set scan_taken_at = now()
     where a.id = p_agent_id and a.is_active
       and a.scan_requested_at > coalesce(a.scan_taken_at, '-infinity')
    returning a.id)
  select exists (select 1 from taken);
$$;

-- Situação da leitura para qualquer usuário ativo (local_agents só é visível para admin).
-- Um pedido só termina quando acaba uma leitura começada depois dele; após 2 minutos deixa de contar.
create or replace function public.get_scan_status()
returns table (agent_online boolean, pending boolean, last_scan_at timestamptz, last_scan_failed boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select coalesce(bool_or(o.is_online), false),
         coalesce(bool_or(o.is_online
           and o.scan_requested_at > now() - interval '2 minutes'
           and (o.scan_taken_at >= o.scan_requested_at and o.scan_finished_at > o.scan_taken_at) is not true), false),
         max(o.last_scan_at),
         coalesce(bool_or(o.is_online and o.scan_finished_at > coalesce(o.last_scan_at, '-infinity')), false)
    from (select a.*, coalesce(a.last_heartbeat_at > now() - interval '15 minutes', false) as is_online
            from public.local_agents a
           where a.is_active) o;
end;
$$;

-- Pede a leitura imediata aos agentes online. Falso se nenhum estiver online.
create or replace function public.request_scan()
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.local_agents a
     set scan_requested_at = now()
   where a.is_active and a.last_heartbeat_at > now() - interval '15 minutes';
  return found;
end;
$$;

revoke execute on function public.report_agent_scan(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.take_scan_request(uuid) from public, anon, authenticated;
revoke execute on function public.get_scan_status() from public, anon;
revoke execute on function public.request_scan() from public, anon;
grant execute on function public.report_agent_scan(uuid, boolean) to service_role;
grant execute on function public.take_scan_request(uuid) to service_role;
grant execute on function public.get_scan_status() to authenticated;
grant execute on function public.request_scan() to authenticated;
