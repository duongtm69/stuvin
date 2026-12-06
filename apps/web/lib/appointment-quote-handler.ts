import {appointmentCatalogErrorResponse} from '@/lib/appointment-catalog-error'
import { type NextRequest } from 'next/server'
import { withTenantContext, Prisma } from '@stuvin/db'
import { AppointmentQuoteService,lockAppointmentSession } from '@stuvin/location/appointment-quote'
import { AppointmentCatalogError, type CatalogActorKind } from '@stuvin/location/appointment-catalog-contract'
import { appointmentCatalogAuthority,catalogResponse } from '@/lib/appointment-catalog-authority'
import { appointmentStartAt } from '@/lib/appointment-time'
const quotes=new AppointmentQuoteService()
export async function createAppointmentQuote(req:NextRequest,kind:CatalogActorKind){
  try{
    const raw:unknown=await req.json()
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof (raw as Record<string,unknown>).startAt!=='string')throw new AppointmentCatalogError('APPOINTMENT_QUOTE_INPUT_INVALID',400,'Chọn thời gian để xem báo giá.')
    const {organizationId,...value}=raw as Record<string,unknown>
    if(organizationId!==undefined&&(kind!=='PORTAL'||typeof organizationId!=='string'))throw new AppointmentCatalogError('APPOINTMENT_QUOTE_INPUT_INVALID',400,'Studio chưa hợp lệ.')
    const authority=await appointmentCatalogAuthority(req,kind,typeof organizationId==='string'?organizationId:undefined)
    const quote=await withTenantContext(authority.organizationId,async tx=>{
      await lockAppointmentSession(tx,authority)
      const [org]=await tx.$queryRaw<Array<{timezone:string}>>`SELECT timezone FROM public.organizations WHERE id=${authority.organizationId} AND "deletedAt" IS NULL FOR SHARE`
      if(!org?.timezone)throw new AppointmentCatalogError('APPOINTMENT_TIMEZONE_INVALID',409,'Studio cần cấu hình múi giờ trước khi đặt lịch.')
      return quotes.createWithinTransaction(tx,authority,{...value,startAt:appointmentStartAt(value.startAt as string,org.timezone).toISOString()})
    },undefined,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})
    return catalogResponse(quote,201)
  }catch(error){return appointmentCatalogErrorResponse(error)}
}
export async function getAppointmentQuote(req:NextRequest,kind:CatalogActorKind){
  try{
    const id=req.nextUrl.searchParams.get('id')
    if(!id||id.length>200)throw new AppointmentCatalogError('APPOINTMENT_QUOTE_INPUT_INVALID',400,'Mã báo giá chưa hợp lệ.')
    return catalogResponse(await quotes.get(await appointmentCatalogAuthority(req,kind,req.nextUrl.searchParams.get('organizationId')??undefined),id))
  }catch(error){return appointmentCatalogErrorResponse(error)}
}
