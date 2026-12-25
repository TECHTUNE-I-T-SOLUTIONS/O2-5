import { createClient } from '@supabase/supabase-js'
import { fetchFootballMatches, type SofaScoreMatch } from './sofascore-data'

export interface SofaScoreSyncSummary {
  matches: number
  teams: number
  competitions: number
  windowStart: string | null
  windowEnd: string | null
}

function matchRecord(match: SofaScoreMatch) {
  return {
    id: match.id,
    competition_id: match.competition?.id ?? null,
    season_year: match.seasonYear,
    utc_date: match.utcDate,
    status: match.status,
    matchday: match.matchday,
    stage: match.stage,
    group_name: null,
    last_updated: new Date().toISOString(),
    home_team_id: match.homeTeam.id,
    away_team_id: match.awayTeam.id,
    score_fulltime_home: match.homeScore,
    score_fulltime_away: match.awayScore,
    winner: match.winner,
    updated_at: new Date().toISOString()
  }
}

export async function syncSofaScoreFootballData(
  dateRange?: { start: Date; end: Date }
): Promise<SofaScoreSyncSummary> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const matches = await fetchFootballMatches(dateRange)

  const teams = new Map<number, any>()
  const competitions = new Map<number, any>()
  for (const match of matches) {
    for (const team of [match.homeTeam, match.awayTeam]) {
      if (!teams.has(team.id)) {
        teams.set(team.id, {
          id: team.id,
          name: team.name,
          short_name: team.shortName ?? null,
          last_updated: new Date().toISOString()
        })
      }
    }
    if (match.competition && !competitions.has(match.competition.id)) {
      competitions.set(match.competition.id, {
        id: match.competition.id,
        name: match.competition.name,
        last_updated: new Date().toISOString()
      })
    }
  }

  if (competitions.size > 0) {
    const { error } = await supabase.from('fd_competitions').upsert(Array.from(competitions.values()), { onConflict: 'id' })
    if (error) throw new Error(`Competition sync failed: ${error.message}`)
  }
  if (teams.size > 0) {
    const { error } = await supabase.from('fd_teams').upsert(Array.from(teams.values()), { onConflict: 'id' })
    if (error) throw new Error(`Team sync failed: ${error.message}`)
  }
  if (matches.length > 0) {
    const { error } = await supabase.from('fd_matches').upsert(matches.map(matchRecord), { onConflict: 'id' })
    if (error) throw new Error(`Match sync failed: ${error.message}`)
  }

  return {
    matches: matches.length,
    teams: teams.size,
    competitions: competitions.size,
    windowStart: dateRange?.start.toISOString() ?? null,
    windowEnd: dateRange?.end.toISOString() ?? null
  }
}
