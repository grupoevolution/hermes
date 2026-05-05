# 🚀 GUIA DE DEPLOY — HERMES

**Sistema de gerenciamento Telegram (bots, ciclos, funis, grupo vivo, webhook Kirvano).**

---

## 📋 ÍNDICE

1. [O que tem nesse pacote](#o-que-tem)
2. [Passo 1 — GitHub](#github)
3. [Passo 2 — Easypanel (criar serviço)](#easypanel)
4. [Passo 3 — Variáveis de ambiente](#envs)
5. [Passo 4 — Volumes persistentes](#volumes)
6. [Passo 5 — Domínio](#dominio)
7. [Passo 6 — Implantar e testar](#deploy)
8. [Passo 7 — Configurar primeiro bot](#bot1)
9. [Passo 8 — Configurar grupos](#grupos)
10. [Passo 9 — Criar primeiro ciclo](#ciclo1)
11. [Passo 10 — Webhook Kirvano](#kirvano)
12. [Estrutura do sistema](#arquitetura)
13. [Troubleshooting](#troubleshooting)

---

## <a id="o-que-tem"></a>📦 O QUE TEM NESSE PACOTE

```
hermes-main/
├── server.js           ← API + worker Telegram + webhook Kirvano (~900 linhas)
├── database.js         ← Schema SQLite + queries (~600 linhas)
├── package.json        ← Dependências
├── Dockerfile          ← Container Node 20
├── .gitignore
├── .dockerignore
├── DEPLOY.md           ← Este arquivo
└── public/
    ├── index.html      ← Painel admin completo (Dashboard, Ciclos, Bots, etc)
    ├── login.html      ← Tela de login
    ├── manifest.json   ← PWA
    └── sw.js           ← Service worker
```

**Funcionalidades incluídas:**

- ✅ **Bots** — cadastra múltiplos bots Telegram com personagens (idade, cidade, vibe, bio)
- ✅ **Grupos & Canais** — cadastra destinos das mensagens
- ✅ **Ciclos de mensagens** — sistema de N dias que se repete automaticamente (substitui planilha)
  - Editor visual por dia
  - 6 tipos de mensagem (texto, foto, vídeo, voice, áudio, enquete)
  - Variações pra loop inteligente
  - Duplicação de dia
  - Teste de envio direto
- ✅ **Chains do Grupo Vivo** — sequências de bots conversando entre si
- ✅ **Funis privados** — fluxo quando alguém manda /start (texto, foto, voice, delay, typing, botões inline)
- ✅ **Webhook Kirvano** — captura vendas + dispara fluxo pós-pagamento automaticamente
- ✅ **Biblioteca de mídias** — upload + reuso
- ✅ **Worker** — checa a cada 30s e envia mensagens nos horários cadastrados
- ✅ **Dashboard** com stats, próximas mensagens, últimos envios
- ✅ **Logs do sistema** — auditoria completa
- ✅ **Toggle dia/noite** — tema claro e escuro
- ✅ **Auth** com bcrypt + session

---

## <a id="github"></a>1) GITHUB

1. Criar repo PRIVADO: `hermes`
2. Subir conteúdo da pasta `C:\Users\PC\Downloads\hermes-main`
   - **Opção A** (drag-and-drop): GitHub web → "Add file" → arrasta tudo
   - **Opção B** (terminal):
     ```bash
     cd "C:/Users/PC/Downloads/hermes-main"
     git init
     git add .
     git commit -m "Hermes v1.0 — sistema completo Telegram"
     git remote add origin https://github.com/SEU_USER/hermes.git
     git branch -M main
     git push -u origin main
     ```

---

## <a id="easypanel"></a>2) CRIAR SERVIÇO NO EASYPANEL

1. Easypanel → **+ Add Service** → **App**
2. Nome: `hermes`
3. **Source**: GitHub → repo `hermes`
4. Branch: `main`
5. **Build**: deteta `Dockerfile` automático
6. **Port**: `3000`
7. Clica **Create**

⚠️ NÃO clica "Implantar" ainda — falta env vars + volumes.

---

## <a id="envs"></a>3) VARIÁVEIS DE AMBIENTE

Easypanel → projeto **hermes** → **Environment**, cola **EXATAMENTE** isso (mude apenas senha/email/tokens):

```
DEFAULT_ADMIN_EMAIL=SEU_EMAIL_AQUI
DEFAULT_ADMIN_PASSWORD=ESCOLHE_UMA_SENHA_FORTE
SESSION_SECRET=cole_aqui_um_random_de_32_chars_min
KIRVANO_WEBHOOK_TOKEN=cole_aqui_outro_random_diferente
TELEGRAM_WEBHOOK_TOKEN=cole_aqui_outro_random_diferente
NODE_ENV=production
PORT=3000
APP_URL=https://hermes-DOMINIO.easypanel.host
```

> **Sobre `APP_URL`:** essa variável diz pro Hermes qual URL pública ele tem. Sem ela, os webhooks dos bots Telegram não conseguem ser configurados automaticamente. Preencha **DEPOIS** que tu tiver o domínio (passo 5) e implanta de novo.

> **Tokens fortes:** gera em https://generate.plus/en/string?length=40 — 3 tokens diferentes pra `SESSION_SECRET`, `KIRVANO_WEBHOOK_TOKEN`, `TELEGRAM_WEBHOOK_TOKEN`.

Salva.

---

## <a id="volumes"></a>4) VOLUMES PERSISTENTES (CRÍTICO)

Easypanel → **Mounts**, adiciona DOIS volumes:

| Nome | Mount path |
|---|---|
| `data` | `/app/data` |
| `uploads` | `/app/uploads` |

⚠️ **Sem volumes, o banco SQLite e fotos somem a cada redeploy.**

---

## <a id="dominio"></a>5) DOMÍNIO

Como esse sistema é **só pra ti** (não tem cliente externo), pode usar o domínio padrão do Easypanel.

1. Easypanel → **Domains** → vai aparecer o domínio interno automático: `hermes-XXXX.easypanel.host`
2. **Não precisa apontar domínio próprio** (já tem HTTPS automático via Let's Encrypt do Easypanel)
3. **Volta na variável `APP_URL`** e cola esse domínio: `APP_URL=https://hermes-XXXX.easypanel.host`
4. Salva env.

---

## <a id="deploy"></a>6) IMPLANTAR

1. Botão verde **"Implantar"**
2. Aguarda 1-2 min build
3. Confere logs:
   ```
   ✅ Banco Hermes inicializado
   ═══════════════════════════════════════════════════════
     🔐 ADMIN PADRÃO CRIADO
     📧 Email: SEU_EMAIL_AQUI (o que você colocou em DEFAULT_ADMIN_EMAIL)
   ═══════════════════════════════════════════════════════
   ⚡ HERMES rodando
     📍 http://localhost:3000
     🔐 Admin: http://localhost:3000/login
   ```
4. Acessa `https://hermes-XXXX.easypanel.host/login`
5. Login com `DEFAULT_ADMIN_EMAIL` + `DEFAULT_ADMIN_PASSWORD`
6. Vai em **Configurações** → **Mudar senha** (recomendado).

---

## <a id="bot1"></a>7) CADASTRAR PRIMEIRO BOT (Marina)

### Passo 7.1 — Criar bot no Telegram

1. Abre o Telegram → fala com **@BotFather**
2. `/newbot`
3. Nome: `Suporte Membros VIP` (ou outro)
4. Username: `seu_bot_marina_vip_bot`
5. Copia o **TOKEN** (formato: `123456:ABC-DEF...`)

### Passo 7.2 — Adicionar no Hermes

1. Painel → aba **Bots** → **+ Novo bot**
2. Cola o **TOKEN**
3. Preenche:
   - **Nome:** Marina
   - **Idade:** 24
   - **Cidade:** São Paulo
   - **Profissão:** Modelo
   - **Vibe:** Sensual, divertida, atenciosa
   - **Bio:** breve descrição
   - ☑ **Bot principal** (responde /start)
4. **Salvar**

Sistema valida o token via API e configura o webhook automaticamente.

5. **Health check:** clica no ícone 🩺 → deve aparecer 🟢 OK

### Passo 7.3 — Outros bots

Repete o processo pra cada bot (Bruna, Letícia, Carla...). Marca como:
- **Bot principal**: só 1 (Marina) — responde /start
- **Bot outreach**: pra abordagem direta de leads que entraram no canal
- **Sem marcação**: bots normais (usados em chains do grupo vivo)

---

## <a id="grupos"></a>8) CADASTRAR GRUPOS / CANAIS

### Passo 8.1 — Pegar o `chat_id`

1. **Adiciona o bot Marina como ADMIN** no canal/grupo
2. Manda uma mensagem qualquer no canal
3. Pra descobrir o `chat_id`:
   - Forwarda a mensagem do canal pro **@userinfobot**
   - Vai retornar tipo: `Forwarded from chat: -1002987285847`
   - Esse número (com `-100` na frente) é o **chat_id**

### Passo 8.2 — Cadastrar no Hermes

1. Painel → aba **Grupos & Canais** → **+ Novo destino**
2. Preenche:
   - **Nome:** MEMBROS VIP 2.0
   - **Chat ID:** `-1002987285847`
   - **Tipo:** Canal
   - **Link de convite:** (opcional)
3. **Salvar**

Repete pro outro grupo (GRUPINHO PRIV EXCLUSIVO etc).

---

## <a id="ciclo1"></a>9) CRIAR PRIMEIRO CICLO

1. Painel → **Ciclos** → **+ Novo ciclo**
2. Preenche:
   - **Nome:** Canal Principal
   - **Total de dias:** 15
   - **Variação de horário:** 5 minutos (pra parecer humano)
   - **Destino:** MEMBROS VIP 2.0
   - **Tipo:** Canal
3. **Salvar**

### Adicionar mensagens no ciclo

1. Clica no ciclo recém criado
2. Tu vai pra tela de **Editor** (Dia 1 selecionado)
3. **+ Adicionar mensagem nesse dia**
4. Preenche:
   - **Horário:** 08:15
   - **Bot:** Marina
   - **Tipo:** Foto / Voice / Vídeo / Texto / Enquete
   - **URL da mídia:** cola URL OU faz upload em Mídias antes
   - **Texto:** o conteúdo
   - **Variações:** (opcional) versões alternativas pra loop
5. **Salvar mensagem**
6. Repete pros 50-60 mensagens do dia
7. **Próximo dia (botão ▶)** ou **Duplicar dia** pra acelerar

### Testar antes de aguardar horário real

- Clica no ▶ ao lado da mensagem → envia AGORA pro grupo (teste)

---

## <a id="kirvano"></a>10) WEBHOOK KIRVANO

1. Painel Hermes → **Configurações**
2. Copia o **Webhook Kirvano URL**
3. Vai na **Kirvano** → **Configurações** → **Webhooks**
4. Adiciona novo webhook
5. URL: cola a URL copiada
6. Eventos: marca **VENDA APROVADA**
7. Salva

**Quando alguém pagar:**
- Hermes captura o evento
- Se cliente já interagiu com o bot Marina (já mandou /start), **dispara automaticamente** o funil "kirvano_paid" (se tu cadastrar)
- Stats de "Vendas hoje" sobem no dashboard

---

## <a id="arquitetura"></a>📐 ESTRUTURA DO SISTEMA

```
┌─────────────────────────────────────────────────────┐
│                   HERMES                             │
│                                                      │
│  CICLOS  → mensagens automáticas no canal/grupo     │
│            (worker checa a cada 30s)                 │
│                                                      │
│  CHAINS  → sequências de bots conversando entre si  │
│            no grupo vivo (sextou, almoço, etc)       │
│                                                      │
│  FUNIS   → fluxos de atendimento privado            │
│            quando cliente manda /start ou paga       │
│                                                      │
│  KIRVANO → webhook captura vendas e dispara         │
│            funil pós-pagamento                       │
│                                                      │
│  MÍDIAS  → biblioteca centralizada                   │
└─────────────────────────────────────────────────────┘

Worker checa a cada 30s:
  1. Pra cada CICLO ativo:
     - Calcula qual é o dia atual do ciclo (cycle_start + dias passados % total_days)
     - Busca mensagens cadastradas naquele dia + horário atual (HH:MM)
     - Envia via Telegram Bot API
     - Loga em sent_messages
  2. Pra cada CHAIN agendada pra esse minuto:
     - Dispara mensagens em sequência (com delays entre cada bot)
```

---

## <a id="troubleshooting"></a>🆘 TROUBLESHOOTING

### "Token inválido" ao cadastrar bot
- Confere que copiou o token completo (formato `123456:ABC-DEF...`)
- Bot não pode estar deletado no @BotFather
- Token não pode estar em uso em OUTRO sistema (revogue antes)

### Bot não recebe `/start`
- `APP_URL` precisa estar setado no env
- Clica em **🔗** ao lado do bot pra reconfigurar webhook
- Health check deve estar 🟢 OK

### Ciclo não envia mensagens no horário
- Verifica que `ativo` = true (no banco/UI)
- Worker roda a cada 30s — pode demorar até 1min pra disparar
- Verifica logs em **Logs do sistema** — procura `SENT` ou `SEND_ERR`
- Confere que o bot tem permissão pra postar no chat

### Não consigo logar
- Confere `DEFAULT_ADMIN_EMAIL` + `DEFAULT_ADMIN_PASSWORD` no env
- Se perdeu, deleta volume `data` e recria → admin é recriado com defaults

### "SESSION_SECRET não definida" no log
- Sem isso, sessões expiram a cada redeploy → precisa logar de novo
- Configura `SESSION_SECRET` no env

### Sistema lento
- Banco SQLite suporta milhões de registros sem problema
- Se tiver MUITO log antigo: pode adicionar cleanup periódico (não está implementado, mas dá pra fazer manual via console SQL)

### Mensagem com mídia não envia
- Verifica que a URL da mídia é PÚBLICA e acessível
- Telegram tem limites de tamanho: 50MB pra fotos, 50MB pra vídeos
- Voice notes precisam ser `.ogg` ou `.opus` (não MP3 — sistema converte se possível)

---

## ✅ CHECKLIST PÓS-DEPLOY

- [ ] Container subiu sem erro
- [ ] Volumes `data` + `uploads` montados
- [ ] HTTPS verde no domínio
- [ ] Login funcionou
- [ ] Senha padrão alterada
- [ ] `APP_URL` setada no env
- [ ] Pelo menos 1 bot cadastrado e health check 🟢
- [ ] Pelo menos 1 grupo/canal cadastrado
- [ ] Webhook Kirvano configurado
- [ ] Primeiro ciclo criado
- [ ] Pelo menos 1 mensagem cadastrada
- [ ] Teste de envio funcionou
- [ ] Aguarda primeira venda real chegar pra validar

---

## 🚀 PRÓXIMOS PASSOS DEPOIS

1. **Bulk de mensagens:** preenche os 15 dias com 50-60 mensagens cada (tu vai gastar 1-2 dias mas é UMA VEZ)
2. **Variações:** adiciona 2-3 variações por mensagem (loop inteligente)
3. **Funil Marina:** monta o fluxo de boas-vindas com áudio + foto + delay
4. **Chains do Grupo Vivo:** cria 10-20 conversas de "sextou", "almoço", "drama"
5. **Bot outreach:** cadastra mais bots pra abordagem privada de quem entrou no canal

---

🔥 **Tu construiu um sistema MAIOR que a maioria das ferramentas pagas do mercado.** Aproveita.
