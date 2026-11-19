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

interface GGResult {
  matchId: number
  predictedGG: boolean
  ggProb: number
  homeLast3Goals: number
  awayLast3Goals: number
  homeLast3Conceded: number
  awayLast3Conceded: number
  criteriaMet: string[]
  confidenceScore: number
  analysisExplanation: string
}

export async function calculateGGPredictions(matchId: number): Promise<GGResult | null> {
  const context = await loadPredictionContext(matchId)
  if (!context) return null

  const homeRecent = context.home.recent.slice(0, 3)
  const awayRecent = context.away.recent.slice(0, 3)

  return {
    matchId,
    predictedGG: context.reliable && context.probabilities.btts >= 0.5,
    ggProb: Math.round(context.probabilities.btts * 100),
    homeLast3Goals: homeRecent.reduce((sum, m) => sum + m.gf, 0),
    awayLast3Goals: awayRecent.reduce((sum, m) => sum + m.gf, 0),
    homeLast3Conceded: homeRecent.reduce((sum, m) => sum + m.ga, 0),
    awayLast3Conceded: awayRecent.reduce((sum, m) => sum + m.ga, 0),
    criteriaMet: context.dataFacts,
    confidenceScore: modelConfidence(context),
    analysisExplanation: marketExplanation(context, 'GG')
  }
}

export async function processAllGGPredictions(
  targetDate?: Date,
  options: { force?: boolean } = {}
): Promise<PredictionRunSummary> {
  const { start, end, label } = generationWindow(targetDate)
  console.log(`[GG] Processing Both Teams to Score predictions for ${label}...`)

  const matches = await getScheduledMatches(start, end)
  if (matches.length === 0) {
    console.log(`[GG] No upcoming matches found for ${label}`)
    return { processed: 0, failed: 0, skipped: 0, matchCount: 0 }
  }

  const toUpdate = await getPredictionsNeedingUpdate(matches.map(m => Number(m.id)), 'GG', !!options.force)
  console.log(`[GG] Updating ${toUpdate.length}/${matches.length} BTTS predictions`)

  let processed = 0
  let failed = 0

  for (const match of matches) {
    if (!toUpdate.includes(Number(match.id))) continue
    try {
      const result = await calculateGGPredictions(Number(match.id))
      if (!result) {
        failed++
        continue
      }

      const { error } = await supabase.from('fd_predictions').upsert({
        match_id: result.matchId,
        prediction_type: 'GG',
        predicted_gg: result.predictedGG,
        gg_prob: result.ggProb,
        home_last_3_goals: result.homeLast3Goals,
        away_last_3_goals: result.awayLast3Goals,
        home_last_3_conceded: result.homeLast3Conceded,
        away_last_3_conceded: result.awayLast3Conceded,
        top_scorers_available: null,
        best_assist_available: null,
        criteria_met: result.criteriaMet,
        confidence_score: result.confidenceScore,
        analysis_explanation: result.analysisExplanation,
        ai_explanation: null,
        ai_enhanced_at: null,
        ai_model_used: MODEL_VERSION
      }, { onConflict: 'match_id,prediction_type' })

      if (error) {
        console.error(`[GG] Failed to save prediction for match ${match.id}:`, error.message)
        failed++
      } else {
        processed++
      }
    } catch (error) {
      console.error(`[GG] Failed to process match ${match.id}:`, error)
      failed++
    }
  }

  const skipped = matches.length - toUpdate.length
  console.log(`[GG] Completed for ${label}: ${processed} updated, ${failed} failed, ${skipped} unchanged`)
  return { processed, failed, skipped, matchCount: matches.length }
}
