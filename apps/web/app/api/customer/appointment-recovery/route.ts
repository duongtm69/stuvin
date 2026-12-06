import {AppointmentCatalogError} from '@stuvin/location/appointment-catalog-contract'
import {type NextRequest} from 'next/server'
import {z} from 'zod'
import {AppointmentQuoteService} from '@stuvin/location/appointment-quote'
import {appointmentCatalogAuthority,catalogResponse} from '@/lib/appointment-catalog-authority'
import {appointmentCatalogErrorResponse} from '@/lib/appointment-catalog-error'
const selection=z.object({organizationId:z.string().min(1).max(200),appointmentServiceId:z.string().min(1).max(200),teacherId:z.string().min(1).max(200),locationId:z.string().min(1).max(200),roomId:z.string().min(1).max(200).optional(),resourceIds:z.array(z.string().min(1).max(200)).max(50).optional(),startAt:z.string().datetime({offset:true}),durationMinutes:z.number().int().min(1).max(1440),catalogQuoteId:z.string().min(1).max(200),catalogQuoteHash:z.string().regex(/^[a-f0-9]{64}$/),notes:z.string().trim().max(1000).optional()}).strict()
const schema=z.object({organizationId:z.string().trim().min(1).max(200),quoteId:z.string().min(1).max(200),quoteHash:z.string().regex(/^[a-f0-9]{64}$/),action:z.enum(['CHECK','CLOSE_UNBOUND']).default('CHECK'),commandKey:z.string().min(1).max(200).nullable(),payload:z.string().max(20000).nullable().optional()}).strict()
/** Check a quote receipt, or explicitly close it only while unbound. No appointment is cancelled. */
export async function POST(req:NextRequest){
  try{
    const body=schema.parse(await req.json()),authority=await appointmentCatalogAuthority(req,'PORTAL',body.organizationId,'HISTORY')
    let payload:z.infer<typeof selection>|null=null
    if(body.payload){let raw:unknown;try{raw=JSON.parse(body.payload)}catch{throw new AppointmentCatalogError('APPOINTMENT_RECOVERY_INPUT_INVALID',400,'Nội dung yêu cầu đã lưu chưa hợp lệ.')}payload=selection.parse(raw)}
    if(payload&&(payload.organizationId!==body.organizationId||payload.catalogQuoteId!==body.quoteId||payload.catalogQuoteHash!==body.quoteHash))throw new AppointmentCatalogError('APPOINTMENT_RECOVERY_INPUT_INVALID',409,'Yêu cầu đã lưu không khớp báo giá.')
    const intent=payload?{offeringId:payload.appointmentServiceId,instructorId:payload.teacherId,locationId:payload.locationId,roomId:payload.roomId??null,resourceIds:payload.resourceIds??[],startAt:new Date(payload.startAt).toISOString(),durationMinutes:payload.durationMinutes,notes:payload.notes??null}:null
    return catalogResponse(await new AppointmentQuoteService().recoverBinding(authority,body.quoteId,body.quoteHash,body.commandKey,intent,body.action==='CLOSE_UNBOUND'))
  }catch(error){return appointmentCatalogErrorResponse(error)}
}
