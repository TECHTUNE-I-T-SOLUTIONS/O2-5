import { createClient } from '@supabase/supabase-js'
import {
  MODEL_VERSION,
  generationWindow,
  getPredictionsNeedingUpdate,
  getScheduledMatches,
  loadPredictionContext,
  marketExplanation,
  modelConfidence,
  type PredictionRunSummary
} from './prediction-model'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

interface PredictionResult {
  matchId: number
  avgHomeGoals: number
  avgAwayGoals: number
  h2hAvgGoals: number
  over25Prob: number
  under25Prob: number
  predictedOver25: boolean
  homeCleanSheetPct: number
  homeScoringPct: number
  homeLast3Goals: number
  awayLast3Goals: number
  homeLast3Conceded: number
  awayLast3Conceded: number
  homeFormStrength: number
  awayFormStrength: number
  defensiveStrength: number
  criteriaMet: string[]
  confidenceScore: number
  analysisExplanation: string
}

const average = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
const formStrength = (recent: Array<{ result: 'W' | 'D' | 'L' }>) => {
  const games = recent.slice(0, 5)
  if (!games.length) return 0
  const points = games.reduce((sum, game) => sum + (game.result === 'W' ? 3 : game.result === 'D' ? 1 : 0), 0)
  return Math.round((points / games.length / 3) * 100) / 10
}

export async function calculateMatchPredictions(matchId: number): Promise<PredictionResult | null> {
  const context = await loadPredictionContext(matchId)
  if (!context) return null

  const p = context.probabilities
  const h2hGoals = average(context.h2h.slice(0, 5).map(m => m.score_fulltime_home! + m.score_fulltime_away!))
  const homeRecent = context.home.recent.slice(0, 3)
  const awayRecent = context.away.recent.slice(0, 3)
  const concededAverage = (context.home.home.ga + context.away.away.ga) / 2
  const defensiveStrength = Math.max(0, Math.min(100, 100 - (concededAverage / context.league.home) * 100))

  return {
    matchId,
    avgHomeGoals: context.expectedHomeGoals,
    avgAwayGoals: context.expectedAwayGoals,
    h2hAvgGoals: h2hGoals,
    over25Prob: Math.round(p.over25 * 100),
    under25Prob: Math.round(p.under25 * 100),
    predictedOver25: context.reliable && p.over25 >= 0.5,
    homeCleanSheetPct: context.home.home.games
      ? (context.home.home.cleanSheets / context.home.home.games) * 100
      : 0,
    homeScoringPct: context.home.home.games
      ? (context.home.home.scoringGames / context.home.home.games) * 100
      : 0,
    homeLast3Goals: homeRecent.reduce((sum, m) => sum + m.gf, 0),
    awayLast3Goals: awayRecent.reduce((sum, m) => sum + m.gf, 0),
    homeLast3Conceded: homeRecent.reduce((sum, m) => sum + m.ga, 0),
    awayLast3Conceded: awayRecent.reduce((sum, m) => sum + m.ga, 0),
    homeFormStrength: formStrength(context.home.recent),
    awayFormStrength: formStrength(context.away.recent),
    defensiveStrength,
    criteriaMet: context.dataFacts,
    confidenceScore: modelConfidence(context),
    analysisExplanation: marketExplanation(context, 'OVER_2_5')
  }
}

export async function processAllUpcomingPredictions(
  targetDate?: Date,
  options: { force?: boolean } = {}
): Promise<PredictionRunSummary> {
  const { start, end, label } = generationWindow(targetDate)
  console.log(`[ALGO] Processing Over/Under 2.5 predictions for ${label}...`)

  const matches = await getScheduledMatches(start, end)
  if (matches.length === 0) {
    console.log(`[ALGO] No upcoming matches found for ${label}`)
    return { processed: 0, failed: 0, skipped: 0, matchCount: 0 }
  }

  const toUpdate = await getPredictionsNeedingUpdate(matches.map(m => Number(m.id)), 'OVER_2_5', !!options.force)
  console.log(`[ALGO] Updating ${toUpdate.length}/${matches.length} Over 2.5 predictions`)

  let processed = 0
  let failed = 0

  for (const match of matches) {
    if (!toUpdate.includes(Number(match.id))) continue
    try {
      const result = await calculateMatchPredictions(Number(match.id))
      if (!result) {
        failed++
        continue
      }

      const { error } = await supabase.from('fd_predictions').upsert({
        match_id: result.matchId,
        prediction_type: 'OVER_2_5',
        avg_home_goals: result.avgHomeGoals,
        avg_away_goals: result.avgAwayGoals,
        h2h_avg_goals: result.h2hAvgGoals,
        over_2_5_prob: result.over25Prob,
        under_2_5_prob: result.under25Prob,
        predicted_over_2_5: result.predictedOver25,
        home_clean_sheet_pct: result.homeCleanSheetPct,
        home_scoring_pct: result.homeScoringPct,
        home_last_3_goals: result.homeLast3Goals,
        away_last_3_goals: result.awayLast3Goals,
        home_last_3_conceded: result.homeLast3Conceded,
        away_last_3_conceded: result.awayLast3Conceded,
        home_form_strength: result.homeFormStrength,
        away_form_strength: result.awayFormStrength,
        defensive_strength: result.defensiveStrength,
        criteria_met: result.criteriaMet,
        confidence_score: result.confidenceScore,
        analysis_explanation: result.analysisExplanation,
        ai_explanation: null,
        ai_enhanced_at: null,
        ai_model_used: MODEL_VERSION
      }, { onConflict: 'match_id,prediction_type' })

      if (error) {
        console.error(`[ALGO] Failed to save Over 2.5 prediction for match ${match.id}:`, error.message)
        failed++
      } else {
        processed++
      }
    } catch (error) {
      console.error(`[ALGO] Failed to process match ${match.id}:`, error)
      failed++
    }
  }

  const skipped = matches.length - toUpdate.length
  console.log(`[ALGO] Completed for ${label}: ${processed} updated, ${failed} failed, ${skipped} unchanged`)
  return { processed, failed, skipped, matchCount: matches.length }
}
