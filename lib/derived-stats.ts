import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export interface DerivedStats {
  h2h_avg_goals: number | null
  defensive_strength: number | null
  league_position_home: number | null
  league_position_away: number | null
  home_record_last_3: string | null
  away_record_last_3: string | null
}

export async function computeDerivedStats(
  homeTeamId: number,
  awayTeamId: number,
  competitionId: number | null
): Promise<DerivedStats> {
  const out: DerivedStats = {
    h2h_avg_goals: null,
    defensive_strength: null,
    league_position_home: null,
    league_position_away: null,
    home_record_last_3: null,
    away_record_last_3: null
  }

  // H2H avg goals + defensive strength from finished matches
  const { data: h2h } = await supabase
    .from('fd_matches')
    .select('home_team_id, away_team_id, score_fulltime_home, score_fulltime_away')
    .or(`and(home_team_id.eq.${homeTeamId},away_team_id.eq.${awayTeamId}),and(home_team_id.eq.${awayTeamId},away_team_id.eq.${homeTeamId})`)
    .eq('status', 'FINISHED')
    .limit(10)
  if (h2h && h2h.length) {
    const goals = h2h.map(m => (m.score_fulltime_home ?? 0) + (m.score_fulltime_away ?? 0))
    out.h2h_avg_goals = goals.reduce((a, b) => a + b, 0) / goals.length
  }

  // Defensive strength: goals conceded per game for each team over last 5 finished
  const lastN = async (teamId: number) => {
    const { data } = await supabase
      .from('fd_matches')
      .select('home_team_id, away_team_id, score_fulltime_home, score_fulltime_away')
      .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`)
      .eq('status', 'FINISHED')
      .order('utc_date', { ascending: false })
      .limit(5)
    if (!data || !data.length) return null
    const conceded = data.reduce((acc, m) => {
      const isHome = m.home_team_id === teamId
      return acc + (isHome ? (m.score_fulltime_away ?? 0) : (m.score_fulltime_home ?? 0))
    }, 0)
    const perGame = conceded / data.length
    // lower conceded -> higher strength (cap 100)
    return Math.max(0, Math.min(100, Math.round((2 - perGame) * 50)))
  }
  const homeDef = await lastN(homeTeamId)
  const awayDef = await lastN(awayTeamId)
  if (homeDef !== null && awayDef !== null) {
    out.defensive_strength = Math.round((homeDef + awayDef) / 2)
  }

  // Last-3 record strings
  const record = async (teamId: number) => {
    const { data } = await supabase
      .from('fd_matches')
      .select('home_team_id, away_team_id, score_fulltime_home, score_fulltime_away')
      .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`)
      .eq('status', 'FINISHED')
      .order('utc_date', { ascending: false })
      .limit(3)
    if (!data || !data.length) return null
    return data.map(m => {
      const isHome = m.home_team_id === teamId
      const gf = isHome ? (m.score_fulltime_home ?? 0) : (m.score_fulltime_away ?? 0)
      const ga = isHome ? (m.score_fulltime_away ?? 0) : (m.score_fulltime_home ?? 0)
      return gf > ga ? 'W' : gf === ga ? 'D' : 'L'
    }).join('')
  }
  out.home_record_last_3 = await record(homeTeamId)
  out.away_record_last_3 = await record(awayTeamId)

  // League positions (only if competitionId present)
  if (competitionId) {
    const { data: compMatches } = await supabase
      .from('fd_matches')
      .select('home_team_id, away_team_id, score_fulltime_home, score_fulltime_away')
      .eq('competition_id', competitionId)
      .eq('status', 'FINISHED')
    if (compMatches && compMatches.length) {
      const pts: Record<number, number> = {}
      for (const m of compMatches) {
        const hg = m.score_fulltime_home ?? 0
        const ag = m.score_fulltime_away ?? 0
        if (hg > ag) { pts[m.home_team_id] = (pts[m.home_team_id] || 0) + 3 }
        else if (hg === ag) { pts[m.home_team_id] = (pts[m.home_team_id] || 0) + 1; pts[m.away_team_id] = (pts[m.away_team_id] || 0) + 1 }
        else { pts[m.away_team_id] = (pts[m.away_team_id] || 0) + 3 }
      }
      const sorted = Object.entries(pts).sort((a, b) => b[1] - a[1])
      const rankOf = (id: number) => {
        const idx = sorted.findIndex(([k]) => Number(k) === id)
        return idx >= 0 ? idx + 1 : null
      }
      out.league_position_home = rankOf(homeTeamId)
      out.league_position_away = rankOf(awayTeamId)
    }
  }

  return out
}
