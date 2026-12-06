import {appointmentCatalogErrorResponse} from '@/lib/appointment-catalog-error'
import { type NextRequest } from 'next/server'
import { AppointmentCatalogService } from '@stuvin/location/appointment-catalog'
import { AppointmentCatalogError } from '@stuvin/location/appointment-catalog-contract'
import { appointmentCatalogAuthority, catalogResponse } from '@/lib/appointment-catalog-authority'
const catalog=new AppointmentCatalogService()
export async function GET(req:NextRequest){try{return catalogResponse(await catalog.list(await appointmentCatalogAuthority(req,'STAFF')))}catch(error){return appointmentCatalogErrorResponse(error)}}
export async function POST(req:NextRequest){
  try{
    const authority=await appointmentCatalogAuthority(req,'STAFF'),body:unknown=await req.json()
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!['kind','value'].includes(key)))throw new AppointmentCatalogError('APPOINTMENT_CATALOG_INPUT_INVALID',400,'Thông tin danh mục chưa hợp lệ.')
    const {kind,value}=body as {kind:unknown;value:unknown}
    const data=kind==='services'?await catalog.saveService(authority,value)
      :kind==='categories'||kind==='addons'||kind==='levels'||kind==='instructorLevels'||kind==='levelRates'||kind==='instructorRates'?await catalog.saveEntity(authority,kind,value)
      :(()=>{throw new AppointmentCatalogError('APPOINTMENT_CATALOG_INPUT_INVALID',400,'Loại danh mục chưa hợp lệ.')})()
    return catalogResponse(data)
  }catch(error){return appointmentCatalogErrorResponse(error)}
}
