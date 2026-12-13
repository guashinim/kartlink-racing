# KartLink Racing

Plataforma gratuita e open-source de **telemetria GPS**, **cronometragem por 2 setores (S1 e S2)**, **gestão de corridas de Endurance** e **comunicação Pit Wall ↔ Piloto (banners de 7 segundos)** para o kartismo competitivo amador — com suporte nativo a múltiplos traçados e sentidos (**Horário** e **Anti-horário**), calibrada inicialmente para o **Kartódromo RBC Racing (Vespasiano/MG)**.

---

## Principais Recursos

- **Motor Matemático Puro (`@kartlink/core`):**
  - Projeção tangente local (ENU) com erro sub-milimétrico e interpolação linear sub-amostra ($\alpha \in [0, 1]$) para precisão de milissegundos mesmo com GPS de 1–5 Hz.
  - Filtro físico de integridade GPS (`filterGpsSample`) que rejeita baixa acurácia (`> 15 m`), saltos espúrios (`> 160 km/h`) e acelerações absurdas.
  - Múltiplos traçados e inversão automática `CLOCKWISE` / `COUNTER_CLOCKWISE` sem duplicar coordenadas + calibrador rápido de pórticos por ponto central e rumo (`createGateFromCenterPoint`).
  - Cronometragem de voltas, **S1**, **S2**, **Melhor Volta**, **Volta Ideal Teórica**, regressão linear OLS de *pace* e projeção estatística de endurance ($\sigma \sqrt{k}$).
  - Gestão de sessões **`PRACTICE_SPRINT`** e **`ENDURANCE`** com controle de stints, pit stops e exclusão automática de `inLap`/`outLap` do *pace* limpo.
  - Exportação pós-sessão para **CSV compatível com Excel** e **JSON estruturado**.
- **App Android do Piloto (`apps/mobile` — React Native + Expo):**
  - Painel **Landscape 2×2** de alto contraste (`#09090B`) com números tabulares gigantes, tela sempre ativa (`expo-keep-awake`), alertas hápticos (`expo-haptics`), persistência **offline-first em SQLite** (`expo-sqlite`), calibrador rápido de pista, banner temporário de **7 segundos** e simulador RBC embutido.
- **Painel Web do Pit Wall (`apps/pitwall` — React + Vite + Tailwind CSS):**
  - Pareamento por código curto sem caracteres ambíguos (`XXX-999`), KPIs de S1/S2/Ideal/Pace, gráfico SVG com reta de tendência OLS, controle de stints/troca de pilotos, rádio visual de 7 segundos em 1 clique (`BOX THIS LAP`, `PUSH NOW`, etc.), exportação **CSV/JSON** e **Modo Simulador Local** pronto sem precisar de credenciais externas.

---

## Arquitetura do Monorepositório

```text
kartlink-racing/
├── packages/core/       # Motor matemático e contratos puros em TypeScript (@kartlink/core)
├── apps/mobile/         # App Android do piloto (Expo / React Native + SQLite + EAS Build)
├── apps/pitwall/        # Painel web da equipe (React + Vite + Tailwind + Supabase Realtime)
├── supabase/migrations/ # Schema PostgreSQL gratuito + Realtime + RLS
└── docs/                # Arquitetura, setup gratuito do Supabase e guia de build .apk
```

---

## Setup Local Rápido

### 1. Instalar dependências e rodar testes

```bash
npm install
npm run build
npm run typecheck
npm test
```

### 2. Abrir o Painel Web do Pit Wall (Modo Simulador Local pronto)

```bash
npm run pitwall:dev
```

Acesse `http://localhost:5173/` no navegador. Sem configurar `.env`, o painel abre automaticamente em **Modo Simulador Local (RBC Racing)** com voltas ao vivo, gráfico de pace OLS, painel de endurance, rádio de 7 segundos e botões de exportação CSV/JSON.

### 3. Rodar o App do Piloto no Expo Go (Android)

```bash
npm run mobile:start
```

---

## Guias e Documentação

- [Arquitetura e Roadmap Completo](docs/ARCHITECTURE.md)
- [Configuração Gratuita do Supabase (Tempo Real Pit Wall ↔ Piloto)](docs/SUPABASE_SETUP.md)
- [Gerar e Instalar o `.apk` no Android via Expo EAS Build](docs/ANDROID_APK_BUILD.md)
- [Contexto para Agentes de Código (`AGENTS.md` / Google Jules)](AGENTS.md)
- [Guia de Contribuição (`CONTRIBUTING.md`)](CONTRIBUTING.md)
