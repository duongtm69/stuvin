/** Versioned separately: existing Board command receipts retain their exact v1 intent and hash. */
import { AppointmentCatalogError } from './appointment-catalog.contract.ts'
import { parseAppointmentBoardCommandKey } from './appointment-board.contract.ts'

export interface BoardWeekWindow { day: number; startMinute: number; endMinute: number }
export interface BoardAvailabilityAssignment { id: string; windows: BoardWeekWindow[] }
export interface BoardConfigurationFields {
  timezone: string
  isPublic: boolean
  instructors: BoardAvailabilityAssignment[]
  locations: BoardAvailabilityAssignment[]
  services: BoardAvailabilityAssignment[]
}
export interface BoardConfigurationIntent {
  boardId: string
  expectedBoardVersion: number
  expectedVersion: number
  value: BoardConfigurationFields
}
export interface BoardConfigurationCommand { commandKey: string; intent: BoardConfigurationIntent }
export interface BoardConfigurationView { boardId: string; boardVersion: number; version: number; value: BoardConfigurationFields }
export type BoardConfigurationDisposition =
  | { state: 'UNKNOWN'; commandKey: string }
  | { state: 'CLOSED'; commandKey: string; intent: BoardConfigurationIntent }
  | { state: 'APPLIED'; commandKey: string; intent: BoardConfigurationIntent; configuration: BoardConfigurationView }

const invalid = (): never => { throw new AppointmentCatalogError('APPOINTMENT_BOARD_CONFIGURATION_INVALID',400,'Phân công hoặc giờ sẵn sàng của bảng lịch chưa hợp lệ.') }
function canonical(raw:unknown):unknown {
  if(Array.isArray(raw))return raw.map(canonical)
  if(raw&&typeof raw==='object')return Object.fromEntries(Object.entries(raw).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>[key,canonical(value)]))
  return raw
}
export const boardConfigurationEqual=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
function object(raw:unknown,keys:readonly string[]):Record<string,unknown> {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid()
  const row=raw as Record<string,unknown>
  if(Object.keys(row).some(key=>!keys.includes(key)))return invalid()
  return row
}
function identifier(raw:unknown) { if(typeof raw!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(raw))return invalid();return raw }
function integer(raw:unknown,min:number,max:number) { if(typeof raw!=='number'||!Number.isInteger(raw)||raw<min||raw>max)return invalid();return raw }
/** ISO weekdays, half-open local wall-time windows. No implied opening hours. */
export function parseBoardWeekWindows(raw:unknown):BoardWeekWindow[] {
  if(!Array.isArray(raw)||raw.length>56)return invalid()
  const windows=raw.map(item=>{
    const row=object(item,['day','startMinute','endMinute']),day=integer(row.day,1,7),startMinute=integer(row.startMinute,0,1439),endMinute=integer(row.endMinute,1,1440)
    if(startMinute>=endMinute)return invalid()
    return{day,startMinute,endMinute}
  }).sort((a,b)=>a.day-b.day||a.startMinute-b.startMinute||a.endMinute-b.endMinute)
  const result:BoardWeekWindow[]=[]
  for(const window of windows){
    const prior=result.at(-1)
    if(prior&&prior.day===window.day&&prior.endMinute>=window.startMinute)prior.endMinute=Math.max(prior.endMinute,window.endMinute)
    else result.push({...window})
  }
  return result
}
function assignments(raw:unknown,max:number):BoardAvailabilityAssignment[] {
  if(!Array.isArray(raw)||raw.length>max)return invalid()
  const values=raw.map(item=>{const row=object(item,['id','windows']);return{id:identifier(row.id),windows:parseBoardWeekWindows(row.windows)}}).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  if(new Set(values.map(value=>value.id)).size!==values.length)return invalid()
  return values
}
export function parseBoardConfigurationFields(raw:unknown):BoardConfigurationFields {
  const value=object(raw,['timezone','isPublic','instructors','locations','services'])
  if(typeof value.timezone!=='string'||value.timezone.length>100||value.timezone!==value.timezone.trim()||!/^[A-Za-z0-9_+./-]+$/.test(value.timezone)||typeof value.isPublic!=='boolean')return invalid()
  try{new Intl.DateTimeFormat('en',{timeZone:value.timezone}).format(0)}catch{return invalid()}
  return{timezone:value.timezone,isPublic:value.isPublic,instructors:assignments(value.instructors,200),locations:assignments(value.locations,100),services:assignments(value.services,500)}
}
export function parseBoardConfigurationCommand(raw:unknown):BoardConfigurationCommand {
  const command=object(raw,['commandKey','intent']),intent=object(command.intent,['boardId','expectedBoardVersion','expectedVersion','value'])
  return{commandKey:parseAppointmentBoardCommandKey(command.commandKey),intent:{boardId:identifier(intent.boardId),expectedBoardVersion:integer(intent.expectedBoardVersion,1,2147483646),expectedVersion:integer(intent.expectedVersion,0,2147483646),value:parseBoardConfigurationFields(intent.value)}}
}
export function readBoardConfiguration(raw:unknown):BoardConfigurationView {
  const row=object(raw,['boardId','boardVersion','version','value']),value=parseBoardConfigurationFields(row.value)
  // A server receipt must already be canonical; do not silently change its evidence.
  if(!boardConfigurationEqual(value,row.value))return invalid()
  return{boardId:identifier(row.boardId),boardVersion:integer(row.boardVersion,1,2147483647),version:integer(row.version,1,2147483647),value}
}
export function readBoardConfigurationDisposition(raw:unknown):BoardConfigurationDisposition {
  const row=object(raw,['state','commandKey','intent','configuration']),commandKey=parseAppointmentBoardCommandKey(row.commandKey)
  if(row.state==='UNKNOWN'&&!Object.hasOwn(row,'intent')&&!Object.hasOwn(row,'configuration'))return{state:'UNKNOWN',commandKey}
  const {intent}=parseBoardConfigurationCommand({commandKey,intent:row.intent})
  if(row.state==='CLOSED'&&!Object.hasOwn(row,'configuration'))return{state:'CLOSED',commandKey,intent}
  if(row.state==='APPLIED'){
    const configuration=readBoardConfiguration(row.configuration)
    if(configuration.boardId!==intent.boardId||configuration.boardVersion!==intent.expectedBoardVersion||configuration.version!==intent.expectedVersion+1||!boardConfigurationEqual(configuration.value,intent.value))return invalid()
    return{state:'APPLIED',commandKey,intent,configuration}
  }
  return invalid()
}
