# AGENTS.md — Guia de Contexto para Agentes de Código (Google Jules & Contribuidores)

Este arquivo fornece o contexto arquitetural, as invariantes de domínio e os comandos exatos de verificação do monorepositório **KartLink Racing** para que agentes autônomos (como o **Google Jules**) executem tarefas com precisão e segurança sem quebrar a integridade matemática nem o modo offline-first.

---

## 1. Visão Geral do Projeto

O **KartLink Racing** é uma plataforma gratuita e open-source de telemetria GPS, cronometragem por **2 setores (S1 e S2)**, gestão de corridas de **Endurance** (troca de pilotos e stints) e comunicação **Pit Wall ↔ Piloto** voltada para kartismo competitivo amador (com referência inicial no Kartódromo **RBC Racing** em Vespasiano/MG).

### Invariantes de Domínio (Obrigatórias)
1. **Geometria GPS em Plano Local (ENU) com Interpolação Sub-amostra:**
   - Coordenadas WGS84 são projetadas para metros locais ENU (`projectToLocalMeters` / `unprojectFromLocalMeters`).
   - Cruzamentos de pórtico usam interseção vetorial 2D entre $P_{t-1} \to P_t$ e o segmento do pórtico, validando o sentido pelo produto escalar $\vec{d} \cdot \hat{n} > 0$ e calculando $\alpha \in [0, 1]$ para obter $t_{\text{cruzamento}} = t_1 + \alpha (t_2 - t_1)$ com precisão de milissegundos.
   - `filterGpsSample` descarta leituras de baixa acurácia (`> 15 m`), velocidade fisicamente implausível (`> 160 km/h`) ou aceleração longitudinal absurda (`> 30 m/s²`) antes de acionar cruzamentos.
2. **2 Setores (S1 / S2) e Múltiplos Traçados em Ambos os Sentidos:**
   - Traçados são definidos uma única vez em `TrackVariant` usando `createGateFromCenterPoint(center, headingDeg, halfWidthMeters = 8)`.
   - `resolveTrackSessionConfig(variant, 'CLOCKWISE' | 'COUNTER_CLOCKWISE')` inverte automaticamente `validDirection` e `p1`/`p2` sem duplicar coordenadas, mantendo sempre S1 = `FINISH_LINE → SECTOR_1_SPLIT` e S2 = `SECTOR_1_SPLIT → FINISH_LINE`.
3. **Modos `PRACTICE_SPRINT` e `ENDURANCE`:**
   - `SessionManager` integra cronometragem + stints + paradas no box.
   - Voltas de entrada/saída de box são marcadas como `isInLap` / `isOutLap` (`isPitLap = true`, `isValidForPace = false`) e **nunca** entram no cálculo de pace médio / regressão OLS (`estimatePace`).
4. **Banner Temporário Pit Wall ↔ Piloto de 7 Segundos:**
   - `PIT_MESSAGE_TTL_MS = 7000` com janela semi-aberta $[t, t + 7000\text{ ms})$ (`getActiveBannerMessage`).
   - Prioridade `URGENT` sempre prevalece sobre `NORMAL`; mensagens expiram automaticamente em `t + 7000 ms` ou antes se confirmadas (`acknowledgedAtMs`).
5. **Offline-First e Fallback Automático:**
   - O celular grava primeiro no SQLite local (`SqliteTelemetryStorageAdapter`) e drena via `SyncQueueManager` (idempotência via `eventId` / `client_event_id`, ordenação cronológica e backoff exponencial).
   - Se `.env` do Supabase não estiver configurado, tanto `apps/mobile` quanto `apps/pitwall` devem continuar operando em modo local/simulado sem erros.

---

## 2. Estrutura do Monorepositório (`npm workspaces`)

```text
kartlink-racing/
├── packages/
│   └── core/                     # (@kartlink/core) Motor matemático e de domínio PURO em TypeScript (ZERO UI)
│       └── src/
│           ├── types.ts          # Contratos compartilhados de geometria, cronometragem e pace
│           ├── geometry.ts       # ENU project/unproject, interseção orientada e bounding box
│           ├── gate-calibrator.ts# Calibração de pórtico transversal (16 m padrão) por ponto + rumo
│           ├── track-config.ts   # resolveTrackSessionConfig (CLOCKWISE / COUNTER_CLOCKWISE)
│           ├── timingEngine.ts   # Máquina de estados 2 setores + filtro físico GPS integrado
│           ├── paceEstimator.ts  # Média móvel, desvio padrão amostral, regressão OLS e endurance
│           ├── gps/              # filterGpsSample (outliers de acurácia, velocidade e aceleração)
│           ├── session/          # SessionManager (PRACTICE_SPRINT/ENDURANCE) e pairing (XXX-999)
│           ├── radio/            # Protocolo Pit Wall 7s (getActiveBannerMessage, createPitMessage)
│           ├── sync/             # SyncQueueManager (OutboxQueue idempotente) e TelemetryStorageAdapter
│           ├── export/           # exportSessionToCsv (Excel) e exportSessionToJson
│           └── fixtures/         # Variantes calibradas do Kartódromo RBC Racing (T1 e T2)
├── apps/
│   ├── mobile/                   # (@kartlink/mobile) App Android/Expo (HUD 4 quadrantes Landscape, SQLite, SupabaseTelemetryBridge)
│   └── pitwall/                  # (@kartlink/pitwall) Painel Web React + Vite + Tailwind (KPIs, SVG pace, Endurance, Rádio 7s, CSV/JSON)
├── supabase/
│   └── migrations/
│       └── 001_initial_schema.sql# Schema PostgreSQL + Realtime + RLS + client_event_id idempotente
├── docs/
│   ├── ARCHITECTURE.md           # Memória permanente de arquitetura e roadmap
│   ├── SUPABASE_SETUP.md         # Guia gratuito de configuração Supabase
│   └── ANDROID_APK_BUILD.md      # Guia gratuito de geração de .apk via Expo EAS Build
└── .github/workflows/ci.yml      # CI automático (build + typecheck + test em todo PR)
```

---

## 3. Comandos de Desenvolvimento e Verificação

Execute sempre a partir da **raiz do repositório**:

```bash
# Instalar todas as dependências dos workspaces
npm ci

# Compilar o núcleo @kartlink/core (gera packages/core/dist/)
npm run build

# Verificação estrita de tipos TypeScript em TODOS os workspaces (core + mobile + pitwall)
npm run typecheck

# Executar TODA a suíte Vitest (core + mobile + pitwall)
npm test

# Build de produção do painel web Pit Wall (inclui tsc --noEmit + vite build)
npm run pitwall:build

# Testes isolados por workspace
npm run test:core
npm run test:mobile
npm run test:pitwall

# Rodar Pit Wall localmente (http://localhost:5173 — Modo Simulador Local sem precisar de .env)
npm run pitwall:dev

# Rodar App Mobile no Expo
npm run mobile:start

# Diagnóstico de saúde Expo / SDK em apps/mobile
npx expo-doctor apps/mobile
```

---

## 4. Regras de Ouro para Alterações e Pull Requests

1. **Nunca duplique matemática ou regras de domínio fora de `packages/core`:** qualquer cálculo geométrico, estatístico, de cronometragem, de stint, de expiração de 7s ou de exportação pertence a `@kartlink/core` e deve ser importado por `apps/mobile` e `apps/pitwall`.
2. **Determinismo puro no `@kartlink/core`:** evite `Date.now()` dentro de funções matemáticas/máquinas de estado; receba timestamps explícitos (`timestampMs`) para que os testes sejam 100% reproduzíveis.
3. **Nomenclatura explícita de unidades:** use sufixos claros (`Ms`, `Meters`, `Mps`, `Kmh`, `Deg`).
4. **Testes obrigatórios:** toda nova função lógica ou correção de bug deve incluir testes unitários no **Vitest**. Antes de finalizar qualquer tarefa ou abrir PR, **garanta 100% de sucesso em `npm run build && npm run typecheck && npm test && npm run pitwall:build`**.
5. **Offline-first intocável:** jamais introduza dependência obrigatória de rede ou `.env` que impeça `apps/mobile` ou `apps/pitwall` de inicializar localmente.
6. **Conventional Commits:** use prefixos claros (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`).
