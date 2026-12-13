import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { RBC_TRACADO_2 } from '@kartlink/core';
import { App } from './App';
import { LocalSimulatorAdapter } from './services/local-simulator-adapter';

function getTextContent(node: TestRenderer.ReactTestInstance): string {
  return node.children
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number') {
        return String(child);
      }
      return getTextContent(child);
    })
    .join('');
}

describe('Pit Wall Web Dashboard (apps/pitwall)', () => {
  it('renderiza KPIs de S1/S2, gráfico de pace OLS e painel de Endurance com dados do @kartlink/core', () => {
    const adapter = new LocalSimulatorAdapter({
      enableLiveTimer: false,
      initialMode: 'ENDURANCE',
      pairingCode: 'RBC-402',
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<App adapter={adapter} />);
    });

    const root = renderer.root;

    // Status de conexão em Modo Simulador Local
    expect(getTextContent(root.findByProps({ 'data-testid': 'connection-status-pill' }))).toContain(
      'MODO SIMULADOR LOCAL',
    );

    // Bloco 1: KPIs de Última Volta, S1, S2, Best Lap, Volta Ideal e Pace
    expect(getTextContent(root.findByProps({ 'data-testid': 'kpi-last-lap' }))).toBe('00:47.200');
    expect(getTextContent(root.findByProps({ 'data-testid': 'kpi-last-s1' }))).toBe('22.150');
    expect(getTextContent(root.findByProps({ 'data-testid': 'kpi-last-s2' }))).toBe('25.050');
    expect(getTextContent(root.findByProps({ 'data-testid': 'kpi-best-lap' }))).toBe('00:47.200');
    expect(getTextContent(root.findByProps({ 'data-testid': 'kpi-ideal-lap' }))).toBe('00:47.200');
    expect(getTextContent(root.findByProps({ 'data-testid': 'kpi-pace-trend' }))).toContain(
      'MELHORANDO',
    );

    // Bloco 2: Gráfico SVG de pace + linha de tendência OLS presentes
    expect(root.findByProps({ 'data-testid': 'pace-svg-chart' })).toBeDefined();
    expect(root.findByProps({ 'data-testid': 'pace-trend-line' })).toBeDefined();

    // Bloco 3: Painel Endurance ativo mostrando piloto do Stint #2 (Lucas) e StintComparisonCard
    expect(root.findByProps({ 'data-testid': 'endurance-control-panel' })).toBeDefined();
    expect(getTextContent(root.findByProps({ 'data-testid': 'endurance-active-driver' }))).toBe(
      'Lucas',
    );
    expect(root.findByProps({ 'data-testid': 'stint-comparison-card' })).toBeDefined();
    expect(getTextContent(root.findByProps({ 'data-testid': 'stint-compare-item-1' }))).toContain(
      'Samuel',
    );
    expect(getTextContent(root.findByProps({ 'data-testid': 'stint-degradation-1' }))).toContain(
      'DEGRADAÇÃO',
    );
    expect(getTextContent(root.findByProps({ 'data-testid': 'stint-compare-item-2' }))).toContain(
      'Lucas',
    );
    expect(getTextContent(root.findByProps({ 'data-testid': 'stint-degradation-2' }))).toContain(
      'EVOLUÇÃO',
    );
  });

  it('alterna variante de traçado (RBC Traçado 2) e sentido (Anti-horário) recalculando a sessão', () => {
    const adapter = new LocalSimulatorAdapter({
      enableLiveTimer: false,
      initialMode: 'ENDURANCE',
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<App adapter={adapter} />);
    });

    const root = renderer.root;

    // Alterna para Anti-horário (COUNTER_CLOCKWISE)
    act(() => {
      const ccwBtn = root.findByProps({ 'data-testid': 'dir-ccw-btn' });
      (ccwBtn.props.onClick as () => void)();
    });
    expect(adapter.getState().direction).toBe('COUNTER_CLOCKWISE');
    expect(adapter.getState().trackConfig.isInverted).toBe(true);
    expect(adapter.getState().snapshot.laps.length).toBeGreaterThanOrEqual(6);

    // Alterna para RBC - Traçado Miolo (RBC_TRACADO_2)
    act(() => {
      const select = root.findByProps({ 'data-testid': 'variant-select' });
      (select.props.onChange as (e: { target: { value: string } }) => void)({
        target: { value: RBC_TRACADO_2.id },
      });
    });
    expect(adapter.getState().variant.id).toBe(RBC_TRACADO_2.id);
    expect(adapter.getState().direction).toBe('COUNTER_CLOCKWISE');
    expect(adapter.getState().snapshot.timing.bestLapMs).toBeCloseTo(47_200, 0);
  });

  it('dispara mensagem de 7 segundos (BOX THIS LAP) e expira exatamente em t + 7000 ms', async () => {
    const adapter = new LocalSimulatorAdapter({
      enableLiveTimer: false,
      initialMode: 'ENDURANCE',
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<App adapter={adapter} />);
    });

    const root = renderer.root;
    // Inicialmente nenhuma mensagem ativa (apenas histórico antigo)
    expect(root.findByProps({ 'data-testid': 'no-active-pilot-banner' })).toBeDefined();

    // Dispara preset BOX THIS LAP (URGENT) em 1 clique
    await act(async () => {
      const boxBtn = root.findByProps({ 'data-testid': 'preset-box' });
      (boxBtn.props.onClick as () => void)();
      await Promise.resolve();
    });

    // Banner ativo imediatamente com contagem de 7s
    expect(getTextContent(root.findByProps({ 'data-testid': 'active-pilot-banner' }))).toContain(
      'BOX THIS LAP',
    );
    expect(getTextContent(root.findByProps({ 'data-testid': 'active-banner-countdown' }))).toBe(
      '7s',
    );

    // Em t + 6999 ms ainda está ativo (1s restante)
    act(() => {
      adapter.advanceClockMs(6_999);
    });
    expect(getTextContent(root.findByProps({ 'data-testid': 'active-banner-countdown' }))).toBe(
      '1s',
    );

    // Em t + 7000 ms expira automaticamente!
    act(() => {
      adapter.advanceClockMs(1);
    });
    expect(root.findAllByProps({ 'data-testid': 'active-pilot-banner' })).toHaveLength(0);
    expect(root.findByProps({ 'data-testid': 'no-active-pilot-banner' })).toBeDefined();
  });

  it('exporta a sessão em CSV (Excel) e JSON estruturado ao clicar nos botões do Pit Wall', () => {
    const adapter = new LocalSimulatorAdapter({
      enableLiveTimer: false,
      initialMode: 'ENDURANCE',
      pairingCode: 'RBC-428',
    });

    const exported: Array<{ filename: string; content: string; mimeType: string }> = [];
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <App
          adapter={adapter}
          onExportFile={(filename, content, mimeType) => {
            exported.push({ filename, content, mimeType });
          }}
        />,
      );
    });

    act(() => {
      (renderer.root.findByProps({ 'data-testid': 'export-csv-btn' }).props.onClick as () => void)();
      (renderer.root.findByProps({ 'data-testid': 'export-json-btn' }).props.onClick as () => void)();
    });

    expect(exported).toHaveLength(2);
    expect(exported[0]!.filename).toBe('kartlink-rbc-428-voltas.csv');
    expect(exported[0]!.content).toContain('Volta;Piloto_Stint;Setor_1_s;Setor_2_s');
    expect(exported[0]!.content).toContain('IN_LAP');
    expect(exported[0]!.content).toContain('OUT_LAP');

    expect(exported[1]!.filename).toBe('kartlink-rbc-428-telemetria.json');
    const parsed = JSON.parse(exported[1]!.content) as Record<string, any>;
    expect(parsed.track.direction).toBe('CLOCKWISE');
    expect(parsed.session.pairingCode).toBe('RBC-428');
    expect(parsed.laps.length).toBeGreaterThanOrEqual(8);
  });
});
