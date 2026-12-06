import { type NextRequest } from 'next/server'
import { AppointmentBoardService } from '@stuvin/location/appointment-board'
import { appointmentBoardAuthority, appointmentBoardBody, appointmentBoardErrorResponse, boardResponse } from '@/lib/appointment-board-api'

const boards = new AppointmentBoardService()
export async function GET(req: NextRequest) {
  try {
    const actor = await appointmentBoardAuthority(req, true)
    return boardResponse(await boards.lookup(actor, req.nextUrl.searchParams.get('commandKey')))
  } catch (error) { return appointmentBoardErrorResponse(error) }
}
export async function POST(req: NextRequest) {
  try {
    const actor = await appointmentBoardAuthority(req, true)
    return boardResponse(await boards.close(actor, await appointmentBoardBody(req)))
  } catch (error) { return appointmentBoardErrorResponse(error) }
}
