# LeadRadar

Ferramenta de prospecção para freelancers e agências web: encontra empresas sem website (ou com um website fraco) e entrega tudo o que é preciso para lhes vender um site.

1. **Pesquisa**: nicho + cidade (ex.: *Esteticista em Lisboa*), via Google Places API.
2. **Diagnóstico**: verifica se tem site e, se tiver, se é seguro (HTTPS), rápido e adaptado a celular. Deteta quem só usa Facebook/Instagram.
3. **Pontuação 0–100**, explicada fator a fator. Boas avaliações e sem site = topo da lista.
4. **Abordagem com IA** (Claude): mensagem curta e personalizada com um dado real da empresa, para WhatsApp ou email, em PT-PT ou PT-BR.
5. **Acompanhamento**: funil Kanban (Contactado → Respondeu → Reunião → Proposta → Ganho / Perdido), notas, follow-ups, valor do negócio e histórico.

## Acessos

| Perfil | Login | O que vê |
|---|---|---|
| **Dono** | e-mail + **senha 1**, depois **senha 2** (dois passos, sem 2FA) | Tudo: todas as pesquisas e leads, métricas da equipa, gestão de funcionários, configurações |
| **Funcionário** | e-mail + senha (conta criada pelo dono) | Só as suas pesquisas e os leads atribuídos a si |

- As senhas do dono **não estão na base de dados nem no código**: ficam como hash bcrypt no `.env.local` (que não vai para o git).
- 5 tentativas falhadas numa conta bloqueiam o login dessa conta durante 15 minutos (30 por IP).
- Desativar um funcionário termina a sessão dele de imediato.
- Se dois membros da equipa encontrarem a mesma empresa, só quem a contactou primeiro (ou o dono) a pode trabalhar.

## Arrancar

Requisitos: Node.js 22+.

```bash
npm install
npm run setup -- --email voce@exemplo.com --name "Nome" --password1 "senha-1" --password2 "senha-2"
npm run dev          # http://localhost:3000
```

Produção: `npm run build && npm start`.

Sem chaves de API a app funciona em **modo demonstração** (empresas fictícias marcadas como *Demo*, mensagens com um modelo padrão). As chaves configuram-se em **Configurações** (só para o dono) ou no `.env.local`:

| Variável | Para quê |
|---|---|
| `GOOGLE_PLACES_API_KEY` | Pesquisa real de empresas (Places API *New*) |
| `PAGESPEED_API_KEY` | Opcional: velocidade real no celular ao reanalisar uma empresa |
| `ANTHROPIC_API_KEY` | Mensagens escritas pela IA (modelo `claude-opus-5-5`) |
| `DATABASE_URL` | Ligação Postgres (ex.: Supabase → Project Settings → Database → *Transaction pooler*). Também lê `POSTGRES_URL`, que a integração Supabase da Vercel cria sozinha. Obrigatória. |

## Stack

Next.js 16 (App Router, Server Actions) · React 19 · Tailwind CSS 4 · Postgres (Supabase) · bcrypt · Anthropic SDK.

```
src/
  app/            páginas (/, /login, /app/...) e actions.ts (todas as mutações, com verificação de perfil no servidor)
  components/     UI (Kanban, MessageComposer, LeadPanel, ...)
  lib/
    auth.ts       sessões, login em dois passos do dono, limite de tentativas
    db.ts         esquema e acesso à base de dados
    places.ts     Google Places API
    diagnose.ts   diagnóstico do site
    score.ts      pontuação 0–100
    ai.ts         geração de mensagens (Claude) + modelo sem IA
    demo.ts       dados de demonstração
    services.ts   pesquisa, permissões, CRM, métricas
  styles/tailwind.css   fonte do CSS (o globals.css é gerado)
scripts/          setup, build-css, dev
```

### Nota sobre o CSS

O CSS é compilado por `scripts/build-css.mjs` (corre automaticamente em `npm run dev` e `npm run build`) em vez do plugin PostCSS do Tailwind. Em Windows com **Controlo de Aplicações / Smart App Control**, os binários nativos do Tailwind e do Next são bloqueados e o Tailwind deixa de encontrar as classes. Por isso o projeto usa também `--webpack` em vez de Turbopack. Noutras máquinas funciona igual.

## Em breve

- Prévia automática do site de cada empresa.
- Serviço por subscrição para freelancers e agências (PT e BR).
