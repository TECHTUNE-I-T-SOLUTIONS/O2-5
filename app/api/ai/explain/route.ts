import { NextResponse } from 'next/server'

export async function POST() {
  return NextResponse.json(
    { error: 'AI explanations are disabled. Predictions use the statistical model only.' },
    { status: 501 }
  )
}
