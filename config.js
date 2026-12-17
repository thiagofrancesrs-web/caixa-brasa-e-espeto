// ============================================================
// Configuração do Supabase — Caixa Brasa e Espeto
// ============================================================
// Preencha os dois valores abaixo com os dados do SEU projeto
// no Supabase. Onde encontrar:
//
//   1. Acesse https://supabase.com e abra o seu projeto.
//   2. No menu lateral, clique em "Settings" (engrenagem).
//   3. Clique em "API".
//   4. Copie a "Project URL" e cole em SUPABASE_URL.
//   5. Copie a chave "anon" / "public" e cole em SUPABASE_ANON_KEY.
//
// A chave "anon" é PÚBLICA por design: ela pode ficar neste
// arquivo e ser publicada no GitHub. Quem protege os dados é
// o Row Level Security (RLS) configurado no schema.sql — só
// e-mails cadastrados na tabela "admins" conseguem ler ou
// escrever no caixa.
//
// ATENÇÃO: NUNCA cole aqui a chave "service_role". Ela ignora
// todas as regras de segurança e deve ficar secreta para sempre.
// ============================================================

window.APP_CONFIG = {
  SUPABASE_URL: "COLE_AQUI_A_PROJECT_URL_DO_SUPABASE",
  SUPABASE_ANON_KEY: "COLE_AQUI_A_CHAVE_ANON_PUBLIC_DO_SUPABASE",
};
