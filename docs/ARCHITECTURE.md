# KartLink Racing — Arquitetura e Memória do Projeto

## 1. Visão Geral

O **KartLink Racing** é uma plataforma gratuita e open-source de telemetria GPS, cronometragem por 2 setores, gestão de corridas de *endurance* e comunicação equipe–piloto, projetada especificamente para o kartismo competitivo amador.

- **Pista de referência inicial:** Kartódromo **RBC Racing** (Vespasiano/MG), com suporte arquitetural desde o primeiro dia para múltiplos traçados e ambos os sentidos (**normal** e **invertido**).
- **Princípio central de engenharia:** Toda a matemática de telemetria, geometria GPS, máquina de estados de cronometragem e estatística de *pace* vive em um núcleo puro (`packages/core`), **100% desacoplado de frameworks de interface** (React Native, React, Vite ou bancos de dados). Isso garante testabilidade determinística, reuso idêntico no celular do piloto e no painel do *pitwall*, e manutenção previsível.

---

## 2. Estrutura do Monorepositório

```text
kartlink-racing/
├── docs/
│   └── ARCHITECTURE.md          # Memória permanente, decisões técnicas e roadmap (Fases 0–7)
├── packages/
│   └── core/                    # Motor matemático e lógico puro em TypeScript (@kartlink/core)
│       ├── src/
│       │   ├── types.ts             # Contratos de dados (TrackVariant, TrackConfiguration, GpsSample, etc.)
│       │   ├── geometry.ts          # Projeção tangente local (ENU), unproject e interseção orientada
│       │   ├── gate-calibrator.ts   # Calibração de pórtico perpendicular a partir de ponto central + rumo
│       │   ├── track-config.ts      # Resolução de sessão (CLOCKWISE / COUNTER_CLOCKWISE) sem duplicar coordenadas
│       │   ├── timingEngine.ts      # Máquina de estados de voltas, S1/S2, deltas e volta teórica ideal
│       │   ├── paceEstimator.ts     # Estatística de ritmo, regressão linear e projeção de endurance
│       │   ├── session/             # Modos PRACTICE_SPRINT / ENDURANCE, SessionManager e gestão de stints/pit stops
│       │   ├── radio/               # Protocolo de mensagens Pit Wall <-> Piloto (banner temporário de 7 s)
│       │   ├── sync/                # Fila offline-first idempotente (OutboxQueue / SyncQueueManager) e storage adapter
│       │   ├── fixtures/            # Catálogo de variantes calibradas (ex.: RBC Racing T1 e T2)
│       │   ├── tracks/              # Presets legados compatíveis com a Fase 1
│       │   └── index.ts             # Ponto de entrada público do pacote
│       ├── package.json
│       ├── tsconfig.json
│       ├── tsconfig.build.json
│       └── vitest.config.ts
├── supabase/
│   └── migrations/
│       └── 001_initial_schema.sql   # Schema PostgreSQL + Realtime + RLS (tracks, variants, sessions, stints, laps, pit_messages)
├── apps/
│   ├── mobile/                      # App Android/Expo do piloto (@kartlink/mobile — Fase 3)
│   │   ├── App.tsx                  # Alternância SetupScreen <-> DashboardScreen
│   │   ├── app.json                 # Configuração Expo (landscape, permissões GPS/hápticos/SQLite)
│   │   ├── metro.config.js          # Resolução do monorepositório para @kartlink/core
│   │   └── src/
│   │       ├── screens/             # SetupScreen (setup rápido + calibrador GPS) e DashboardScreen (4 quadrantes 2x2)
│   │       ├── components/          # PitMessageOverlay (banner 7 s conectado a getActiveBannerMessage)
│   │       ├── hooks/               # useRacingSession (SessionManager + SyncQueueManager + GPS/Simulador)
│   │       ├── storage/             # SqliteTelemetryStorageAdapter (expo-sqlite offline-first)
│   │       ├── services/            # gps-service (expo-location) e haptics-service (expo-haptics)
│   │       ├── simulator/           # DebugGpsSimulator (replay sintético 3 voltas RBC + mensagens 7 s)
│   │       ├── theme/               # Paleta de alto contraste #09090B e números tabulares
│   │       └── utils/               # Formatadores puros de exibição (mm:ss.ddd, deltas, km/h)
│   └── pitwall/                     # Painel web da equipe (@kartlink/pitwall — Fase 4, React + Vite + Tailwind)
│       ├── vite.config.ts           # Resolve @kartlink/core diretamente do monorepositório
│       ├── .env.example             # Variáveis opcionais VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
│       └── src/
│           ├── services/            # PitWallDataAdapter (SupabaseRealtimeAdapter + LocalSimulatorAdapter)
│           ├── components/          # SessionConnectBar, KpiCardsRow, LapHistoryPanel (SVG + OLS), EnduranceControlPanel, PitRadioSender (7s)
│           └── utils/               # Formatadores tabulares de cronometragem e pace
├── package.json                 # Configuração raiz com npm workspaces
├── tsconfig.base.json           # Regras estritas compartilhadas de TypeScript
└── tsconfig.json                # Referências de projeto do monorepositório
```

> **Nota sobre Workspaces:** Na Fase 0, o `package.json` raiz registra `"workspaces": ["packages/*"]`. Quando a Fase 3 criar `apps/mobile`, adicionaremos `"apps/*"` ao array `workspaces`.

---

## 3. Fundamentos Matemáticos do `@kartlink/core`

### 3.1 Projeção Plana Local (ENU — East-North-Up)
Em um kartódromo (~1 km de extensão), trabalhar diretamente em graus de latitude/longitude distorce distâncias e ângulos porque $1^\circ$ de longitude encolhe por $\cos(\text{lat})$.  
Por isso, o motor projeta as coordenadas WGS84 $(\phi, \lambda)$ para um plano cartesiano local em metros $(x, y)$ centrado na origem da pista $(\phi_0, \lambda_0)$:

$$x = R_{\oplus} \cdot (\lambda - \lambda_0) \cdot \cos(\phi_0), \qquad y = R_{\oplus} \cdot (\phi - \phi_0)$$

Com $R_{\oplus} = 6\,371\,000\text{ m}$, o erro de projeção em um raio de 1 km é sub-milimétrico e toda a geometria de pórticos vira álgebra vetorial 2D exata.

### 3.2 Detecção de Cruzamento de Linha com Interpolação Sub-amostra
Receptores GPS de celular (1 Hz) ou GPS Bluetooth externos (5–10 Hz) fornecem amostras discretas $P_1 = (x_1, y_1, t_1)$ e $P_2 = (x_2, y_2, t_2)$. A $72\text{ km/h}$ ($20\text{ m/s}$), uma taxa de 1 Hz gera erro de até $\pm 500\text{ ms}$ se usarmos apenas o ponto mais próximo.

Para eliminar esse erro discreto, modelamos o pórtico como um segmento orientado $\overline{AB}$ com um vetor normal unitário $\hat{n}$ apontando no sentido válido de passagem:

1. Resolvemos a interseção vetorial entre a trajetória $P(\alpha) = P_1 + \alpha\,\vec{d}$ ($\vec{d} = P_2 - P_1$) e o segmento do pórtico $Q(\beta) = A + \beta\,\vec{g}$ ($\vec{g} = B - A$):
   $$\alpha = \frac{(A - P_1) \times \vec{g}}{\vec{d} \times \vec{g}}, \qquad \beta = \frac{(A - P_1) \times \vec{d}}{\vec{d} \times \vec{g}}$$
2. Um cruzamento válido ocorre quando:
   - $\vec{d} \times \vec{g} \neq 0$ (não paralelos);
   - $\alpha \in [0, 1]$ e $\beta \in [0, 1]$ (interseção dentro de ambos os segmentos);
   - $\vec{d} \cdot \hat{n} > 0$ (passagem no sentido correto do traçado, normal ou invertido).
3. O instante exato da passagem é obtido por interpolação linear com precisão de milissegundos:
   $$t_{\text{cruzamento}} = t_1 + \alpha (t_2 - t_1)$$

Quando um traçado opera no **sentido invertido**, o vetor normal $\hat{n}$ do pórtico é invertido (e os setores S1/S2 continuam sendo divididos entre a linha de largada/chegada e o ponto intermediário na ordem natural da direção invertida).

### 3.3 Máquina de Estados de Volta e 2 Setores (S1 / S2)
Cada pista define dois pórticos:
- **Linha de Largada/Chegada (`startFinishLine`)**
- **Linha de Setor (`sectorSplitLine`)**

Estados principais:
- `WAITING_START`: aguardando a primeira passagem pela linha de largada/chegada para armar o cronômetro (volta de saída dos boxes / *out-lap*).
- `IN_SECTOR_1`: piloto cruzou a largada/chegada e percorre o Setor 1 em direção ao pórtico intermediário.
- `IN_SECTOR_2`: piloto cruzou o pórtico intermediário (S1 fechado e registrado) e percorre o Setor 2 de volta à linha de chegada.

Métricas mantidas em tempo real:
- Tempo de **S1**, **S2** e **Volta Total** ($T_{\text{volta}} = T_{S1} + T_{S2}$);
- **Melhor volta** (`bestLapMs`), **melhor S1** (`bestSector1Ms`) e **melhor S2** (`bestSector2Ms`);
- **Volta Teórica Ideal** (`theoreticalBestLapMs = bestSector1Ms + bestSector2Ms`);
- **Delta** da última volta e dos setores em relação às melhores marcas;
- Filtro de tempo mínimo de volta/setor (*debounce*) para evitar disparos duplicados por ruído GPS próximo ao pórtico.

### 3.4 Modelo Estatístico de Pace e Endurance
Sobre uma janela móvel das últimas $N$ voltas válidas (com filtro opcional de *outliers*, como voltas de pit-stop ou bandeira amarela):
- **Média aritmética** ($\bar{t}$) e **desvio padrão amostral** ($s$) — mede a consistência do piloto;
- **Regressão linear por mínimos quadrados ordinários (OLS)** do tempo de volta $t_i$ em função do índice da volta $i$:
  $$t_i = a + b \cdot i$$
  onde a inclinação $b$ ($\text{ms/volta}$) indica se o piloto está melhorando ($b < 0$), estável ($b \approx 0$) ou sofrendo desgaste/queda de ritmo ($b > 0$);
- **Projeção de Endurance:** dado o tempo restante de corrida ou stint (`remainingDurationMs`), estima quantas voltas ainda serão completadas e o tempo projetado para atingir uma meta de voltas.

### 3.5 Gestão de Sessão, Rádio Pit Wall (7 s) e Sincronização Offline-First (Fase 2)

- **Gestão de Sessão e Endurance (`packages/core/src/session/`):**
  - `SessionManager` unifica `TimingEngine` + `paceEstimator` para operar em **`PRACTICE_SPRINT`** (foco em ritmo, S1/S2 e volta ideal) e **`ENDURANCE`** (controle de stints, piloto ativo, janela de pit stop, contagem regressiva e histórico de trocas).
  - Ao registrar entrada/saída de box (`enterPit` / `exitPit`), o cronômetro do stint é reiniciado para o novo piloto sem perder o histórico acumulado da equipe, e as voltas afetadas são marcadas automaticamente como `isInLap` / `isOutLap` (`isPitLap = true`, `isValidForPace = false`) para não contaminar o cálculo de *pace* limpo.
- **Protocolo Pit Wall ↔ Piloto (`packages/core/src/radio/`):**
  - Presets rápidos (`BOX_THIS_LAP`, `PUSH_NOW`, `SAVE_FUEL`, `GAP_INFO`, `TRAFFIC`, `CUSTOM_TEXT`) com ciclo de vida padrão semi-aberto $[t, t + 7000\text{ ms})$ (`PIT_MESSAGE_TTL_MS = 7000`).
  - `getActiveBannerMessage(messages, currentTimestampMs)` expira mensagens automaticamente em $t + 7000\text{ ms}$ e prioriza `URGENT` sobre `NORMAL` (desempatando pela mensagem mais recente).
- **Persistência Offline-First e Supabase (`packages/core/src/sync/` + `supabase/migrations/`):**
  - `SyncQueueManager` grava todos os eventos localmente primeiro via `TelemetryStorageAdapter`, garante idempotência por `eventId` (UUID), drena em ordem estritamente cronológica ao reconectar e aplica retry com *backoff* exponencial (`PENDING | SYNCED | FAILED`).
  - `supabase/migrations/001_initial_schema.sql` modela `tracks`, `track_variants`, `sessions` (com `pairing_code` curto), `stints`, `laps` (com `s1_ms`, `s2_ms`, `lap_time_ms`, `is_valid`, `is_pit_lap` e `client_event_id` único) e `pit_messages`, com RLS habilitado e políticas de desenvolvimento comentadas.

---

## 4. Roadmap Completo (Fases 0 a 7)

| Fase | Nome | Escopo Principal | Status |
| :--- | :--- | :--- | :--- |
| **Fase 0** | Fundação do Monorepositório e Git | `npm workspaces`, TypeScript estrito, Vitest, `docs/ARCHITECTURE.md`, `.gitignore`, commit inicial. | **Concluída** |
| **Fase 1** | Motor GPS, Cronometragem e Pace (`packages/core`) | Geometria ENU, interseção orientada com interpolação $\alpha \in [0, 1]$, máquina de estados 2 setores (normal/invertido), estimador estatístico de pace/endurance e suíte completa de testes unitários. | **Concluída** |
| **Fase 1.5** | Múltiplos Traçados, Sentidos Horário/Anti-horário e Calibrador GPS | Separação `TrackDefinition` / `TrackVariant` / `TrackConfiguration`, `resolveTrackSessionConfig` com inversão automática de `validDirection`, `createGateFromCenterPoint` (16 m transversal) e fixtures multi-variantes do RBC Racing (`RBC_TRACADO_1` e `RBC_TRACADO_2`). | **Concluída** |
| **Fase 2** | Contratos de Domínio, Rádio 7 s, Offline-First e Schema Supabase | `SessionManager` (`PRACTICE_SPRINT` / `ENDURANCE` com stints e `inLap`/`outLap`), protocolo Pit Wall 7 s (`getActiveBannerMessage`), fila `SyncQueueManager` idempotente com backoff e `supabase/migrations/001_initial_schema.sql`. | **Concluída** |
| **Fase 3** | App do Piloto (`apps/mobile`) | React Native + Expo (foco Android), interface Landscape de alto contraste (`#09090B`) em **4 quadrantes** (cronômetro/delta, S1/S2 + best/ideal, pace/tendência/GPS/sync, modo dinâmico Sprint km/h vs. Endurance stints/pit stop), overlay de **7 segundos** (`PitMessageOverlay`), persistência SQLite (`expo-sqlite`), calibrador rápido GPS e `DebugGpsSimulator` embutido. | **Concluída** |
| **Fase 4** | Painel da Equipe (`apps/pitwall`) | Aplicação web React + Vite + Tailwind para o muro/box: pareamento por código, adaptadores intercambiáveis (`SupabaseRealtimeAdapter` + `LocalSimulatorAdapter`), KPIs de S1/S2/Ideal/Pace, tabela de voltas + gráfico SVG com reta OLS, gestão de stints/pit stops de endurance e rádio visual de 7 segundos. | **Concluída** |
| **Fase 5** | Camada de Comunicação em Tempo Real e Offline-First | Pareamento por código curto sem caracteres ambíguos (`XXX-999` em `packages/core/src/session/pairing.ts`), `SupabaseTelemetryBridge` em `apps/mobile` drenando a `OutboxQueue` (SQLite) em segundo plano + Realtime de `pit_messages`, `SupabaseRealtimeAdapter` completo em `apps/pitwall` (`laps`, `stints`, `pit_messages` e criação de sessão), guia `docs/SUPABASE_SETUP.md` e testes de integração ponta a ponta. | **Concluída** |
| **Fase 6** | Empacotamento Android `.apk` (Expo EAS Build) | Auditoria de `apps/mobile/app.json` (permissões GPS/tela ativa/vibração, `com.kartlink.racing`, assets PNG 1024×1024), criação de `apps/mobile/eas.json` com perfis `development`/`preview` (`.apk` direto)/`production`, hook `eas-build-post-install` para `@kartlink/core`, validação `expo-doctor` 18/18 e guia `docs/ANDROID_APK_BUILD.md`. | **Concluída** |
| **Fase 7** | Refinamento GPS, Exportação Pós-Sessão e Prontidão Open-Source / Jules | Filtro físico de integridade e outliers GPS (`filterGpsSample` integrado ao `TimingEngine`), exportador puro CSV (Excel) e JSON (`session-exporter.ts` + botões no Pit Wall), CI automático no GitHub Actions (`.github/workflows/ci.yml`), `README.md`, `CONTRIBUTING.md` e `AGENTS.md` para delegação assíncrona no Google Jules. | **Concluída** |

---

## 5. Convenções de Engenharia

1. **Funções puras e determinísticas no `core`:** Nunca depender de `Date.now()` ou `Math.random()` dentro do motor; timestamps sempre entram explicitamente nos eventos (`GpsSample.timestampMs`), tornando qualquer sessão 100% reproduzível.
2. **Unidades explícitas nos nomes:** Todos os tempos usam sufixo `Ms` (milissegundos), distâncias em metros (`Meters`), velocidades em `Mps` (metros por segundo) ou `Kmh`.
3. **Testes como especificação:** Toda regra matemática ou transição de estado no `packages/core` deve ter cobertura por testes automatizados no Vitest antes do commit.
4. **Commits atômicos e organizados:** Histórico Git limpo seguindo o padrão *Conventional Commits* (`chore:`, `feat:`, `fix:`, `test:`, `docs:`).
