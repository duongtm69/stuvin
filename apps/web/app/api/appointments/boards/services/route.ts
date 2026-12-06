import { type NextRequest } from 'next/server'
import { AppointmentBoardService } from '@stuvin/location/appointment-board'
import { appointmentBoardAuthority, appointmentBoardErrorResponse, boardResponse } from '@/lib/appointment-board-api'

const boards = new AppointmentBoardService()
export async function GET(req: NextRequest) {
  try { return boardResponse(await boards.listServices(await appointmentBoardAuthority(req))) }
  catch (error) { return appointmentBoardErrorResponse(error) }
}
