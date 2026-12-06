import {type NextRequest} from 'next/server'
import {AppointmentBoardConfigurationService} from '@stuvin/location/appointment-board-configuration'
import {appointmentBoardAuthority,appointmentBoardBody,appointmentBoardErrorResponse,boardResponse} from '@/lib/appointment-board-api'
const configurations=new AppointmentBoardConfigurationService()
export async function GET(req:NextRequest){try{return boardResponse(await configurations.lookup(await appointmentBoardAuthority(req,true),req.nextUrl.searchParams.get('commandKey')))}catch(error){return appointmentBoardErrorResponse(error)}}
export async function POST(req:NextRequest){try{return boardResponse(await configurations.close(await appointmentBoardAuthority(req,true),await appointmentBoardBody(req,1048576)))}catch(error){return appointmentBoardErrorResponse(error)}}
