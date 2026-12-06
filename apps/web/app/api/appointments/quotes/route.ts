import { type NextRequest } from 'next/server'
import { createAppointmentQuote,getAppointmentQuote } from '@/lib/appointment-quote-handler'
export function POST(req:NextRequest){return createAppointmentQuote(req,'STAFF')}
export function GET(req:NextRequest){return getAppointmentQuote(req,'STAFF')}
