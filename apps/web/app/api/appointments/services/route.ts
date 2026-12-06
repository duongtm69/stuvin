import {appointmentCatalogErrorResponse} from '@/lib/appointment-catalog-error'
import { type NextRequest } from 'next/server'
import { AppointmentCatalogService } from '@stuvin/location/appointment-catalog'
import { appointmentCatalogAuthority,catalogResponse } from '@/lib/appointment-catalog-authority'
const catalog=new AppointmentCatalogService()
/** Booking consumers use canonical profile IDs and exact amounts. Configuration is saved through catalog commands. */
export async function GET(req:NextRequest){
  try{return catalogResponse(await catalog.bookingOptions(await appointmentCatalogAuthority(req,'STAFF')))}catch(error){return appointmentCatalogErrorResponse(error)}
}
