-- Add nullable fields needed for criteria-based football predictions.
ALTER TABLE public.fd_predictions
  ADD COLUMN IF NOT EXISTS criteria_details jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS home_rest_days integer,
  ADD COLUMN IF NOT EXISTS away_rest_days integer,
  ADD COLUMN IF NOT EXISTS home_xg numeric,
  ADD COLUMN IF NOT EXISTS away_xg numeric,
  ADD COLUMN IF NOT EXISTS home_shots_on_target numeric,
  ADD COLUMN IF NOT EXISTS away_shots_on_target numeric,
  ADD COLUMN IF NOT EXISTS home_corners numeric,
  ADD COLUMN IF NOT EXISTS away_corners numeric,
  ADD COLUMN IF NOT EXISTS home_top_scorers_available boolean,
  ADD COLUMN IF NOT EXISTS away_top_scorers_available boolean,
  ADD COLUMN IF NOT EXISTS home_top_defenders_available boolean,
  ADD COLUMN IF NOT EXISTS away_top_defenders_available boolean,
  ADD COLUMN IF NOT EXISTS match_is_open_game boolean,
  ADD COLUMN IF NOT EXISTS home_has_motivation boolean,
  ADD COLUMN IF NOT EXISTS away_has_motivation boolean;
