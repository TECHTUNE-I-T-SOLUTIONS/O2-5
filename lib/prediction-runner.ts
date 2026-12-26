import { createClient } from '@supabase/supabase-js'
import { processAllUpcomingPredictions } from './over25-algorithm'
import { processAllWinDrawPredictions } from './win-draw-algorithm-enhanced'
import { processAllGGPredictions } from './gg-algorithm-enhanced'
import { syncSofaScoreFootballData } from './sofascore-sync'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const ALL_TYPES = ['OVER_2_5', 'WIN_DRAW', 'GG'] as const

export async function runSofaScoreSyncAndPredictions(targetDate?: Date) {
  console.log('[RUNNER] Starting SofaScore sync and predictions...')

  const now = new Date()
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000)
  const nigeriaTime = new Date(utc + 3600000)
  const nigeriaDate = nigeriaTime.toISOString().slice(0, 10)
  const base = targetDate ? new Date(targetDate) : new Date(nigeriaDate + 'T00:00:00+01:00')
  const baseDate = nigeriaDate

  const windowEnd = new Date(base)
  windowEnd.setUTCDate(windowEnd.getUTCDate() + 8)

  const sync = await syncSofaScoreFootballData({ start: base, end: windowEnd })
  console.log('[RUNNER] SofaScore sync completed:', sync)

  const { count: matchCount } = await supabase
    .from('fd_matches')
    .select('id', { count: 'exact', head: true })
    .in('status', ['SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED'])
    .gte('utc_date', base.toISOString())
    .lt('utc_date', windowEnd.toISOString())

  if (!matchCount) {
    console.log('[RUNNER] No upcoming matches in the generation window, skipping predictions')
    return
  }

  const summaries: Record<string, { processed: number; failed: number; skipped: number; matchCount: number } | { error: string }> = {}
  const jobs = [
    ['OVER_2_5', processAllUpcomingPredictions],
    ['WIN_DRAW', processAllWinDrawPredictions],
    ['GG', processAllGGPredictions]
  ] as const

  for (const [type, run] of jobs) {
    try {
      summaries[type] = targetDate ? await run(targetDate) : await run()
    } catch (error: any) {
      summaries[type] = { error: error.message }
      console.error(`[RUNNER] ${type} predictions failed:`, error.message)
    }
  }

  const completedTypes = ALL_TYPES.filter(type => {
    const result = summaries[type]
    return result && !('error' in result) && (result.processed > 0 || result.skipped > 0)
  })

  await supabase.from('fd_sync_status').upsert({
    sync_date: baseDate,
    prediction_types_generated: completedTypes,
    matches_synced: matchCount || 0
  }, { onConflict: 'sync_date' })

  console.log('[RUNNER] Sync and predictions completed:', { matches: matchCount, sync, results: summaries })
}
