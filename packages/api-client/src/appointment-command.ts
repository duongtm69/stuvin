/** Durable customer appointment command protocol. No auth tokens or payment credentials are stored. */
export const APPOINTMENT_COMMAND_RETENTION_MS=2*60*60*1000
export interface AppointmentCommandContext {environmentId:string;userId:string;organizationId:string}
export interface CustomerAppointmentPayload {
  organizationId:string;appointmentServiceId:string;teacherId:string;locationId:string;roomId?:string;
  resourceIds?:string[];startAt:string;durationMinutes:number;catalogQuoteId:string;catalogQuoteHash:string;notes?:string
}
export interface AppointmentCommandMarker extends AppointmentCommandContext {
  version:1;state:'PENDING'|'REVIEW';key:string|null;quoteId:string|null;quoteHash:string|null;createdAt:number;expiresAt:number;
  reason?:'RETENTION_EXPIRED'|'SESSION_CHANGED'|'CORRUPT';payload?:string
}
export interface PendingAppointmentCommand extends AppointmentCommandMarker {state:'PENDING';key:string;quoteId:string;quoteHash:string;payload:string}
export type AppointmentCommandRecovery={state:'EMPTY'}|{state:'PENDING';command:PendingAppointmentCommand}|{state:'REVIEW';command:AppointmentCommandMarker}|{state:'UNAVAILABLE'}
export interface AppointmentCommandStorage {read():Promise<string|null>;write(value:string):Promise<void>;remove():Promise<void>}
export type AppointmentBindingRecovery=
  |{state:'RECORDED';appointmentId:string;status:string;removed:boolean;matchesCommand:boolean;matchesIntent:boolean;organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNBOUND_ACTIVE';sameSession:boolean;bookingEnabled:boolean;expiresAt:string;organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNBOUND_EXPIRED';organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNBOUND_REVOKED';organizationId:string;quoteId:string;quoteHash:string}
  |{state:'UNKNOWN';organizationId:string;quoteId:string;quoteHash:string}
const object=(raw:unknown):Record<string,unknown>|null=>raw!==null&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:null
const id=(raw:unknown,max=200):raw is string=>typeof raw==='string'&&raw.length>0&&raw.length<=max&&raw.trim()===raw
const hash=(raw:unknown):raw is string=>typeof raw==='string'&&/^[a-f0-9]{64}$/.test(raw)
export function readCustomerAppointmentPayload(raw:string):CustomerAppointmentPayload|null{
  let value:Record<string,unknown>|null=null
  try{if(raw.length>20000)return null;value=object(JSON.parse(raw))}catch{return null}
  if(!value||Object.keys(value).some(key=>!['organizationId','appointmentServiceId','teacherId','locationId','roomId','resourceIds','startAt','durationMinutes','catalogQuoteId','catalogQuoteHash','notes'].includes(key)))return null
  if(!['organizationId','appointmentServiceId','teacherId','locationId','catalogQuoteId'].every(key=>id(value![key]))||!hash(value.catalogQuoteHash)
    ||typeof value.startAt!=='string'||!/Z$/.test(value.startAt)||!Number.isFinite(Date.parse(value.startAt))||typeof value.durationMinutes!=='number'||!Number.isInteger(value.durationMinutes)||value.durationMinutes<1||value.durationMinutes>1440
    ||value.roomId!==undefined&&!id(value.roomId)||value.notes!==undefined&&(typeof value.notes!=='string'||value.notes.length>1000))return null
  if(value.resourceIds!==undefined&&(!Array.isArray(value.resourceIds)||value.resourceIds.length>50||value.resourceIds.some(item=>!id(item))||new Set(value.resourceIds).size!==value.resourceIds.length))return null
  return value as unknown as CustomerAppointmentPayload
}
export function appointmentCommandStorageKey(context:AppointmentCommandContext){
  return `stuvin:customer-appointment:v1:${encodeURIComponent(JSON.stringify([context.environmentId,context.userId,context.organizationId]))}`
}
export function appointmentCommandScopeMatches(marker:AppointmentCommandContext,context:AppointmentCommandContext){return marker.environmentId===context.environmentId&&marker.userId===context.userId&&marker.organizationId===context.organizationId}
function marker(context:AppointmentCommandContext,raw:Record<string,unknown>|null,reason:NonNullable<AppointmentCommandMarker['reason']>,now:number):AppointmentCommandMarker{
  const createdAt=typeof raw?.createdAt==='number'&&Number.isSafeInteger(raw.createdAt)?raw.createdAt:now
  return{...context,version:1,state:'REVIEW',key:id(raw?.key)?raw.key:null,quoteId:id(raw?.quoteId)?raw.quoteId:null,quoteHash:hash(raw?.quoteHash)?raw.quoteHash:null,createdAt,expiresAt:createdAt+APPOINTMENT_COMMAND_RETENTION_MS,reason}
}
function parse(context:AppointmentCommandContext,raw:string,now:number):AppointmentCommandRecovery{
  let value:Record<string,unknown>|null=null
  try{if(raw.length<=24000)value=object(JSON.parse(raw))}catch{ /* Preserve an unresolved marker, never infer an empty store. */ }
  if(!value||value.version!==1||!appointmentCommandScopeMatches(value as unknown as AppointmentCommandContext,context)
    ||!Number.isSafeInteger(value.createdAt)||!Number.isSafeInteger(value.expiresAt)||(value.createdAt as number)>now+60000
    ||value.expiresAt!==(value.createdAt as number)+APPOINTMENT_COMMAND_RETENTION_MS)
    return{state:'REVIEW',command:marker(context,value,'CORRUPT',now)}
  if(value.state==='REVIEW'){const reason=value.reason;return{state:'REVIEW',command:marker(context,value,reason==='RETENTION_EXPIRED'||reason==='SESSION_CHANGED'||reason==='CORRUPT'?reason:'CORRUPT',now)}}
  if(value.state!=='PENDING'||!id(value.key)||!id(value.quoteId)||!hash(value.quoteHash)||typeof value.payload!=='string')return{state:'REVIEW',command:marker(context,value,'CORRUPT',now)}
  const payload=readCustomerAppointmentPayload(value.payload)
  if(!payload||payload.organizationId!==context.organizationId||payload.catalogQuoteId!==value.quoteId||payload.catalogQuoteHash!==value.quoteHash)return{state:'REVIEW',command:marker(context,value,'CORRUPT',now)}
  if((value.expiresAt as number)<=now)return{state:'REVIEW',command:marker(context,value,'RETENTION_EXPIRED',now)}
  return{state:'PENDING',command:{...context,version:1,state:'PENDING',key:value.key,quoteId:value.quoteId,quoteHash:value.quoteHash,payload:value.payload,createdAt:value.createdAt as number,expiresAt:value.expiresAt as number}}
}
/** All writes are verified before POST. A read failure or corrupt record never becomes permission for a new command. */
export class CustomerAppointmentCommandStore {
  private tail:Promise<unknown>=Promise.resolve()
  constructor(readonly context:AppointmentCommandContext,private readonly storage:AppointmentCommandStorage){}
  private serialize<T>(run:()=>Promise<T>):Promise<T>{const result=this.tail.then(run,run);this.tail=result.catch(()=>{});return result}
  private async read(now:number):Promise<AppointmentCommandRecovery>{
    try{
      const raw=await this.storage.read();if(raw===null)return{state:'EMPTY'}
      const recovery=parse(this.context,raw,now)
      if(recovery.state==='REVIEW'){
        const safe=JSON.stringify(recovery.command)
        if(raw!==safe){await this.storage.write(safe);if(await this.storage.read()!==safe)return{state:'UNAVAILABLE'}}
      }
      return recovery
    }catch{return{state:'UNAVAILABLE'}}
  }
  recover(now=Date.now()){return this.serialize(()=>this.read(now))}
  begin(key:string,payload:string,now=Date.now()):Promise<PendingAppointmentCommand>{return this.serialize(async()=>{
    const body=readCustomerAppointmentPayload(payload)
    if(!id(key)||!body||body.organizationId!==this.context.organizationId)throw new Error('APPOINTMENT_COMMAND_INPUT_INVALID')
    const existing=await this.read(now)
    if(existing.state==='PENDING'){
      if(existing.command.key===key&&existing.command.payload===payload)return existing.command
      throw new Error('APPOINTMENT_COMMAND_UNRESOLVED')
    }
    if(existing.state!=='EMPTY')throw new Error(existing.state==='UNAVAILABLE'?'APPOINTMENT_COMMAND_STORAGE_UNAVAILABLE':'APPOINTMENT_COMMAND_REVIEW_REQUIRED')
    const command:PendingAppointmentCommand={...this.context,version:1,state:'PENDING',key,payload,quoteId:body.catalogQuoteId,quoteHash:body.catalogQuoteHash,createdAt:now,expiresAt:now+APPOINTMENT_COMMAND_RETENTION_MS}
    const serialized=JSON.stringify(command)
    await this.storage.write(serialized)
    if(await this.storage.read()!==serialized)throw new Error('APPOINTMENT_COMMAND_STORAGE_UNAVAILABLE')
    return command
  })}
  redact(reason:'SESSION_CHANGED'|'CORRUPT',now=Date.now()){return this.serialize(async()=>{
    const existing=await this.read(now)
    if(existing.state==='EMPTY'||existing.state==='UNAVAILABLE')return existing.state==='EMPTY'
    const review=marker(this.context,existing.command as unknown as Record<string,unknown>,reason,now),raw=JSON.stringify(review)
    try{await this.storage.write(raw);return await this.storage.read()===raw}catch{return false}
  })}
  /** Caller needs an authenticated server RECORDED or irrevocably EXPIRED_UNBOUND disposition. */
  clearResolved(command:AppointmentCommandMarker,proof:AppointmentBindingRecovery){return this.serialize(async()=>{
    const verified=readAppointmentBindingRecovery({data:proof},command)
    if(verified.state!=='RECORDED'&&verified.state!=='UNBOUND_EXPIRED'&&verified.state!=='UNBOUND_REVOKED')return false
    const existing=await this.read(Date.now())
    if(existing.state==='EMPTY')return true
    if(existing.state==='UNAVAILABLE'||!appointmentCommandScopeMatches(command,this.context)||existing.command.key!==command.key||existing.command.quoteId!==command.quoteId||existing.command.quoteHash!==command.quoteHash)return false
    try{await this.storage.remove();return await this.storage.read()===null}catch{return false}
  })}
}
export function readAppointmentBindingRecovery(raw:unknown,command:AppointmentCommandMarker):AppointmentBindingRecovery{
  const value=object(object(raw)?.data)
  if(!value||value.organizationId!==command.organizationId||value.quoteId!==command.quoteId||value.quoteHash!==command.quoteHash)throw new Error('APPOINTMENT_RECOVERY_RESPONSE_INVALID')
  if(value.state==='UNKNOWN'||value.state==='UNBOUND_EXPIRED'||value.state==='UNBOUND_REVOKED')return value as unknown as AppointmentBindingRecovery
  if(value.state==='UNBOUND_ACTIVE'&&typeof value.sameSession==='boolean'&&typeof value.bookingEnabled==='boolean'&&typeof value.expiresAt==='string'&&Number.isFinite(Date.parse(value.expiresAt)))return value as unknown as AppointmentBindingRecovery
  if(value.state==='RECORDED'&&id(value.appointmentId)&&typeof value.status==='string'&&['REQUESTED','HELD','CONFIRMED','COMPLETED','CANCELLED','DECLINED','NO_SHOW','EXPIRED'].includes(value.status)&&typeof value.removed==='boolean'&&typeof value.matchesCommand==='boolean'&&typeof value.matchesIntent==='boolean')return value as unknown as AppointmentBindingRecovery
  throw new Error('APPOINTMENT_RECOVERY_RESPONSE_INVALID')
}

export type ReconciledAppointmentCommand=
  |{state:'EMPTY'}|{state:'UNAVAILABLE'}
  |{state:'PENDING';command:PendingAppointmentCommand;proof:Extract<AppointmentBindingRecovery,{state:'UNBOUND_ACTIVE'}>}
  |{state:'RECORDED';command:AppointmentCommandMarker;proof:Extract<AppointmentBindingRecovery,{state:'RECORDED'}>}
  |{state:'EXPIRED';command:AppointmentCommandMarker;proof:Extract<AppointmentBindingRecovery,{state:'UNBOUND_EXPIRED'}>}
  |{state:'CLOSED';command:AppointmentCommandMarker;proof:Extract<AppointmentBindingRecovery,{state:'UNBOUND_REVOKED'}>}
  |{state:'REVIEW';command:AppointmentCommandMarker;proof:AppointmentBindingRecovery|null}
  |{state:'LOOKUP_UNAVAILABLE';command:AppointmentCommandMarker}
/** A quote is an immutable one-booking receipt, not a client-side assumption that a request failed. */
export async function reconcileAppointmentCommand(store:CustomerAppointmentCommandStore,lookup:(command:AppointmentCommandMarker)=>Promise<unknown>,now=Date.now()):Promise<ReconciledAppointmentCommand>{
  const local=await store.recover(now)
  if(local.state==='EMPTY'||local.state==='UNAVAILABLE')return local
  if(!local.command.quoteId||!local.command.quoteHash)return{state:'REVIEW',command:local.command,proof:null}
  let proof:AppointmentBindingRecovery
  try{proof=readAppointmentBindingRecovery(await lookup(local.command),local.command)}catch{return{state:'LOOKUP_UNAVAILABLE',command:local.command}}
  if(proof.state==='RECORDED')return{state:'RECORDED',command:local.command,proof}
  if(proof.state==='UNBOUND_REVOKED')return{state:'CLOSED',command:local.command,proof}
  if(proof.state==='UNBOUND_EXPIRED')return{state:'EXPIRED',command:local.command,proof}
  if(proof.state==='UNBOUND_ACTIVE'&&proof.sameSession&&proof.bookingEnabled&&local.state==='PENDING')return{state:'PENDING',command:local.command,proof}
  if(proof.state==='UNBOUND_ACTIVE'&&proof.sameSession&&!proof.bookingEnabled)return{state:'REVIEW',command:local.command,proof}
  if(local.state==='PENDING'){
    if(!await store.redact(proof.state==='UNBOUND_ACTIVE'?'SESSION_CHANGED':'CORRUPT',now))return{state:'UNAVAILABLE'}
    const redacted=await store.recover(now)
    if(redacted.state!=='REVIEW')return{state:'UNAVAILABLE'}
    return{state:'REVIEW',command:redacted.command,proof}
  }
  return{state:'REVIEW',command:local.command,proof}
}

export function isExactAppointmentCommandReceipt(proof:AppointmentBindingRecovery,appointmentId:string):boolean{return proof.state==='RECORDED'&&proof.appointmentId===appointmentId&&proof.matchesCommand&&proof.matchesIntent}
