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
import { evaluateWinDrawCriteria, type WinDrawCriteria } from './market-criteria'
import { normalizeTeamName } from './flashscore-mapping'
import { computeDerivedStats } from './derived-stats'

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
  leaguePositionHome: number | null
  leaguePositionAway: number | null
  criteriaMet: string[]
  criteriaDetails: WinDrawCriteria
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
  const derived = await computeDerivedStats(context.homeTeamId, context.awayTeamId, context.competitionId)

  const homeRecent = context.home.recent
  const awayRecent = context.away.recent
  const homeHomeRecent = homeRecent.filter(m => m.home)
  const awayAwayRecent = awayRecent.filter(m => !m.home)
  const h2hHomeRecent = context.h2h.filter(m => m.home_team_id === context.homeTeamId).slice(0, 2)
  const h2hRecent = context.h2h.slice(0, 3)

  const average = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null

  const criteria: WinDrawCriteria = {
    homeWinRateAtLeast80: context.home.home.games > 0 ? (context.home.home.wins / context.home.home.games >= 0.8) : null,
    homeStrongDefenseLast5: homeRecent.length >= 5 ? homeRecent.slice(0, 5).every(m => m.ga <= 1) : null,
    homeLowConcedeLast4: homeRecent.length >= 4 ? homeRecent.slice(0, 4).every(m => m.ga <= 1) : null,
    homeTop2ScorersAvailable: context.sofa.homeLineup.size > 0 && context.sofa.homeTop2Scorers.length
      ? context.sofa.homeTop2Scorers.every(id => context.sofa.homeLineup.has(id))
      : context.sofa.homeTop2ScorerNames.length && context.flash.availableNames.size > 0
        ? context.sofa.homeTop2ScorerNames.every(name => context.flash.availableNames.has(normalizeTeamName(name)) && !context.flash.missingNames.has(normalizeTeamName(name)))
        : null,
    homeTop3DefendersAvailable: context.sofa.homeLineup.size > 0 && context.sofa.homeTopDefenders.length
      ? context.sofa.homeTopDefenders.every(id => context.sofa.homeLineup.has(id))
      : context.sofa.homeTopDefenderNames.length && context.flash.availableNames.size > 0
        ? context.sofa.homeTopDefenderNames.every(name => context.flash.availableNames.has(normalizeTeamName(name)) && !context.flash.missingNames.has(normalizeTeamName(name)))
        : null,
    homeWon3OfLast4Home: homeHomeRecent.length >= 3 ? homeHomeRecent.slice(0, 4).filter(m => m.result === 'W').length >= 3 : null,
    awayPoorForm: formStrength(awayRecent) <= 4,
    awayWinRateBelow30: context.away.away.games > 0 ? (context.away.away.wins / context.away.away.games < 0.3) : null,
    awayLost2OfLast3Away: awayAwayRecent.length >= 2 ? awayAwayRecent.slice(0, 3).filter(m => m.result === 'L').length >= 2 : null,
    awayNotStrongAway: context.away.away.games > 0 ? (context.away.away.wins / context.away.away.games < 0.4) : null,
    homeNotLostH2HLast2: h2hHomeRecent.length ? h2hHomeRecent.every(m => {
      const homeGoals = m.home_team_id === context.homeTeamId ? m.score_fulltime_home! : m.score_fulltime_away!
      const awayGoals = m.home_team_id === context.homeTeamId ? m.score_fulltime_away! : m.score_fulltime_home!
      return homeGoals >= awayGoals
    }) : null,
    homeScoredAtLeast12PerHomeGameLast4: homeHomeRecent.length >= 3 ? (average(homeHomeRecent.slice(0, 4).map(m => m.gf))! >= 1.2) : null,
    awayTopScorerMissingOrOutOfForm: context.sofa.awayLineup.size > 0 && context.sofa.awayTopScorers.length
      ? !context.sofa.awayTopScorers.every(id => context.sofa.awayLineup.has(id))
      : context.sofa.awayTopScorerNames.length && context.flash.availableNames.size > 0
        ? !context.sofa.awayTopScorerNames.every(name => context.flash.availableNames.has(normalizeTeamName(name)) && !context.flash.missingNames.has(normalizeTeamName(name)))
        : null,
    awayConcedeAtLeast12PerAwayGameLast4: awayAwayRecent.length >= 3 ? (average(awayAwayRecent.slice(0, 4).map(m => m.ga))! >= 1.2) : null,
    awayNeverCleanSheetLast3Away: awayAwayRecent.length >= 2 ? awayAwayRecent.slice(0, 3).every(m => m.ga > 0) : null,
    homeHasMotivation: context.sofa.homeMotivation,
    homeRestDaysAtLeast3: context.homeRestDays === null ? null : context.homeRestDays >= 3
  }

  return {
    matchId,
    predictedWinDraw: context.reliable && (selectedHome ? evaluateWinDrawCriteria(criteria) : winDrawProb >= 60),
    predictedWinner: selectedHome ? 'HOME' : 'AWAY',
    winDrawProb,
    homeFormStrength: formStrength(context.home.recent),
    awayFormStrength: formStrength(context.away.recent),
    defensiveStrength,
    homeRecordLast3: context.home.recent.slice(0, 3).map(m => m.result).join('') || 'N/A',
    awayRecordLast3: context.away.recent.slice(0, 3).map(m => m.result).join('') || 'N/A',
    leaguePositionHome: derived.league_position_home,
    leaguePositionAway: derived.league_position_away,
    criteriaMet: context.dataFacts,
    criteriaDetails: criteria,
    confidenceScore: modelConfidence(context),
    analysisExplanation: `${context.dataFacts.join('. ')}. Criteria met: ${Object.entries(criteria).filter(([, value]) => value === true).map(([key]) => key).join(', ') || 'none'}.`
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
        league_position_home: result.leaguePositionHome,
        league_position_away: result.leaguePositionAway,
        criteria_met: result.criteriaMet,
        criteria_details: result.criteriaDetails,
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
