-- db/bootstrap_admin.sql
-- Ativa o PRIMEIRO administrador do painel (só é preciso uma vez por ambiente).
--
-- Por que existe: a função admin-invite-user exige um admin já ativo, e o
-- cadastro público fica desligado. Então o primeiro admin é convidado pelo
-- painel do Supabase (Authentication > Users > Invite user) e ativado aqui,
-- ANTES de clicar no link do e-mail (perfil inativo é desconectado na hora).
--
-- Como usar: troque o e-mail abaixo e rode no SQL Editor (roda como postgres,
-- por isso passa pelo trigger protect_profile_role).

do $$
declare
  v_email text := 'COLOQUE_O_EMAIL_AQUI';
  v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(v_email);
  if v_id is null then
    raise exception 'Usuário % não encontrado. Convide pelo painel do Supabase primeiro.', v_email;
  end if;

  if exists (select 1 from public.profiles where role = 'admin' and is_active and id <> v_id) then
    raise exception 'Já existe admin ativo. Use a tela Usuários do painel.';
  end if;

  update public.profiles set role = 'admin', is_active = true where id = v_id;

  insert into public.audit_logs (actor_id, action, entity, entity_id, payload)
  values (null, 'user_role_changed', 'profiles', v_id,
          jsonb_build_object('new_role', 'admin', 'new_is_active', true, 'source', 'bootstrap_admin.sql'));
end $$;
