import { type NextRequest } from 'next/server'
import { createAppointmentQuote,getAppointmentQuote } from '@/lib/appointment-quote-handler'
export function POST(req:NextRequest){return createAppointmentQuote(req,'PORTAL')}
export function GET(req:NextRequest){return getAppointmentQuote(req,'PORTAL')}
