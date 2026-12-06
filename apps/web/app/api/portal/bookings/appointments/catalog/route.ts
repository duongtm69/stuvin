import {appointmentCatalogErrorResponse} from '@/lib/appointment-catalog-error'
import { type NextRequest } from 'next/server'
import { AppointmentCatalogService } from '@stuvin/location/appointment-catalog'
import { appointmentCatalogAuthority,catalogResponse } from '@/lib/appointment-catalog-authority'
export async function GET(req:NextRequest){try{return catalogResponse(await new AppointmentCatalogService().bookingOptions(await appointmentCatalogAuthority(req,'PORTAL')))}catch(error){return appointmentCatalogErrorResponse(error)}}
