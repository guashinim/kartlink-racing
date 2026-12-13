# Contribuindo com o KartLink Racing

Obrigado pelo interesse em contribuir com o **KartLink Racing**! Este projeto é open-source e focado em democratizar telemetria de alta precisão e gestão de endurance para o kartismo competitivo amador.

---

## 1. Requisitos Locais

- **Node.js `>= 20`** (recomendado LTS via `nvm`)
- **npm `>= 10`** (monorepositório com `npm workspaces`)
- **Git**

```bash
npm install
npm run build
npm run typecheck
npm test
```

---

## 2. Fluxo de Trabalho (Branches e Pull Requests)

1. Crie uma branch descritiva a partir de `main`:
   - `feat/nova-funcionalidade`
   - `fix/correcao-bug`
   - `docs/melhoria-documentacao`
2. Siga o padrão **Conventional Commits** nas mensagens de commit:
   - `feat(core): ...`
   - `feat(mobile): ...`
   - `feat(pitwall): ...`
   - `fix(core): ...`
   - `test(core): ...`
   - `docs: ...`
3. Antes de abrir o Pull Request, valide localmente que o CI passará sem erros:
   ```bash
   npm run build && npm run typecheck && npm test && npm run pitwall:build
   ```
4. Todo PR dispara automaticamente o workflow [ci.yml](.github/workflows/ci.yml) no GitHub Actions.

---

## 3. Como Adicionar Novos Kartódromos ou Traçados

1. Crie um novo arquivo em `packages/core/src/fixtures/<nome-pista>.ts` usando `createGateFromCenterPoint(center, headingDeg, halfWidthMeters = 8)`.
2. Defina apenas a geometria base (`TrackVariant`) em `baseDirection: 'CLOCKWISE'` (ou `'COUNTER_CLOCKWISE'`). **Nunca duplique coordenadas para o sentido inverso** — use sempre `resolveTrackSessionConfig(variant, direction)`.
3. Adicione testes unitários cobrindo cruzamento de S1/S2 em ambos os sentidos e rejeição do sentido contrário.

---

## 4. Diretrizes de Código

- Toda regra matemática, filtro GPS, estatística de pace, protocolo de rádio 7s e exportação vive exclusivamente em `packages/core` (sem dependências de UI).
- Leia [AGENTS.md](AGENTS.md) e [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para consultar todas as convenções técnicas e invariantes de domínio.
