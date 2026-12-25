/**
 * Market criteria definitions.
 *
 * Each criterion is true, false, or null when the required data is not
 * available. Predictions are only made when every known criterion is true.
 */

export interface WinDrawCriteria {
  homeWinRateAtLeast80: boolean | null
  homeStrongDefenseLast5: boolean | null
  homeLowConcedeLast4: boolean | null
  homeTop2ScorersAvailable: boolean | null
  homeTop3DefendersAvailable: boolean | null
  homeWon3OfLast4Home: boolean | null
  awayPoorForm: boolean | null
  awayWinRateBelow30: boolean | null
  awayLost2OfLast3Away: boolean | null
  awayNotStrongAway: boolean | null
  homeNotLostH2HLast2: boolean | null
  homeScoredAtLeast12PerHomeGameLast4: boolean | null
  awayTopScorerMissingOrOutOfForm: boolean | null
  awayConcedeAtLeast12PerAwayGameLast4: boolean | null
  awayNeverCleanSheetLast3Away: boolean | null
  homeHasMotivation: boolean | null
  homeRestDaysAtLeast3: boolean | null
}

export interface Over25Criteria {
  homeScoreIn4OfLast5: boolean | null
  homeAvgGoalsPerGameLast5AtLeast18: boolean | null
  homeOver25RateAtLeast60: boolean | null
  homeTop2ScorersAvailable: boolean | null
  awayScoreIn4OfLast5: boolean | null
  awayAvgGoalsPerGameLast5AtLeast13: boolean | null
  awayOver25RateAtLeast50: boolean | null
  awayTopScorerAvailable: boolean | null
  homeConcedeIn4OfLast5: boolean | null
  awayConcedeIn4OfLast5: boolean | null
  homeAvgConcededPerGameLast5AtLeast12: boolean | null
  awayAvgConcededPerGameLast5AtLeast14: boolean | null
  atLeastOneKeyDefenderMissing: boolean | null
  h2hLast3AtLeast2Over25: boolean | null
  lastH2hStadiumOver25: boolean | null
  matchOpenNotFinalNotDerbyNotRelegation: boolean | null
  bothTeamsMotivation: boolean | null
  homeAwayXGAverageAtLeast28: boolean | null
  combinedShotsAtLeast8PerGame: boolean | null
  combinedCornersAtLeast8PerGame: boolean | null
  homeScoreIn80AndConcedeIn70: boolean | null
  awayScoreIn70AndConcede70: boolean | null
  h2hLast3BothTeamsScoreAtLeast2: boolean | null
}

export function evaluateWinDrawCriteria(criteria: WinDrawCriteria): boolean {
  const values = Object.values(criteria)
  return values.some(value => value === true) && values.every(value => value === null || value === true)
}

export function evaluateOver25Criteria(criteria: Over25Criteria): boolean {
  const values = Object.values(criteria)
  return values.some(value => value === true) && values.every(value => value === null || value === true)
}
