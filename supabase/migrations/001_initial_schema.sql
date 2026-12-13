-- ============================================================================
-- KartLink Racing — Migration 001: Initial Schema (PostgreSQL / Supabase)
-- ============================================================================
-- Projetado para o plano gratuito do Supabase (PostgreSQL + Realtime),
-- suportando:
--   - Múltiplos kartódromos e variantes de traçado (ex.: RBC Racing)
--   - Sentidos CLOCKWISE e COUNTER_CLOCKWISE sem duplicação de coordenadas
--   - Sessões PRACTICE_SPRINT e ENDURANCE pareadas por código curto
--   - Gestão de Stints, Voltas com 2 setores (S1/S2) e flags de pit stop
--   - Mensagens temporárias Pit Wall <-> Piloto (banner de 7 segundos)
--   - Sincronização offline-first idempotente via `client_event_id` (UUID UNIQUE)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tipos enumerados de domínio
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'track_direction_enum') THEN
    CREATE TYPE public.track_direction_enum AS ENUM ('CLOCKWISE', 'COUNTER_CLOCKWISE');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'session_mode_enum') THEN
    CREATE TYPE public.session_mode_enum AS ENUM ('PRACTICE_SPRINT', 'ENDURANCE');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'session_status_enum') THEN
    CREATE TYPE public.session_status_enum AS ENUM ('IDLE', 'RUNNING', 'IN_PIT', 'FINISHED');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'pit_message_preset_enum') THEN
    CREATE TYPE public.pit_message_preset_enum AS ENUM (
      'BOX_THIS_LAP',
      'PUSH_NOW',
      'SAVE_FUEL',
      'GAP_INFO',
      'TRAFFIC',
      'CUSTOM_TEXT'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'pit_message_priority_enum') THEN
    CREATE TYPE public.pit_message_priority_enum AS ENUM ('NORMAL', 'URGENT');
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Kartódromos (`tracks`) e Variantes de Traçado (`track_variants`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'Brasil',
  default_origin_lat DOUBLE PRECISION NOT NULL CHECK (default_origin_lat BETWEEN -90 AND 90),
  default_origin_lon DOUBLE PRECISION NOT NULL CHECK (default_origin_lon BETWEEN -180 AND 180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.track_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  layout_code TEXT NOT NULL,
  base_direction public.track_direction_enum NOT NULL DEFAULT 'CLOCKWISE',
  origin_lat DOUBLE PRECISION NOT NULL CHECK (origin_lat BETWEEN -90 AND 90),
  origin_lon DOUBLE PRECISION NOT NULL CHECK (origin_lon BETWEEN -180 AND 180),
  -- Pórticos calibrados (center, headingDeg, halfWidthMeters, p1, p2, validDirection)
  finish_line_json JSONB NOT NULL,
  sector1_split_json JSONB NOT NULL,
  bounding_box_json JSONB NOT NULL,
  gate_tolerance_meters DOUBLE PRECISION NOT NULL DEFAULT 3 CHECK (gate_tolerance_meters >= 0),
  min_sector_time_ms INTEGER NOT NULL DEFAULT 8000 CHECK (min_sector_time_ms > 0),
  min_lap_time_ms INTEGER NOT NULL DEFAULT 25000 CHECK (min_lap_time_ms > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (track_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_track_variants_track_id ON public.track_variants(track_id);

-- ----------------------------------------------------------------------------
-- 3. Sessões (`sessions`) — Pareamento Pit Wall <-> Piloto por código curto
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pairing_code TEXT NOT NULL UNIQUE CHECK (char_length(pairing_code) BETWEEN 4 AND 16),
  track_variant_id UUID NOT NULL REFERENCES public.track_variants(id) ON DELETE RESTRICT,
  direction public.track_direction_enum NOT NULL DEFAULT 'CLOCKWISE',
  mode public.session_mode_enum NOT NULL DEFAULT 'PRACTICE_SPRINT',
  status public.session_status_enum NOT NULL DEFAULT 'IDLE',
  team_name TEXT,
  target_race_duration_ms BIGINT CHECK (target_race_duration_ms IS NULL OR target_race_duration_ms > 0),
  target_stint_duration_ms BIGINT CHECK (target_stint_duration_ms IS NULL OR target_stint_duration_ms > 0),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_pairing_code ON public.sessions(pairing_code);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON public.sessions(status);

-- ----------------------------------------------------------------------------
-- 4. Stints de Endurance (`stints`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  stint_number INTEGER NOT NULL CHECK (stint_number >= 1),
  driver_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  driver_code TEXT,
  started_at_ms BIGINT NOT NULL,
  ended_at_ms BIGINT CHECK (ended_at_ms IS NULL OR ended_at_ms >= started_at_ms),
  target_duration_ms BIGINT CHECK (target_duration_ms IS NULL OR target_duration_ms > 0),
  pit_stop_duration_ms BIGINT CHECK (pit_stop_duration_ms IS NULL OR pit_stop_duration_ms >= 0),
  -- Chave de idempotência para sincronização offline-first (OutboxQueue)
  client_event_id UUID UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, stint_number)
);

CREATE INDEX IF NOT EXISTS idx_stints_session_id ON public.stints(session_id, stint_number);

-- ----------------------------------------------------------------------------
-- 5. Voltas Cronometradas (`laps`) — 2 Setores (S1 / S2) e flags de Pit Stop
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.laps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  stint_id UUID REFERENCES public.stints(id) ON DELETE SET NULL,
  lap_number INTEGER NOT NULL CHECK (lap_number >= 1),
  driver_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  start_timestamp_ms BIGINT NOT NULL,
  end_timestamp_ms BIGINT NOT NULL CHECK (end_timestamp_ms > start_timestamp_ms),
  s1_ms DOUBLE PRECISION CHECK (s1_ms IS NULL OR s1_ms > 0),
  s2_ms DOUBLE PRECISION CHECK (s2_ms IS NULL OR s2_ms > 0),
  lap_time_ms DOUBLE PRECISION NOT NULL CHECK (lap_time_ms > 0),
  delta_to_best_ms DOUBLE PRECISION,
  is_valid BOOLEAN NOT NULL DEFAULT TRUE,
  is_pit_lap BOOLEAN NOT NULL DEFAULT FALSE,
  is_in_lap BOOLEAN NOT NULL DEFAULT FALSE,
  is_out_lap BOOLEAN NOT NULL DEFAULT FALSE,
  -- Chave de idempotência para evitar voltas duplicadas em reconexões 4G/5G
  client_event_id UUID UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, lap_number)
);

CREATE INDEX IF NOT EXISTS idx_laps_session_lap_number ON public.laps(session_id, lap_number);
CREATE INDEX IF NOT EXISTS idx_laps_session_valid_pace ON public.laps(session_id, is_valid, is_pit_lap);

-- ----------------------------------------------------------------------------
-- 6. Mensagens Pit Wall <-> Piloto (`pit_messages`) — Janela de 7 segundos
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pit_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  preset public.pit_message_preset_enum NOT NULL,
  message_text TEXT NOT NULL CHECK (char_length(trim(message_text)) > 0),
  priority public.pit_message_priority_enum NOT NULL DEFAULT 'NORMAL',
  sender_name TEXT,
  created_at_ms BIGINT NOT NULL,
  expires_at_ms BIGINT NOT NULL CHECK (expires_at_ms > created_at_ms),
  acknowledged_at_ms BIGINT CHECK (acknowledged_at_ms IS NULL OR acknowledged_at_ms >= created_at_ms),
  client_event_id UUID UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pit_messages_session_created
  ON public.pit_messages(session_id, created_at_ms DESC);

-- ----------------------------------------------------------------------------
-- 7. Supabase Realtime (descomente no SQL Editor do Supabase ao subir a Fase 5)
-- ----------------------------------------------------------------------------
-- ALTER PUBLICATION supabase_realtime ADD TABLE
--   public.sessions,
--   public.stints,
--   public.laps,
--   public.pit_messages;

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (RLS) — Habilitado em todas as tabelas
-- ----------------------------------------------------------------------------
ALTER TABLE public.tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.track_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pit_messages ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- Políticas básicas de desenvolvimento (DESCOMENTE em ambiente local/dev).
-- Em produção (Fase 5), substitua por políticas baseadas em `auth.uid()` e/ou
-- token de sessão pareado por `pairing_code` para isolar equipes.
-- ============================================================================
--
-- -- Leitura pública do catálogo de pistas e traçados:
-- CREATE POLICY "dev_tracks_read" ON public.tracks
--   FOR SELECT USING (true);
-- CREATE POLICY "dev_track_variants_read" ON public.track_variants
--   FOR SELECT USING (true);
--
-- -- Acesso de desenvolvimento para sessões, stints, voltas e mensagens:
-- CREATE POLICY "dev_sessions_all" ON public.sessions
--   FOR ALL USING (true) WITH CHECK (true);
-- CREATE POLICY "dev_stints_all" ON public.stints
--   FOR ALL USING (true) WITH CHECK (true);
-- CREATE POLICY "dev_laps_all" ON public.laps
--   FOR ALL USING (true) WITH CHECK (true);
-- CREATE POLICY "dev_pit_messages_all" ON public.pit_messages
--   FOR ALL USING (true) WITH CHECK (true);
