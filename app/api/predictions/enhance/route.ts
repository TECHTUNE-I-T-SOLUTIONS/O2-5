import { NextResponse } from 'next/server'

export async function POST() {
 return NextResponse.json({
  success: false,
  error: 'AI enhancement is disabled. Predictions use the statistical model only.'
 }, { status: 501 })
}
