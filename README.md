# Party of the Beach

## Supabase
1. Antes de executar `supabase/schema.sql`, troque `ALTERE-ESTE-CODIGO-ANTES-DE-EXECUTAR` por um código privado.
2. Execute o SQL no Supabase SQL Editor.
3. Authentication > URL Configuration: Site URL `https://kidson17.github.io/Party-of-the-beach/`; Redirect URL `https://kidson17.github.io/Party-of-the-beach/**`.
4. Cadastre-se no app, confirme o e-mail e promova sua conta a admin com:
```sql
update public.profiles set is_admin=true where id=(select id from auth.users where email='SEU_EMAIL');
```

## GitHub Pages
Adicione os Actions secrets `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. Em Settings > Pages selecione GitHub Actions. O Vite já usa a base /Party-of-the-beach/.

## Local
`npm install`, copie `.env.example` para `.env`, preencha as variáveis e execute `npm run dev`.
Nunca exponha a chave service_role. A chave anon/publicável é a apropriada para o frontend com RLS.