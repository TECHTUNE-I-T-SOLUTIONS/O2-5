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

interface WinDrawResult {
  matchId: number
  predictedWinDraw: boolean
  predictedWinner: 'HOME' | 'AWAY'
  winDrawProb: number
  homeFormStrength: number
  awayFormStrength: number
  defensiveStrength: number
  homeRecordLast3: string
  awayRecordLast3: string
  criteriaMet: string[]
  confidenceScore: number
  analysisExplanation: string
}

const formStrength = (recent: Array<{ result: 'W' | 'D' | 'L' }>) => {
  const games = recent.slice(0, 5)
  if (!games.length) return 0
  const points = games.reduce((sum, game) => sum + (game.result === 'W' ? 3 : game.result === 'D' ? 1 : 0), 0)
  return Math.round((points / games.length / 3) * 100) / 10
}

export async function calculateWinDrawPredictions(matchId: number): Promise<WinDrawResult | null> {
  const context = await loadPredictionContext(matchId)
  if (!context) return null

  const p = context.probabilities
  const selectedHome = p.homeDouble >= p.awayDouble
  const winDrawProb = Math.round((selectedHome ? p.homeDouble : p.awayDouble) * 100)
  const concededAverage = (context.home.home.ga + context.away.away.ga) / 2
  const defensiveStrength = Math.max(0, Math.min(100, 100 - (concededAverage / context.league.home) * 100))

  return {
    matchId,
    predictedWinDraw: context.reliable && winDrawProb >= 60,
    predictedWinner: selectedHome ? 'HOME' : 'AWAY',
    winDrawProb,
    homeFormStrength: formStrength(context.home.recent),
    awayFormStrength: formStrength(context.away.recent),
    defensiveStrength,
    homeRecordLast3: context.home.recent.slice(0, 3).map(m => m.result).join('') || 'N/A',
    awayRecordLast3: context.away.recent.slice(0, 3).map(m => m.result).join('') || 'N/A',
    criteriaMet: context.dataFacts,
    confidenceScore: modelConfidence(context),
    analysisExplanation: marketExplanation(context, 'WIN_DRAW')
  }
}

export async function processAllWinDrawPredictions(
  targetDate?: Date,
  options: { force?: boolean } = {}
): Promise<PredictionRunSummary> {
  const { start, end, label } = generationWindow(targetDate)
  console.log(`[WIN-DRAW] Processing Win/Draw predictions for ${label}...`)

  const matches = await getScheduledMatches(start, end)
  if (matches.length === 0) {
    console.log(`[WIN-DRAW] No upcoming matches found for ${label}`)
    return { processed: 0, failed: 0, skipped: 0, matchCount: 0 }
  }

  const toUpdate = await getPredictionsNeedingUpdate(matches.map(m => Number(m.id)), 'WIN_DRAW', !!options.force)
  console.log(`[WIN-DRAW] Updating ${toUpdate.length}/${matches.length} Win/Draw predictions`)

  let processed = 0
  let failed = 0

  for (const match of matches) {
    if (!toUpdate.includes(Number(match.id))) continue
    try {
      const result = await calculateWinDrawPredictions(Number(match.id))
      if (!result) {
        failed++
        continue
      }

      const { error } = await supabase.from('fd_predictions').upsert({
        match_id: result.matchId,
        prediction_type: 'WIN_DRAW',
        predicted_win_draw: result.predictedWinDraw,
        predicted_winner: result.predictedWinner,
        win_draw_prob: result.winDrawProb,
        home_form_strength: result.homeFormStrength,
        away_form_strength: result.awayFormStrength,
        defensive_strength: result.defensiveStrength,
        home_record_last_3: result.homeRecordLast3,
        away_record_last_3: result.awayRecordLast3,
        criteria_met: result.criteriaMet,
        confidence_score: result.confidenceScore,
        analysis_explanation: result.analysisExplanation,
        ai_explanation: null,
        ai_enhanced_at: null,
        ai_model_used: MODEL_VERSION
      }, { onConflict: 'match_id,prediction_type' })

      if (error) {
        console.error(`[WIN-DRAW] Failed to save prediction for match ${match.id}:`, error.message)
        failed++
      } else {
        processed++
      }
    } catch (error) {
      console.error(`[WIN-DRAW] Failed to process match ${match.id}:`, error)
      failed++
    }
  }

  const skipped = matches.length - toUpdate.length
  console.log(`[WIN-DRAW] Completed for ${label}: ${processed} updated, ${failed} failed, ${skipped} unchanged`)
  return { processed, failed, skipped, matchCount: matches.length }
}
