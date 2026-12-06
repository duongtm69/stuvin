/** Device-protected appointment recovery. Each write must survive a verified SecureStore readback before POST. */
import * as SecureStore from 'expo-secure-store'
import {CustomerAppointmentCommandStore,appointmentCommandStorageKey,type AppointmentCommandContext} from '@stuvin/api-client'
import {env} from '../config/env'
const stores=new Map<string,CustomerAppointmentCommandStore>()
const options:SecureStore.SecureStoreOptions={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,requireAuthentication:false}
function keyFor(context:AppointmentCommandContext){
  // SecureStore keys accept only alphanumerics, period, hyphen and underscore.
  return 'stuvin_appointment_'+appointmentCommandStorageKey(context).split('').map(character=>character.charCodeAt(0).toString(16).padStart(4,'0')).join('')
}
async function available(){if(!await SecureStore.isAvailableAsync())throw new Error('Không có lưu trữ an toàn để khôi phục yêu cầu. Chưa gửi lịch hẹn.')}
function bytes(value:string){let count=0;for(const character of value){const point=character.codePointAt(0)!;count+=point<=0x7f?1:point<=0x7ff?2:point<=0xffff?3:4}return count}
export function customerAppointmentNativeStore(userId:string,organizationId:string){
  const context={environmentId:env.API_BASE_URL,userId,organizationId},key=keyFor(context),existing=stores.get(key)
  if(existing)return existing
  const store=new CustomerAppointmentCommandStore(context,{
    read:async()=>{await available();return SecureStore.getItemAsync(key,options)},
    write:async value=>{await available();if(bytes(value)>2000)throw new Error('Chi tiết yêu cầu vượt giới hạn lưu trữ an toàn. Chưa gửi lịch hẹn.');await SecureStore.setItemAsync(key,value,options)},
    remove:async()=>{await available();await SecureStore.deleteItemAsync(key,options)}
  })
  stores.set(key,store);return store
}
