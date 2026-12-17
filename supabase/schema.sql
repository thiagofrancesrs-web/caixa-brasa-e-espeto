-- ============================================================
-- Caixa Brasa e Espeto — estrutura do banco de dados (Supabase)
-- ============================================================
-- Como usar:
--   1. Abra seu projeto em https://supabase.com
--   2. No menu lateral, clique em "SQL Editor".
--   3. Clique em "New query", cole TODO este arquivo e clique
--      em "Run".
--   4. Publique o aplicativo e peça para a pessoa que será
--      administradora abrir o link e se cadastrar na aba
--      "Cadastrar administrador", criando o próprio e-mail e
--      senha. A PRIMEIRA conta cadastrada vira administradora
--      automaticamente (trigger no fim deste arquivo).
--      IMPORTANTE: ela deve se cadastrar ANTES de o link ser
--      compartilhado com outras pessoas, para ninguém tomar
--      o lugar dela.
--
-- Segurança: o Row Level Security (RLS) fica ativado nas duas
-- tabelas. Somente usuários logados cujo e-mail esteja na
-- tabela "admins" conseguem ler, criar, editar ou apagar
-- movimentações. Cadastros feitos depois do primeiro NÃO
-- viram administradores e não enxergam nada do caixa.
-- ============================================================

-- Extensão para gerar UUIDs (já vem ativa no Supabase, mas
-- garantimos aqui para o script funcionar em qualquer projeto).
create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- Tabela de administradores
-- ------------------------------------------------------------
-- Guarda os e-mails autorizados a usar o caixa. O primeiro
-- e-mail entra sozinho, pelo cadastro no aplicativo (trigger
-- mais abaixo). Para autorizar outra pessoa depois, insira o
-- e-mail dela aqui manualmente (veja o fim deste arquivo).
create table if not exists public.admins (
  email text primary key,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- Tabela de movimentações (entradas e saídas)
-- ------------------------------------------------------------
-- amount_cents: valor em centavos (ex.: R$ 12,50 = 1250).
-- Guardar em centavos evita erros de arredondamento com
-- números decimais.
create table if not exists public.movements (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('entrada', 'saida')),
  amount_cents bigint not null check (amount_cents > 0),
  date date not null,
  -- De onde entrou (entrada) ou para onde saiu (saída).
  source_destination text not null,
  payment_method text not null default 'dinheiro'
    check (payment_method in ('dinheiro', 'pix', 'cartao')),
  category text not null default 'Outros',
  created_at timestamptz not null default now(),
  -- E-mail de quem fez o lançamento (preenchido pelo app).
  created_by text
);

-- Índice para listar por data rapidamente.
create index if not exists movements_date_idx
  on public.movements (date desc);

-- ------------------------------------------------------------
-- Row Level Security (RLS)
-- ------------------------------------------------------------
alter table public.admins enable row level security;
alter table public.movements enable row level security;

-- Função auxiliar: o usuário logado é administrador?
-- Compara o e-mail do login (auth.jwt() ->> 'email') com a
-- tabela admins. É "security definer" para conseguir consultar
-- a tabela admins mesmo com o RLS dela ativado.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- Tabela admins: nenhum acesso público.
-- A única permissão é o usuário logado enxergar a PRÓPRIA
-- linha (se existir), para o app conseguir confirmar que ele
-- é administrador. Ninguém lista os outros administradores,
-- e ninguém insere/edita/apaga pela API — isso é feito só
-- aqui no SQL Editor ou no painel do Supabase.
drop policy if exists "admin ve o proprio registro" on public.admins;
create policy "admin ve o proprio registro"
  on public.admins
  for select
  to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Tabela movements: somente administradores, em todas as
-- operações (ler, criar, editar e apagar).
drop policy if exists "admins leem movimentacoes" on public.movements;
create policy "admins leem movimentacoes"
  on public.movements
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "admins criam movimentacoes" on public.movements;
create policy "admins criam movimentacoes"
  on public.movements
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "admins editam movimentacoes" on public.movements;
create policy "admins editam movimentacoes"
  on public.movements
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "admins apagam movimentacoes" on public.movements;
create policy "admins apagam movimentacoes"
  on public.movements
  for delete
  to authenticated
  using (public.is_admin());

-- ------------------------------------------------------------
-- A primeira conta cadastrada vira administradora
-- ------------------------------------------------------------
-- A pessoa administradora se cadastra sozinha no aplicativo
-- (aba "Cadastrar administrador"), criando o próprio e-mail e
-- senha. Este trigger roda a cada novo cadastro no Supabase
-- Auth e insere o e-mail na tabela admins SOMENTE se ela
-- ainda estiver vazia. Ou seja:
--   * 1ª conta cadastrada  -> vira administradora;
--   * contas seguintes     -> NÃO ganham acesso nenhum
--     (caem na tela "Acesso não autorizado"), a menos que o
--     dono insira o e-mail manualmente, como no fim do arquivo.
--
-- Por isso, a administradora deve se cadastrar ANTES de o
-- link do aplicativo ser compartilhado com outras pessoas.
--
-- "security definer" faz a função rodar com permissão do dono
-- (necessário para escrever em admins, que tem RLS e nenhum
-- acesso público de escrita). O search_path vazio e os nomes
-- qualificados (public.admins) evitam que alguém desvie a
-- função para outra tabela. O advisory lock serializa
-- cadastros simultâneos, para duas contas criadas no mesmo
-- instante não virarem administradoras juntas.
create or replace function public.handle_new_user_first_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('caixa-brasa-e-espeto-first-admin')
  );

  if new.email is not null
     and not exists (select 1 from public.admins) then
    insert into public.admins (email)
    values (lower(new.email))
    on conflict (email) do nothing;
  end if;

  return new;
end;
$$;

-- A função só deve rodar pelo trigger, nunca ser chamada
-- diretamente pela API.
revoke all on function public.handle_new_user_first_admin()
  from public, anon, authenticated;

drop trigger if exists on_auth_user_created_first_admin on auth.users;
create trigger on_auth_user_created_first_admin
  after insert on auth.users
  for each row
  execute function public.handle_new_user_first_admin();

-- ------------------------------------------------------------
-- Já existe administrador? (para a tela de cadastro)
-- ------------------------------------------------------------
-- O aplicativo chama esta função para saber se deve mostrar
-- a aba "Cadastrar administrador". Ela retorna apenas
-- true/false — nenhum e-mail é exposto.
create or replace function public.admin_exists()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins);
$$;

revoke all on function public.admin_exists() from public;
grant execute on function public.admin_exists()
  to anon, authenticated;

-- ============================================================
-- ADMINISTRADORES ADICIONAIS (manual, opcional)
-- ============================================================
-- Normalmente você NÃO precisa rodar nada aqui: a primeira
-- pessoa que se cadastrar no aplicativo vira administradora
-- automaticamente.
--
-- Para autorizar outra pessoa depois (ela se cadastra no
-- aplicativo com o e-mail dela, ou você cria o usuário em
-- Authentication > Users), troque o e-mail de exemplo, tire
-- os dois tracinhos do começo das linhas e rode no SQL Editor:
--
-- insert into public.admins (email) values ('outra-pessoa@exemplo.com')
-- on conflict (email) do nothing;
--
-- Para remover o acesso de alguém:
--
-- delete from public.admins where email = 'pessoa@exemplo.com';
--
-- Dica de segurança: depois que a administradora se
-- cadastrar, desative novos cadastros no painel do Supabase
-- (Authentication > Providers > Email > desabilitar
-- "Allow new users to sign up"). Assim ninguém mais cria
-- conta no seu projeto.
-- ============================================================
