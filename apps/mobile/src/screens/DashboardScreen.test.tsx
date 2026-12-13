import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import {
  RBC_TRACADO_1_CLOCKWISE,
  SessionManager,
  createPitMessage,
  type SessionMode,
} from '@kartlink/core';
import { buildRbcSimulationTimeline } from '../simulator/debug-gps-simulator';
import { DashboardView } from './DashboardScreen';

function createSimulatedSnapshot(mode: SessionMode) {
  const config = RBC_TRACADO_1_CLOCKWISE;
  const manager = new SessionManager({
    sessionId: `test-${mode}`,
    mode,
    track: config,
    initialDriver: { id: 'drv-1', name: 'Samuel' },
    ...(mode === 'ENDURANCE'
      ? {
          endurance: {
            targetStintDurationMs: 20 * 60_000,
            totalRaceDurationMs: 60 * 60_000,
          },
        }
      : {}),
  });

  const timeline = buildRbcSimulationTimeline({
    config,
    sessionId: `test-${mode}`,
    startTimeMs: 1_000,
  });

  for (const tick of timeline) {
    manager.processSample(tick.sample);
  }

  const lastTimestamp = timeline[timeline.length - 1]!.sample.timestampMs;
  return {
    config,
    manager,
    snapshot: manager.getSnapshot(lastTimestamp),
    lastTimestamp,
  };
}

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

describe('DashboardView — 4 quadrantes (Sprint & Endurance) e banner de 7 segundos', () => {
  it('renderiza corretamente os 4 quadrantes no modo PRACTICE_SPRINT com dados reais do @kartlink/core', () => {
    const { config, snapshot, lastTimestamp } = createSimulatedSnapshot('PRACTICE_SPRINT');

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <DashboardView
          trackConfig={config}
          snapshot={snapshot}
          currentTimestampMs={lastTimestamp}
          messages={[]}
          gpsStatus={{
            frequencyHz: 5,
            accuracyMeters: 1.4,
            isSimulated: true,
            errorMessage: null,
          }}
          syncStats={{ total: 4, pending: 1, synced: 3, failed: 0 }}
          currentSpeedMps={20} // 72 km/h
          maxLapSpeedMps={23} // 83 km/h
          onPitStopAction={() => {}}
          onAcknowledgeMessage={() => {}}
          onExitSession={() => {}}
        />,
      );
    });

    const root = renderer.root;

    // Confirma presença dos 4 quadrantes
    expect(root.findByProps({ testID: 'quadrant-1-timer' })).toBeDefined();
    expect(root.findByProps({ testID: 'quadrant-2-sectors' })).toBeDefined();
    expect(root.findByProps({ testID: 'quadrant-3-pace' })).toBeDefined();
    expect(root.findByProps({ testID: 'quadrant-4-dynamic' })).toBeDefined();

    // Quadrante 4 exibe modo Sprint (velocidade atual e máxima) e NÃO exibe botão Endurance
    expect(root.findByProps({ testID: 'sprint-quadrant-content' })).toBeDefined();
    expect(root.findAllByProps({ testID: 'endurance-quadrant-content' })).toHaveLength(0);
    expect(getTextContent(root.findByProps({ testID: 'current-speed-value' }))).toBe('72');
    expect(getTextContent(root.findByProps({ testID: 'max-speed-value' }))).toBe('83 km/h');

    // Quadrante 2 exibe melhor volta e volta teórica ideal vindas do @kartlink/core
    expect(getTextContent(root.findByProps({ testID: 'best-lap-value' }))).toBe('00:47.650');
    expect(getTextContent(root.findByProps({ testID: 'ideal-lap-value' }))).toBe('00:47.400');

    // Quadrante 3 exibe contagem de voltas, tendência e status offline PENDING (1)
    expect(getTextContent(root.findByProps({ testID: 'pace-trend-label' }))).toBe('MELHORANDO');
    expect(getTextContent(root.findByProps({ testID: 'sync-status-badge' }))).toBe('PENDING (1)');
  });

  it('renderiza o Quadrante 4 em modo ENDURANCE e exige Press & Hold de 1,5s no botão de PIT STOP', () => {
    vi.useFakeTimers();
    try {
      const { config, snapshot, lastTimestamp } = createSimulatedSnapshot('ENDURANCE');
      const onPitStopAction = vi.fn();

      let renderer!: TestRenderer.ReactTestRenderer;
      act(() => {
        renderer = TestRenderer.create(
          <DashboardView
            trackConfig={config}
            snapshot={snapshot}
            currentTimestampMs={lastTimestamp}
            messages={[]}
            gpsStatus={{
              frequencyHz: 2,
              accuracyMeters: 1.4,
              isSimulated: true,
              errorMessage: null,
            }}
            syncStats={{ total: 3, pending: 0, synced: 3, failed: 0 }}
            currentSpeedMps={18}
            maxLapSpeedMps={22}
            onPitStopAction={onPitStopAction}
            onAcknowledgeMessage={() => {}}
            onExitSession={() => {}}
          />,
        );
      });

      const root = renderer.root;

      // Quadrante 4 exibe modo Endurance e NÃO exibe bloco de velocidade Sprint
      expect(root.findByProps({ testID: 'endurance-quadrant-content' })).toBeDefined();
      expect(root.findAllByProps({ testID: 'sprint-quadrant-content' })).toHaveLength(0);

      expect(getTextContent(root.findByProps({ testID: 'endurance-driver-label' }))).toContain(
        'STINT #1',
      );
      expect(getTextContent(root.findByProps({ testID: 'endurance-driver-label' }))).toContain(
        'SAMUEL',
      );
      expect(getTextContent(root.findByProps({ testID: 'sync-status-badge' }))).toBe('SYNCED');

      const pitButton = root.find(
        (node) =>
          node.props.testID === 'pit-stop-action-button' &&
          typeof node.props.onPressIn === 'function',
      );

      // 1) Toque acidental curto (500 ms < 1500 ms) NÃO deve acionar troca de piloto
      act(() => {
        (pitButton.props.onPressIn as () => void)();
        vi.advanceTimersByTime(500);
        (pitButton.props.onPressOut as () => void)();
      });
      expect(onPitStopAction).not.toHaveBeenCalled();

      // 2) Segurar continuamente por 1500 ms DEVE confirmar e disparar o Pit Stop
      act(() => {
        (pitButton.props.onPressIn as () => void)();
        vi.advanceTimersByTime(1_500);
      });
      expect(onPitStopAction).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('alterna entre tema Noturno (#09090B) e Modo Sol Forte / Alto Contraste (#F4F4F5)', () => {
    const { config, snapshot, lastTimestamp } = createSimulatedSnapshot('PRACTICE_SPRINT');
    const onToggleTheme = vi.fn();

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <DashboardView
          trackConfig={config}
          snapshot={snapshot}
          currentTimestampMs={lastTimestamp}
          messages={[]}
          gpsStatus={{ frequencyHz: 5, accuracyMeters: 1.4, isSimulated: true, errorMessage: null }}
          syncStats={{ total: 2, pending: 0, synced: 2, failed: 0 }}
          currentSpeedMps={20}
          maxLapSpeedMps={22}
          themeMode="dark"
          onToggleTheme={onToggleTheme}
          onPitStopAction={() => {}}
          onAcknowledgeMessage={() => {}}
          onExitSession={() => {}}
        />,
      );
    });

    const darkStyle = renderer.root.findByProps({ testID: 'dashboard-root' }).props.style as Array<{
      backgroundColor?: string;
    }>;
    expect(darkStyle.some((s) => s?.backgroundColor === '#09090B')).toBe(true);

    // Aciona botão de alternância de tema
    const themeToggle = renderer.root.findByProps({ testID: 'dashboard-theme-toggle' });
    act(() => {
      (themeToggle.props.onPress as () => void)();
    });
    expect(onToggleTheme).toHaveBeenCalledTimes(1);

    // Renderiza em modo Sol Forte (#F4F4F5 com texto preto #09090B)
    act(() => {
      renderer.update(
        <DashboardView
          trackConfig={config}
          snapshot={snapshot}
          currentTimestampMs={lastTimestamp}
          messages={[]}
          gpsStatus={{ frequencyHz: 5, accuracyMeters: 1.4, isSimulated: true, errorMessage: null }}
          syncStats={{ total: 2, pending: 0, synced: 2, failed: 0 }}
          currentSpeedMps={20}
          maxLapSpeedMps={22}
          themeMode="sunlight"
          onToggleTheme={onToggleTheme}
          onPitStopAction={() => {}}
          onAcknowledgeMessage={() => {}}
          onExitSession={() => {}}
        />,
      );
    });

    const sunStyle = renderer.root.findByProps({ testID: 'dashboard-root' }).props.style as Array<{
      backgroundColor?: string;
    }>;
    expect(sunStyle.some((s) => s?.backgroundColor === '#F4F4F5')).toBe(true);

    const timerStyle = renderer.root.findByProps({ testID: 'live-lap-timer' }).props.style as Array<{
      color?: string;
    }>;
    expect(timerStyle.some((s) => s?.color === '#09090B')).toBe(true);
  });

  it('exibe o banner PitMessageOverlay até t + 6999 ms e o oculta automaticamente em t + 7000 ms', () => {
    const { config, snapshot } = createSimulatedSnapshot('ENDURANCE');
    const createdAtMs = 200_000;
    const urgentMessage = createPitMessage({
      id: 'msg-box-1',
      sessionId: snapshot.sessionId,
      preset: 'BOX_THIS_LAP',
      priority: 'URGENT',
      senderName: 'Muro RBC',
      createdAtMs,
    });

    const onAck = vi.fn();

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <DashboardView
          trackConfig={config}
          snapshot={snapshot}
          currentTimestampMs={createdAtMs + 6_999}
          messages={[urgentMessage]}
          gpsStatus={{ frequencyHz: 5, accuracyMeters: 1.2, isSimulated: false, errorMessage: null }}
          syncStats={{ total: 1, pending: 0, synced: 1, failed: 0 }}
          currentSpeedMps={19}
          maxLapSpeedMps={22}
          onPitStopAction={() => {}}
          onAcknowledgeMessage={onAck}
          onExitSession={() => {}}
        />,
      );
    });

    // Em t + 6999 ms o banner AINDA está visível com texto BOX THIS LAP e 1s restante
    expect(renderer.root.findByProps({ testID: 'pit-message-overlay' })).toBeDefined();
    expect(getTextContent(renderer.root.findByProps({ testID: 'pit-message-text' }))).toBe(
      'BOX THIS LAP',
    );
    expect(getTextContent(renderer.root.findByProps({ testID: 'pit-message-countdown' }))).toBe(
      '1s',
    );

    // Atualiza relógio exatamente para t + 7000 ms -> banner desaparece automaticamente!
    act(() => {
      renderer.update(
        <DashboardView
          trackConfig={config}
          snapshot={snapshot}
          currentTimestampMs={createdAtMs + 7_000}
          messages={[urgentMessage]}
          gpsStatus={{ frequencyHz: 5, accuracyMeters: 1.2, isSimulated: false, errorMessage: null }}
          syncStats={{ total: 1, pending: 0, synced: 1, failed: 0 }}
          currentSpeedMps={19}
          maxLapSpeedMps={22}
          onPitStopAction={() => {}}
          onAcknowledgeMessage={onAck}
          onExitSession={() => {}}
        />,
      );
    });

    expect(renderer.root.findAllByProps({ testID: 'pit-message-overlay' })).toHaveLength(0);
  });
});
