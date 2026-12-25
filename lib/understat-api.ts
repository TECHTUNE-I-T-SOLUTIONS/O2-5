/**
 * Understat public JSON endpoints.
 *
 * Understat's JSON endpoints expect the X-Requested-With: XMLHttpRequest
 * header. They are used to fetch per-match xG data via
 * /getLeagueData/{league_slug}/{season} (dates[] contains xG per match).
 */

const UNDERSTAT_URL = process.env.UNDERSTAT_API_URL || 'https://understat.com'

let disabledUntil = 0

async function request<T>(path: string): Promise<T> {
  if (Date.now() < disabledUntil) {
    throw new Error('Understat API temporarily disabled')
  }
  try {
    const response = await fetch(`${UNDERSTAT_URL}${path}`, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      signal: AbortSignal.timeout(10000)
    })
    if (!response.ok) {
      throw new Error(`Understat request failed: ${response.status} ${response.statusText}`)
    }
    return await response.json() as Promise<T>
  } catch (error) {
    // Understat sometimes serves the SPA shell (HTML) for JSON endpoints.
    // Treat any failure as "unavailable" for a short period to avoid
    // hammering it for every match.
    disabledUntil = Date.now() + 5 * 60 * 1000
    throw error
  }
}

export async function getUnderstatLeagueData(leagueSlug: string, season: string | number): Promise<any> {
  return request<any>(`/getLeagueData/${leagueSlug}/${season}`)
}

export async function getUnderstatMatchData(matchId: number): Promise<any> {
  return request<any>(`/getMatchData/${matchId}`)
}
