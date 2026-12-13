import React, { useEffect, useRef, useState } from 'react';
import { EnduranceControlPanel } from './components/EnduranceControlPanel';
import { KpiCardsRow } from './components/KpiCardsRow';
import { LapHistoryPanel } from './components/LapHistoryPanel';
import { PitRadioSender } from './components/PitRadioSender';
import { SessionConnectBar } from './components/SessionConnectBar';
import { LocalSimulatorAdapter } from './services/local-simulator-adapter';
import type { PitWallDataAdapter, PitWallState } from './services/pitwall-data-service';
import {
  SupabaseRealtimeAdapter,
  hasSupabaseEnvConfig,
} from './services/supabase-realtime-adapter';

export interface PitWallAppProps {
  /** Injeção opcional de adaptador para testes determinísticos ou integrações customizadas. */
  readonly adapter?: PitWallDataAdapter;
}

export const App: React.FC<PitWallAppProps> = ({ adapter: injectedAdapter }) => {
  const adapterRef = useRef<PitWallDataAdapter | null>(injectedAdapter ?? null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  if (adapterRef.current === null) {
    adapterRef.current = new LocalSimulatorAdapter({
      pairingCode: 'RBC-402',
      initialMode: 'ENDURANCE',
    });
  }

  const [state, setState] = useState<PitWallState>(() => adapterRef.current!.getState());

  useEffect(() => {
    const activeAdapter = adapterRef.current!;
    unsubscribeRef.current = activeAdapter.subscribe((nextState) => {
      setState(nextState);
    });

    // Inicia automaticamente o simulador local quando não houver adaptador externo injetado
    if (!injectedAdapter && activeAdapter.kind === 'local-simulator') {
      void activeAdapter.connect({ pairingCode: activeAdapter.getState().pairingCode });
    }

    return () => {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      activeAdapter.disconnect();
    };
  }, [injectedAdapter]);

  const switchAdapter = async (nextAdapter: PitWallDataAdapter, pairingCode: string) => {
    unsubscribeRef.current?.();
    adapterRef.current?.disconnect();
    adapterRef.current = nextAdapter;
    unsubscribeRef.current = nextAdapter.subscribe((nextState) => setState(nextState));
    setState(nextAdapter.getState());
    await nextAdapter.connect({
      pairingCode,
      mode: state.mode,
      variant: state.variant,
      direction: state.direction,
      targetStintMinutes: state.targetStintMinutes,
    });
  };

  const handleCreateNewSession = () => {
    if (hasSupabaseEnvConfig()) {
      const supaAdapter = new SupabaseRealtimeAdapter(
        import.meta.env.VITE_SUPABASE_URL as string,
        import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      );
      unsubscribeRef.current?.();
      adapterRef.current?.disconnect();
      adapterRef.current = supaAdapter;
      unsubscribeRef.current = supaAdapter.subscribe((nextState) => setState(nextState));
      setState(supaAdapter.getState());
      void supaAdapter.createSession({
        mode: state.mode,
        variant: state.variant,
        direction: state.direction,
        targetStintMinutes: state.targetStintMinutes,
      });
      return;
    }

    void adapterRef.current?.createSession({
      mode: state.mode,
      variant: state.variant,
      direction: state.direction,
      targetStintMinutes: state.targetStintMinutes,
    });
  };

  const handleConnectByCode = (code: string) => {
    if (hasSupabaseEnvConfig()) {
      const supaAdapter = new SupabaseRealtimeAdapter(
        import.meta.env.VITE_SUPABASE_URL as string,
        import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      );
      void switchAdapter(supaAdapter, code);
      return;
    }

    void adapterRef.current?.connect({
      pairingCode: code,
      mode: state.mode,
      variant: state.variant,
      direction: state.direction,
      targetStintMinutes: state.targetStintMinutes,
    });
  };

  const handleStartSimulated = () => {
    const simAdapter =
      adapterRef.current?.kind === 'local-simulator'
        ? adapterRef.current
        : new LocalSimulatorAdapter({
            pairingCode: state.pairingCode || 'RBC-402',
            initialMode: state.mode,
            initialVariant: state.variant,
            initialDirection: state.direction,
          });

    if (simAdapter !== adapterRef.current) {
      void switchAdapter(simAdapter, state.pairingCode || 'RBC-402');
    } else {
      void simAdapter.connect({
        pairingCode: state.pairingCode || 'RBC-402',
        mode: state.mode,
        variant: state.variant,
        direction: state.direction,
        targetStintMinutes: state.targetStintMinutes,
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-50">
      <SessionConnectBar
        pairingCode={state.pairingCode}
        connectionStatus={state.connectionStatus}
        mode={state.mode}
        variant={state.variant}
        direction={state.direction}
        elapsedSessionMs={state.snapshot.elapsedSessionMs}
        onCreateNewSession={handleCreateNewSession}
        onConnectByCode={handleConnectByCode}
        onStartSimulatedSession={handleStartSimulated}
        onChangeVariant={(variant) => adapterRef.current?.setTrackAndDirection(variant, state.direction)}
        onChangeDirection={(direction) =>
          adapterRef.current?.setTrackAndDirection(state.variant, direction)
        }
        onChangeMode={(mode) => adapterRef.current?.setMode(mode)}
      />

      <main className="mx-auto flex max-w-[1600px] flex-col gap-4 p-4">
        {state.errorMessage ? (
          <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-4 py-2.5 text-xs font-bold text-red-300">
            {state.errorMessage}
          </div>
        ) : null}

        {/* Bloco 1 — KPIs Superiores */}
        <KpiCardsRow snapshot={state.snapshot} />

        {/* Grade Principal Responsiva: Esquerda (Gráfico + Voltas) | Direita (Endurance + Rádio 7s) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 xl:col-span-8">
            <LapHistoryPanel
              laps={state.snapshot.laps}
              cleanLaps={state.snapshot.cleanLaps}
              pace={state.snapshot.pace}
              bestLapMs={state.snapshot.timing.bestLapMs}
              bestSector1Ms={state.snapshot.timing.bestSector1Ms}
              bestSector2Ms={state.snapshot.timing.bestSector2Ms}
              theoreticalBestLapMs={state.snapshot.timing.theoreticalBestLapMs}
            />
          </div>

          <div className="flex flex-col gap-4 lg:col-span-5 xl:col-span-4">
            <EnduranceControlPanel
              snapshot={state.snapshot}
              driverQueue={state.driverQueue}
              targetStintMinutes={state.targetStintMinutes}
              onUpdateTargetStintMinutes={(mins) =>
                adapterRef.current?.updateTargetStintMinutes(mins)
              }
              onManualPitEntry={() => void adapterRef.current?.triggerManualPitEntry()}
              onManualPitExit={(nextDriver) =>
                void adapterRef.current?.triggerManualPitExit(nextDriver)
              }
              onSwitchToEndurance={() => adapterRef.current?.setMode('ENDURANCE')}
            />

            <PitRadioSender
              messages={state.messages}
              currentTimestampMs={state.currentTimestampMs}
              onSendMessage={(input) => adapterRef.current?.sendPitMessage(input).then(() => {})}
            />
          </div>
        </div>
      </main>
    </div>
  );
};

export default App;
