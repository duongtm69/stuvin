import { type NextRequest } from 'next/server'
import { AppointmentBoardService } from '@stuvin/location/appointment-board'
import { appointmentBoardAuthority, appointmentBoardBody, appointmentBoardErrorResponse, boardResponse } from '@/lib/appointment-board-api'

const boards = new AppointmentBoardService()
export async function GET(req: NextRequest) {
  try { return boardResponse(await boards.list(await appointmentBoardAuthority(req))) }
  catch (error) { return appointmentBoardErrorResponse(error) }
}
async function execute(req: NextRequest, operation: 'CREATE' | 'UPDATE' | 'DELETE') {
  try {
    const actor = await appointmentBoardAuthority(req)
    return boardResponse(await boards.execute(actor, await appointmentBoardBody(req), operation))
  } catch (error) { return appointmentBoardErrorResponse(error) }
}
export const POST = (req: NextRequest) => execute(req, 'CREATE')
export const PATCH = (req: NextRequest) => execute(req, 'UPDATE')
export const DELETE = (req: NextRequest) => execute(req, 'DELETE')
