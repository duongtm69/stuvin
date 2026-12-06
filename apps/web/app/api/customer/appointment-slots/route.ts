import { type NextRequest } from 'next/server'
import { AppointmentAvailabilityService } from '@stuvin/location/appointment-availability'
import { AppointmentCatalogError } from '@stuvin/location/appointment-catalog-contract'
import { appointmentCatalogAuthority, catalogResponse } from '@/lib/appointment-catalog-authority'
import { appointmentCatalogErrorResponse } from '@/lib/appointment-catalog-error'

const availability=new AppointmentAvailabilityService()
const MAX_SELECTION_BYTES=32*1024
async function selectionBody(req:NextRequest):Promise<unknown>{
  const invalid=()=>new AppointmentCatalogError('APPOINTMENT_SLOTS_INPUT_INVALID',400,'Lựa chọn khung giờ chưa hợp lệ.')
  const length=req.headers.get('content-length')
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_SELECTION_BYTES))throw invalid()
  const reader=req.body?.getReader();if(!reader)throw invalid()
  const chunks:Uint8Array[]=[];let bytes=0
  try{
    while(true){const result=await reader.read();if(result.done)break;bytes+=result.value.byteLength;if(bytes>MAX_SELECTION_BYTES){await reader.cancel();throw invalid()}chunks.push(result.value)}
  }finally{reader.releaseLock()}
  const body=new Uint8Array(bytes);let offset=0
  for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body))}catch{throw invalid()}
}
export async function POST(req: NextRequest): Promise<Response> {
  try {
    const raw:unknown=await selectionBody(req)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AppointmentCatalogError('APPOINTMENT_SLOTS_INPUT_INVALID',400,'Lựa chọn khung giờ chưa hợp lệ.')
    const {organizationId,...selection}=raw as Record<string,unknown>
    if (typeof organizationId !== 'string' || !organizationId || organizationId.length > 200) throw new AppointmentCatalogError('APPOINTMENT_SLOTS_INPUT_INVALID',400,'Studio chưa hợp lệ.')
    const authority=await appointmentCatalogAuthority(req,'PORTAL',organizationId)
    return catalogResponse(await availability.listDay(authority,selection))
  } catch (error) { return appointmentCatalogErrorResponse(error) }
}
