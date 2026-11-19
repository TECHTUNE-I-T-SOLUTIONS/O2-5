import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { processAllUpcomingPredictions } from '@/lib/over25-algorithm'
import { processAllWinDrawPredictions } from '@/lib/win-draw-algorithm-enhanced'
import { processAllGGPredictions } from '@/lib/gg-algorithm-enhanced'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
const supabase = createClient(supabaseUrl, supabaseKey)

const ALL_TYPES: readonly string[] = ['OVER_2_5', 'WIN_DRAW', 'GG']

function nigerianToday() {
  const now = new Date()
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000)
  return new Date(utc + 3600000)
}

function addDays(date: Date, days: number) {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d
}

function toDateString(d: Date) {
  return d.toISOString().split('T')[0]
}

type DayResult = Record<string, { processed: number; failed: number; skipped: number; matchCount: number } | { error: string }>

async function runForDay(dateStr: string, types: string[], force = false, targetDate?: Date): Promise<DayResult> {

  const results: DayResult = {}
  for (const type of types) {
    try {
      if (type === 'OVER_2_5') {
        results[type] = await processAllUpcomingPredictions(targetDate, { force })
      } else if (type === 'WIN_DRAW') {
        results[type] = await processAllWinDrawPredictions(targetDate, { force })
      } else if (type === 'GG') {
        results[type] = await processAllGGPredictions(targetDate, { force })
      } else {
        results[type] = { error: `Unknown prediction type: ${type}` }
      }
    } catch (error) {
      results[type] = { error: (error as Error).message }
    }
  }
  return results
}

async function handle(body: { date?: string; days?: string; predictionTypes?: string[]; force?: boolean | string }) {
 const force = body.force === true || String(body.force).toLowerCase() === 'true'
 const wholeWindow = !body.date
 const dayCount = wholeWindow ? 1 : Math.min(Math.max(parseInt(String(body.days ?? '1'), 10) || 1, 1), 7)

  const types = body.predictionTypes
    ? body.predictionTypes.filter((t: string) => ALL_TYPES.includes(t))
    : [...ALL_TYPES]
  if (types.length === 0) types.push(...ALL_TYPES)

  const baseDate = body.date ? new Date(body.date) : nigerianToday()
  baseDate.setUTCHours(0, 0, 0, 0)

  const perDay: Record<string, DayResult> = {}

  for (let i = 0; i < dayCount; i++) {
    const d = addDays(baseDate, i)
    const dateStr = toDateString(d)
    perDay[dateStr] = await runForDay(dateStr, types, force, wholeWindow ? undefined : d)

    // Record completion so the daily cron can skip days already fully processed.
    const results = perDay[dateStr]
    const completed = types.filter((t) => {
      const r = results[t]
      return r && !('error' in r) && ((r as { processed: number }).processed > 0 || (r as { skipped: number }).skipped > 0)
    })
    await supabase.from('fd_sync_status').upsert(
      {
        sync_date: dateStr,
        prediction_types_generated: completed,
        matches_synced: 0
      },
      { onConflict: 'sync_date' }
    )
  }

  return {
    success: true,
    days: dayCount,
    from: toDateString(baseDate),
    to: toDateString(addDays(baseDate, wholeWindow ? 7 : dayCount - 1)),
    predictionTypes: types,
    results: perDay
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) || {}
    return NextResponse.json(await handle(body))
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 })
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const body = {
    date: searchParams.get('date') || undefined,
    days: searchParams.get('days') || '1',
    predictionTypes: searchParams.get('types') ? searchParams.get('types')!.split(',') : undefined,
 force: searchParams.get('force') || undefined
  }
  return NextResponse.json(await handle(body))
}
