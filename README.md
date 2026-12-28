# Blog de livros

Blog pessoal com **livros** (notas, críticas, progresso), **citações**, **posts** e **o meu ano**,
mais um **backoffice** em `/admin` protegido por password + autenticação em dois passos (2FA).

```
server.js     servidor Node (sem frameworks): páginas, API, login, 2FA, fotos, cópias de segurança
seed.json     conteúdo inicial (só é usado no primeiro arranque)
public/       site (index.html) e backoffice (admin.html), CSS e JS
```

Os dados ficam em `DATA_DIR` (`data.json`, `auth.json`, `uploads/`, `backups/`), fora do repositório.

## Pôr no Railway

1. **New Project → Deploy from GitHub repo** e escolhe este repositório.
2. **Variables**: `ADMIN_PASSWORD` com pelo menos 12 caracteres (obrigatória). Opcionais: `ADMIN_USER` (por omissão `admin`) e `SITE_NAME` (nome na app de autenticação).
3. **Volume** montado em `/data`. Sem ele, tudo o que gravares perde-se no deploy seguinte.
4. **Settings → Networking → Generate Domain**.
5. Abre `/admin` logo a seguir, entra e ativa o 2FA. Guarda os códigos de recuperação.

Perdeste o telemóvel e os códigos? Define `RESET_2FA=1`, faz redeploy, configura de novo e remove a variável.

## Correr localmente

```bash
npm install
npm run dev
```

Site em http://localhost:3000 e backoffice em http://localhost:3000/admin (utilizador `admin`, password `dev-password-123`).
