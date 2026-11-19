import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { processAllUpcomingPredictions } from '@/lib/over25-algorithm'
import { processAllWinDrawPredictions } from '@/lib/win-draw-algorithm-enhanced'
import { processAllGGPredictions } from '@/lib/gg-algorithm-enhanced'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
const supabase = createClient(supabaseUrl, supabaseKey)

const ALL_TYPES = ['OVER_2_5', 'WIN_DRAW', 'GG'] as const

export async function POST(request: Request) {
 try {
  const { searchParams } = new URL(request.url)
  const dateParam = searchParams.get('date') || undefined
  const targetDate = dateParam ? new Date(dateParam) : undefined
  console.log('[CRON] Daily prediction trigger received at:', new Date().toISOString(), targetDate ? `for ${dateParam}` : '')

  triggerPredictions(targetDate).catch(error => {
   console.error('[CRON] Background prediction error:', error)
  })

  return NextResponse.json({
   success: true,
   message: 'Prediction process started in background',
   triggeredAt: new Date().toISOString(),
   ...(targetDate ? { forDate: targetDate.toISOString().split('T')[0] } : {})
  })
 } catch (error: any) {
  console.error('[CRON] Trigger error:', error)
  return NextResponse.json({ success: false, error: error.message }, { status: 500 })
 }
}

async function triggerPredictions(targetDate?: Date) {
 try {
  console.log('[CRON] Starting background prediction process (today + 7 days)...')

  const now = new Date()
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000)
  const nigeriaTime = new Date(utc + 3600000)
  const base = targetDate ? new Date(targetDate) : new Date(nigeriaTime)
  base.setUTCHours(0, 0, 0, 0)
  const baseDate = base.toISOString().slice(0, 10)

  // Count upcoming matches across the whole generation window so reporting is real.
  const windowEnd = new Date(base)
  windowEnd.setUTCDate(windowEnd.getUTCDate() + 8)
  const { count: matchCount } = await supabase
   .from('fd_matches')
   .select('id', { count: 'exact', head: true })
   .in('status', ['SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED'])
   .gte('utc_date', base.toISOString())
   .lt('utc_date', windowEnd.toISOString())

  if (!matchCount) {
   console.log('[CRON] No upcoming matches in the generation window, skipping')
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
    console.error(`[CRON] ${type} predictions failed:`, error.message)
   }
  }

  // Sync status records only markets that actually produced or verified predictions.
  const completedTypes = ALL_TYPES.filter(type => {
   const result = summaries[type]
   return result && !('error' in result) && (result.processed > 0 || result.skipped > 0)
  })

  await supabase.from('fd_sync_status').upsert({
   sync_date: baseDate,
   prediction_types_generated: completedTypes,
   matches_synced: matchCount || 0
  }, { onConflict: 'sync_date' })

  console.log('[CRON] Background prediction completed:', {
   matches: matchCount,
   results: summaries
  })
 } catch (error) {
  console.error('[CRON] Background prediction failed:', error)
  throw error
 }
}

export async function GET(request: Request) {
 return POST(request)
}
