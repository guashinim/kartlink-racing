# Guia de Configuração Gratuita do Supabase — KartLink Racing

Este guia explica passo a passo como conectar o **App do Piloto (`apps/mobile`)** e o **Painel do Pit Wall (`apps/pitwall`)** em tempo real usando o plano gratuito (**Free Tier**) do Supabase (PostgreSQL + Realtime).

> **Lembrete Offline-First:** Se você não configurar nenhum arquivo `.env`, ambos os aplicativos continuam funcionando normalmente em modo local/simulado (e o celular continua gravando todas as voltas no SQLite local sem risco de perda).

---

## Passo 1 — Criar um Projeto Gratuito no Supabase

1. Acesse [https://supabase.com](https://supabase.com) e crie uma conta gratuita (pode entrar com sua conta do GitHub).
2. Clique em **New project**.
3. Preencha:
   - **Name:** `kartlink-racing`
   - **Database Password:** escolha uma senha forte e guarde em local seguro.
   - **Region:** escolha **South America (São Paulo — `sa-east-1`)** para menor latência na pista (RBC Racing / Brasil).
4. Aguarde ~2 minutos até o banco PostgreSQL ficar pronto.

---

## Passo 2 — Executar a Migration Inicial (`001_initial_schema.sql`)

1. No menu lateral esquerdo do painel do Supabase, clique em **SQL Editor**.
2. Clique em **+ New query**.
3. Abra o arquivo [001_initial_schema.sql](file:///Users/raidhoconsultoria/Library/CloudStorage/OneDrive-Pessoal/Carro/kart/Antigravity/supabase/migrations/001_initial_schema.sql) deste repositório e copie todo o conteúdo para o SQL Editor.
4. **Antes de clicar em Run**, descomente os dois blocos finais (seções **7** e **8**) para ativar o Realtime e as políticas de desenvolvimento:
   - Remova `-- ` da instrução `ALTER PUBLICATION supabase_realtime ADD TABLE ...` (seção 7).
   - Remova `-- ` das políticas `CREATE POLICY "dev_..."` (seção 8) enquanto estiver em desenvolvimento/testes de pista.
5. Clique em **Run** (ou `Cmd + Enter`). A saída deve confirmar `Success. No rows returned`.

---

## Passo 3 — Conferir o Realtime nas Tabelas

Para garantir que as voltas do celular apareçam instantaneamente no Pit Wall e que o botão **`BOX THIS LAP` (7s)** dispare no volante do piloto sem atraso:

1. No menu lateral, acesse **Database → Publications** (ou **Database → Replication**).
2. Clique em **`supabase_realtime`**.
3. Confirme que o toggle está ativado para as tabelas:
   - `public.laps`
   - `public.stints`
   - `public.pit_messages`
   - `public.sessions`

*(Se você descomentou a seção 7 do Passo 2, elas já estarão todas marcadas automaticamente.)*

---

## Passo 4 — Configurar os Arquivos `.env` Locais

1. No painel do Supabase, vá em **Project Settings → API**.
2. Copie dois valores:
   - **Project URL** (ex.: `https://xxxxxxxxxxxx.supabase.co`)
   - **Project API keys → `anon` `public`** (chave pública segura para uso em clientes com RLS)

3. Crie o arquivo `apps/pitwall/.env` (copiando o modelo [apps/pitwall/.env.example](file:///Users/raidhoconsultoria/Library/CloudStorage/OneDrive-Pessoal/Carro/kart/Antigravity/apps/pitwall/.env.example)):

```env
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=SUA_CHAVE_ANON_PUBLICA
```

4. Crie o arquivo `apps/mobile/.env` (copiando o modelo [apps/mobile/.env.example](file:///Users/raidhoconsultoria/Library/CloudStorage/OneDrive-Pessoal/Carro/kart/Antigravity/apps/mobile/.env.example)):

```env
EXPO_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=SUA_CHAVE_ANON_PUBLICA
```

> **Segurança:** O arquivo [.gitignore](file:///Users/raidhoconsultoria/Library/CloudStorage/OneDrive-Pessoal/Carro/kart/Antigravity/.gitignore) na raiz já ignora `.env` e `.env.local` para que suas chaves nunca sejam enviadas acidentalmente para o Git/GitHub.

---

## Passo 5 — Testar o Pareamento Pit Wall ↔ Piloto na Prática

1. Inicie o **Pit Wall** no notebook:
   ```bash
   npm run pitwall:dev
   ```
2. Clique em **Nova Sessão (Gerar Código)** na barra superior — o Pit Wall gera um código curto sem caracteres ambíguos (ex.: `RBC-428`) e muda o status para **`ONLINE - SUPABASE`**.
3. Inicie o **App do Piloto** no celular Android (via Expo Go):
   ```bash
   npm run mobile:start
   ```
4. Na `SetupScreen` do celular, selecione **PAREAR PIT WALL**, digite o código **`RBC-428`** e toque em **INICIAR TELEMETRIA AO VIVO** (ou **Rodar Simulação RBC Racing** para testar em casa).
5. A cada volta completada no celular:
   - A volta é gravada imediatamente no **SQLite** local;
   - O worker em segundo plano envia o evento com chave idempotente (`client_event_id`) ao Supabase;
   - O gráfico de pace, S1/S2, melhor volta e volta ideal atualizam ao vivo no Pit Wall.
6. No Pit Wall, clique em **`BOX THIS LAP`**:
   - O banner vermelho/amarelo de **7 segundos** surge no celular do piloto com alerta háptico;
   - Ao tocar em **OK**, o Pit Wall recebe o status **`LIDA / ACK`** em tempo real; se o piloto não tocar, o banner desaparece automaticamente após exatamente `7000 ms`.
