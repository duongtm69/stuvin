'use client'
import {CustomerAppointmentCommandStore,appointmentCommandStorageKey,type AppointmentCommandContext} from '@stuvin/api-client'
const stores=new Map<string,CustomerAppointmentCommandStore>()
export function customerAppointmentBrowserStore(context:AppointmentCommandContext){
  const key=appointmentCommandStorageKey(context),existing=stores.get(key)
  if(existing)return existing
  const browserStorage=()=>{
    if(typeof window==='undefined'||window.location.origin!==context.environmentId)throw new Error('APPOINTMENT_COMMAND_STORAGE_UNAVAILABLE')
    return window.sessionStorage
  }
  const store=new CustomerAppointmentCommandStore(context,{read:async()=>browserStorage().getItem(key),write:async value=>browserStorage().setItem(key,value),remove:async()=>browserStorage().removeItem(key)})
  stores.set(key,store);return store
}
