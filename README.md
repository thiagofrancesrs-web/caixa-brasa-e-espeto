# 🔥 Caixa Brasa e Espeto

Aplicativo web de **movimentação de caixa** do espetinho Brasa e Espeto, com
**login do administrador**. A pessoa que vai administrar o caixa se cadastra
sozinha no aplicativo, criando o próprio e-mail e senha: a **primeira conta
cadastrada vira a administradora automaticamente**. Depois disso, dá para
compartilhar o link com outras pessoas — cadastros posteriores não ganham
acesso e ninguém vê os valores sem ser administrador.

## O que o aplicativo faz

- **Entradas e saídas** de valores, cada lançamento com:
  - valor em R$;
  - data;
  - **de onde entrou** (entrada) ou **para onde saiu** (saída);
  - forma de pagamento (dinheiro, Pix ou cartão);
  - categoria.
- **Saldo atual** em destaque.
- **Levantamentos diário, semanal, mensal, semestral, anual** e de todo o
  período, com total de entradas, total de saídas, resultado, número de
  lançamentos, gráfico histórico, comparação com o período anterior e resumo
  de onde veio / para onde foi o dinheiro.
  - A semana vai de segunda a domingo.
  - O semestre é o do calendário: janeiro–junho ou julho–dezembro.
- Histórico agrupado por dia, busca, filtros, editar e apagar lançamentos.
- **Exportação em CSV** (abre no Excel / Google Planilhas).
- Funciona no celular e no computador, com tema claro e escuro.

## Como funciona (resumo técnico)

- A tela do app é um site estático (`index.html`, `styles.css`, `app.js`),
  sem etapa de build — por isso funciona no **GitHub Pages**.
- O login e os dados ficam no **Supabase** (plano gratuito): autenticação por
  e-mail e senha + banco de dados Postgres.
- A administradora se cadastra pela aba **"Cadastrar administrador"** do
  próprio aplicativo. Um *trigger* no banco insere o e-mail dela na tabela
  `admins` **somente se a tabela estiver vazia** — ou seja, só a primeira
  conta cadastrada vira administradora. As seguintes não ganham acesso.
- A proteção dos dados é o **Row Level Security (RLS)**: somente usuários
  logados cujo e-mail esteja na tabela `admins` conseguem ler, criar, editar
  ou apagar movimentações. Quem não for administrador vê uma tela de
  "acesso não autorizado" e não enxerga nenhum valor.

---

## Passo a passo para colocar no ar

Você vai precisar de duas contas gratuitas: **Supabase** (banco de dados e
login) e **GitHub** (onde o site fica publicado).

### 1. Criar o projeto no Supabase

1. Acesse <https://supabase.com> e crie uma conta (dá para entrar com o
   GitHub).
2. Clique em **New project**.
3. Dê um nome, por exemplo `caixa-brasa-e-espeto`, crie uma senha forte para
   o banco de dados (guarde essa senha) e escolha a região mais perto do
   Brasil (ex.: *South America (São Paulo)*).
4. Clique em **Create new project** e espere alguns minutos até ficar pronto.

### 2. Criar as tabelas (rodar o `schema.sql`)

1. Dentro do projeto, no menu lateral, clique em **SQL Editor**.
2. Clique em **New query**.
3. Abra o arquivo [`supabase/schema.sql`](supabase/schema.sql) deste
   repositório, copie **todo** o conteúdo e cole no editor.
4. Clique em **Run**. Deve aparecer uma mensagem de sucesso.

Isso cria as tabelas `movements` (lançamentos) e `admins` (administradores),
ativa as regras de segurança e o mecanismo de "primeira conta vira
administradora". **Você não precisa cadastrar nenhum e-mail manualmente.**

### 3. Preencher o `config.js`

1. No Supabase, clique na engrenagem **Settings** → **API**.
2. Copie a **Project URL** e a chave **anon / public**.
3. Abra o arquivo [`config.js`](config.js) deste repositório e cole os
   valores:

   ```js
   window.APP_CONFIG = {
     SUPABASE_URL: "https://SEU-PROJETO.supabase.co",
     SUPABASE_ANON_KEY: "cole-aqui-a-chave-anon",
   };
   ```

> ⚠️ **Segurança:** a chave `anon` é pública por design e pode ficar no
> GitHub — quem protege os dados é o RLS. Mas **nunca** coloque no código a
> chave **`service_role`**: ela ignora todas as regras de segurança. Se ela
> vazar, qualquer pessoa pode ver e apagar todo o caixa.

### 4. Publicar no GitHub Pages

1. Crie um repositório no GitHub (ex.: `caixa-brasa-e-espeto`) e envie os
   arquivos deste projeto para ele (pelo site do GitHub, em
   **Add file → Upload files**, ou com `git push`).
2. No repositório, clique em **Settings** → **Pages**.
3. Em **Build and deployment**, escolha **Deploy from a branch**, selecione a
   branch `main` e a pasta `/ (root)`, e clique em **Save**.
4. Espere 1–2 minutos. O GitHub mostra o endereço publicado, algo como:
   `https://SEU-USUARIO.github.io/caixa-brasa-e-espeto/`

> Alternativa: também dá para publicar na [Vercel](https://vercel.com)
> importando o mesmo repositório — o passo a passo do Supabase é o mesmo.

### 5. A administradora se cadastra (antes de compartilhar o link!)

> ⚠️ **Este é o passo mais importante.** Como a **primeira** conta
> cadastrada vira a administradora, a pessoa certa precisa se cadastrar
> **antes** de o link ser compartilhado com qualquer outra pessoa. Não
> divulgue o link antes disso, para ninguém tomar o lugar dela.

1. Envie o link do aplicativo **somente para a pessoa que será a
   administradora**.
2. Ela abre o link e toca na aba **"Cadastrar administrador"**.
3. Ela informa nome (opcional), o **e-mail** dela e cria a **senha** dela
   (mínimo 6 caracteres), confirmando a senha.
4. Se o Supabase pedir confirmação de e-mail, ela recebe um link na caixa
   de entrada (conferir também a pasta de spam). Ela clica no link e depois
   entra pela aba **"Entrar"** com o e-mail e a senha que criou.
5. Pronto: ela já entra como administradora e pode lançar as movimentações.
   A partir daí, a aba de cadastro aparece desativada, com o aviso de que o
   administrador já foi cadastrado.

A senha é criada por ela e não fica no código nem precisa ser passada para
ninguém.

### 6. Proteção extra: desativar novos cadastros

Depois que a administradora se cadastrar, recomenda-se impedir que outras
pessoas criem contas no seu projeto Supabase:

1. No Supabase, clique em **Authentication** → **Providers** → **Email**.
2. Desative a opção **Allow new users to sign up** e salve.

Isso não afeta o login de quem já está cadastrado. Se um dia você quiser
autorizar outra pessoa, reative os cadastros temporariamente ou crie o
usuário manualmente (veja abaixo).

### 7. Compartilhar com outras pessoas

Agora sim, envie o link do GitHub Pages para quem você quiser. Lembre:

- **Só visualiza/lança quem for administrador.** As outras pessoas, mesmo
  com o link, não veem nenhum valor — e, se tentarem se cadastrar, caem na
  tela de "acesso não autorizado".
- Para outra pessoa também lançar valores, autorize o e-mail dela na tabela
  `admins` (veja a próxima seção). Cada uma entra com o próprio login, e o
  app registra quem fez cada lançamento.

## Adicionar outro administrador (manual, opcional)

Se um dia outra pessoa também precisar administrar o caixa:

1. A pessoa se cadastra no aplicativo com o e-mail dela (se os cadastros
   estiverem desativados, reative no passo 6 ou crie o usuário em
   **Authentication → Add user → Create new user**, marcando *Auto Confirm
   User* se a opção aparecer).
2. No **SQL Editor** do Supabase, rode o comando abaixo com o e-mail dela:

   ```sql
   insert into public.admins (email) values ('outra-pessoa@exemplo.com')
   on conflict (email) do nothing;
   ```

Para tirar o acesso de alguém:

```sql
delete from public.admins where email = 'pessoa@exemplo.com';
```

## Dúvidas comuns

**"O aplicativo ainda não foi configurado."**
Falta preencher o `config.js` com a URL e a chave `anon` do seu projeto
(passo 3), ou os valores foram colados com erro.

**Cadastrei, mas não recebi o e-mail de confirmação.**
Confira a pasta de spam/lixo eletrônico e aguarde alguns minutos. O plano
gratuito do Supabase tem limite de e-mails por hora; se estourar, espere e
tente entrar de novo, ou confirme o usuário manualmente em
**Authentication → Users** no painel do Supabase.

**"Acesso não autorizado" depois de logar.**
O login existe, mas o e-mail não está na tabela `admins`. Isso acontece com
quem se cadastrou depois da primeira conta. Se a pessoa deveria ter acesso,
autorize o e-mail dela com o INSERT da seção "Adicionar outro
administrador".

**Outra pessoa se cadastrou antes da administradora. E agora?**
Sem problema: no **SQL Editor**, remova o e-mail errado e cadastre o certo:

```sql
delete from public.admins where email = 'pessoa-errada@exemplo.com';
insert into public.admins (email) values ('administradora@exemplo.com')
on conflict (email) do nothing;
```

Depois, apague o usuário errado em **Authentication → Users** e desative os
novos cadastros (passo 6). A administradora se cadastra normalmente no
aplicativo (ou você cria o usuário dela em **Authentication → Add user**).

**Esqueci a senha do administrador.**
No Supabase, vá em **Authentication → Users**, clique no usuário e use a
opção de redefinir a senha, ou apague o usuário e peça para a pessoa se
cadastrar de novo com o mesmo e-mail (o cadastro na tabela `admins` continua
valendo — mas lembre de reativar os cadastros no passo 6, se tiver
desativado).

**O plano gratuito do Supabase pausa o projeto?**
Projetos gratuitos podem ser pausados após um período sem uso. Se o app
parar de carregar, entre no painel do Supabase e clique em restaurar/reativar
o projeto — os dados não são apagados.

## Estrutura do projeto

```
.
├── index.html          # tela do aplicativo (login e cadastro)
├── styles.css          # estilos (tema claro e escuro)
├── app.js              # lógica: login, cadastro, lançamentos, levantamentos, CSV
├── config.js           # URL e chave anon do Supabase (preencher)
└── supabase/
    └── schema.sql      # tabelas + regras de segurança (RLS) + 1ª conta vira admin
```
