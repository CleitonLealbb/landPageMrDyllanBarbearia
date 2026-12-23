# Ambiente local

Pré-requisitos: Node.js compatível com Next.js 16, npm e PostgreSQL acessível pela `DATABASE_URL`.

```powershell
npm.cmd install
npx.cmd prisma generate
npm.cmd run dev
```

Variáveis observadas no código: `DATABASE_URL`, `JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `RESEND_API_KEY`, `MAIL_FROM`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` e `CLOUDINARY_API_SECRET`. Não versionar valores.

`PRISMA_LOG_QUERIES` (opcional, somente diagnóstico local): quando vale exatamente `1`, em `next dev` ou testes locais, o Prisma registra no console apenas o texto SQL com placeholders. Nunca registra parâmetros, URL do banco, credenciais ou dados pessoais. Em build de produção (`NODE_ENV=production`) e em qualquer ambiente Vercel (Preview ou Production), a variável é ignorada e nenhuma query é registrada. Sem a variável, nenhuma query é registrada.

`db:push`, `db:seed` e `db:setup` existem no `package.json`, mas não são procedimentos de deploy seguro para ambientes compartilhados.
