import {type NextRequest} from 'next/server'
import {AppointmentBoardConfigurationService} from '@stuvin/location/appointment-board-configuration'
import {appointmentBoardAuthority,appointmentBoardErrorResponse,boardResponse} from '@/lib/appointment-board-api'
const configurations=new AppointmentBoardConfigurationService()
export async function GET(req:NextRequest){try{return boardResponse(await configurations.options(await appointmentBoardAuthority(req)))}catch(error){return appointmentBoardErrorResponse(error)}}
