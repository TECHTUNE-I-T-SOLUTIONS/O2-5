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
import { evaluateOver25Criteria, type Over25Criteria } from './market-criteria'
import { normalizeTeamName } from './flashscore-mapping'
import { computeDerivedStats } from './derived-stats'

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
leaguePositionHome: number | null
leaguePositionAway: number | null
homeRecordLast3: string | null
awayRecordLast3: string | null
  criteriaMet: string[]
  criteriaDetails: Over25Criteria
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
const derived = await computeDerivedStats(context.homeTeamId, context.awayTeamId, context.competitionId)
  const homeRecent5 = context.home.recent.slice(0, 5)
  const awayRecent5 = context.away.recent.slice(0, 5)
  const homeRecent10 = context.home.recent.slice(0, 10)
  const awayRecent10 = context.away.recent.slice(0, 10)
  const h2hRecent3 = context.h2h.slice(0, 3)
  const h2hHomeRecent = context.h2h.filter(m => m.home_team_id === context.homeTeamId).slice(0, 1)

  const averageGoals = (matches: typeof homeRecent5) => matches.length ? matches.reduce((sum, m) => sum + m.gf, 0) / matches.length : null
  const averageConceded = (matches: typeof homeRecent5) => matches.length ? matches.reduce((sum, m) => sum + m.ga, 0) / matches.length : null
  const over25Rate = (matches: typeof homeRecent10) => matches.length ? matches.filter(m => m.gf + m.ga > 2.5).length / matches.length : null

  const criteria: Over25Criteria = {
    homeScoreIn4OfLast5: homeRecent5.length >= 4 ? homeRecent5.filter(m => m.gf > 0).length >= 4 : null,
    homeAvgGoalsPerGameLast5AtLeast18: averageGoals(homeRecent5) === null ? null : (averageGoals(homeRecent5)! >= 1.8),
    homeOver25RateAtLeast60: over25Rate(homeRecent10) === null ? null : (over25Rate(homeRecent10)! >= 0.6),
    homeTop2ScorersAvailable: context.sofa.homeLineup.size > 0 && context.sofa.homeTop2Scorers.length
      ? context.sofa.homeTop2Scorers.every(id => context.sofa.homeLineup.has(id))
      : context.sofa.homeTop2ScorerNames.length && context.flash.availableNames.size > 0
        ? context.sofa.homeTop2ScorerNames.every(name => context.flash.availableNames.has(normalizeTeamName(name)) && !context.flash.missingNames.has(normalizeTeamName(name)))
        : null,
    awayScoreIn4OfLast5: awayRecent5.length >= 4 ? awayRecent5.filter(m => m.gf > 0).length >= 4 : null,
    awayAvgGoalsPerGameLast5AtLeast13: averageGoals(awayRecent5) === null ? null : (averageGoals(awayRecent5)! >= 1.3),
    awayOver25RateAtLeast50: over25Rate(awayRecent10) === null ? null : (over25Rate(awayRecent10)! >= 0.5),
    awayTopScorerAvailable: context.sofa.awayLineup.size > 0 && context.sofa.awayTopScorers.length
      ? context.sofa.awayTopScorers.every(id => context.sofa.awayLineup.has(id))
      : context.sofa.awayTopScorerNames.length && context.flash.availableNames.size > 0
        ? context.sofa.awayTopScorerNames.every(name => context.flash.availableNames.has(normalizeTeamName(name)) && !context.flash.missingNames.has(normalizeTeamName(name)))
        : null,
    homeConcedeIn4OfLast5: homeRecent5.length >= 4 ? homeRecent5.filter(m => m.ga > 0).length >= 4 : null,
    awayConcedeIn4OfLast5: awayRecent5.length >= 4 ? awayRecent5.filter(m => m.ga > 0).length >= 4 : null,
    homeAvgConcededPerGameLast5AtLeast12: averageConceded(homeRecent5) === null ? null : (averageConceded(homeRecent5)! >= 1.2),
    awayAvgConcededPerGameLast5AtLeast14: averageConceded(awayRecent5) === null ? null : (averageConceded(awayRecent5)! >= 1.4),
    atLeastOneKeyDefenderMissing: context.sofa.homeLineup.size > 0 && context.sofa.awayLineup.size > 0 && context.sofa.homeTopDefenders.length && context.sofa.awayTopDefenders.length
      ? (context.sofa.homeTopDefenders.some(id => !context.sofa.homeLineup.has(id)) || context.sofa.awayTopDefenders.some(id => !context.sofa.awayLineup.has(id)))
      : null,
    h2hLast3AtLeast2Over25: h2hRecent3.length >= 2 ? h2hRecent3.filter(m => m.score_fulltime_home! + m.score_fulltime_away! > 2.5).length >= 2 : null,
    lastH2hStadiumOver25: h2hHomeRecent.length ? (h2hHomeRecent[0].score_fulltime_home! + h2hHomeRecent[0].score_fulltime_away! > 2.5) : null,
    matchOpenNotFinalNotDerbyNotRelegation: context.sofa.matchIsOpenGame === null && context.sofa.isDerby === null
      ? null
      : (context.sofa.matchIsOpenGame === true && context.sofa.isDerby !== true),
    bothTeamsMotivation: context.sofa.homeMotivation === null || context.sofa.awayMotivation === null
      ? null
      : (context.sofa.homeMotivation && context.sofa.awayMotivation),
    homeAwayXGAverageAtLeast28: (context.sofa.homeXG ?? context.flash.homeXG) === null || (context.sofa.awayXG ?? context.flash.awayXG) === null
      ? null
      : ((context.sofa.homeXG ?? context.flash.homeXG)! + (context.sofa.awayXG ?? context.flash.awayXG)! >= 2.8),
    combinedShotsAtLeast8PerGame: (context.sofa.homeShotsOnTarget ?? context.flash.homeShotsOnTarget) === null || (context.sofa.awayShotsOnTarget ?? context.flash.awayShotsOnTarget) === null
      ? null
      : ((context.sofa.homeShotsOnTarget ?? context.flash.homeShotsOnTarget)! + (context.sofa.awayShotsOnTarget ?? context.flash.awayShotsOnTarget)! >= 8),
    combinedCornersAtLeast8PerGame: (context.sofa.homeCorners ?? context.flash.homeCorners) === null || (context.sofa.awayCorners ?? context.flash.awayCorners) === null
      ? null
      : ((context.sofa.homeCorners ?? context.flash.homeCorners)! + (context.sofa.awayCorners ?? context.flash.awayCorners)! >= 8),
    homeScoreIn80AndConcedeIn70: homeRecent10.length >= 8 ? (homeRecent10.filter(m => m.gf > 0).length / homeRecent10.length >= 0.8 && homeRecent10.filter(m => m.ga > 0).length / homeRecent10.length >= 0.7) : null,
    awayScoreIn70AndConcede70: awayRecent10.length >= 7 ? (awayRecent10.filter(m => m.gf > 0).length / awayRecent10.length >= 0.7 && awayRecent10.filter(m => m.ga > 0).length / awayRecent10.length >= 0.7) : null,
    h2hLast3BothTeamsScoreAtLeast2: h2hRecent3.length >= 2 ? h2hRecent3.filter(m => m.score_fulltime_home! > 0 && m.score_fulltime_away! > 0).length >= 2 : null
  }

  const concededAverage = (context.home.home.ga + context.away.away.ga) / 2
  const defensiveStrength = Math.max(0, Math.min(100, 100 - (concededAverage / context.league.home) * 100))

  return {
    matchId,
    avgHomeGoals: context.expectedHomeGoals,
    avgAwayGoals: context.expectedAwayGoals,
    h2hAvgGoals: h2hGoals,
    over25Prob: Math.round(p.over25 * 100),
    under25Prob: Math.round(p.under25 * 100),
    predictedOver25: context.reliable && evaluateOver25Criteria(criteria),
    homeCleanSheetPct: context.home.home.games
      ? (context.home.home.cleanSheets / context.home.home.games) * 100
      : 0,
    homeScoringPct: context.home.home.games
      ? (context.home.home.scoringGames / context.home.home.games) * 100
      : 0,
    homeLast3Goals: homeRecent5.reduce((sum, m) => sum + m.gf, 0),
    awayLast3Goals: awayRecent5.reduce((sum, m) => sum + m.gf, 0),
    homeLast3Conceded: homeRecent5.reduce((sum, m) => sum + m.ga, 0),
    awayLast3Conceded: awayRecent5.reduce((sum, m) => sum + m.ga, 0),
    homeFormStrength: formStrength(context.home.recent),
    awayFormStrength: formStrength(context.away.recent),
    defensiveStrength,
    leaguePositionHome: derived.league_position_home,
    leaguePositionAway: derived.league_position_away,
    homeRecordLast3: derived.home_record_last_3,
    awayRecordLast3: derived.away_record_last_3,
    criteriaMet: context.dataFacts,
    criteriaDetails: criteria,
    confidenceScore: modelConfidence(context),
    analysisExplanation: `${context.dataFacts.join('. ')}. Criteria met: ${Object.entries(criteria).filter(([, value]) => value === true).map(([key]) => key).join(', ') || 'none'}.`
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
        league_position_home: result.leaguePositionHome,
        league_position_away: result.leaguePositionAway,
        home_record_last_3: result.homeRecordLast3,
        away_record_last_3: result.awayRecordLast3,
        criteria_met: result.criteriaMet,
        criteria_details: result.criteriaDetails,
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
