import {type NextRequest} from 'next/server'
import {AppointmentBoardConfigurationService} from '@stuvin/location/appointment-board-configuration'
import {AppointmentCatalogError} from '@stuvin/location/appointment-catalog-contract'
import {parseBoardConfigurationCommand} from '@stuvin/location/appointment-board-configuration-contract'
import {appointmentBoardAuthority,appointmentBoardBody,appointmentBoardErrorResponse,boardResponse} from '@/lib/appointment-board-api'
const configurations=new AppointmentBoardConfigurationService()
type Params={params:Promise<{id:string}>}
export async function GET(req:NextRequest,{params}:Params){
  try{const actor=await appointmentBoardAuthority(req);return boardResponse(await configurations.get(actor,(await params).id))}
  catch(error){return appointmentBoardErrorResponse(error)}
}
export async function POST(req:NextRequest,{params}:Params){
  try{
    const actor=await appointmentBoardAuthority(req),command=parseBoardConfigurationCommand(await appointmentBoardBody(req,1048576))
    if(command.intent.boardId!==(await params).id)throw new AppointmentCatalogError('APPOINTMENT_BOARD_CONFIGURATION_INVALID',400,'Lựa chọn bảng lịch không khớp yêu cầu.')
    return boardResponse(await configurations.save(actor,command))
  }catch(error){return appointmentBoardErrorResponse(error)}
}
