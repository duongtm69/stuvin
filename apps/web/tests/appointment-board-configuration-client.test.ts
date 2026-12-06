/** Declared HTTP/tab-storage doubles only. Native PostgreSQL and browser evidence remain separate. */
import {afterEach,describe,expect,it,vi} from 'vitest'
import {parseBoardConfigurationCommand,type BoardConfigurationCommand} from '@stuvin/location/appointment-board-configuration-contract'
import {parseAppointmentBoardCommand} from '@stuvin/location/appointment-board-contract'
import {storePendingBoard,type BoardScope} from '../lib/appointment-board-client'
import {
  boardConfigurationQuery,boardConfigurationOptionsQuery,fetchBoardConfiguration,fetchBoardConfigurationOptions,
  executeBoardConfiguration,lookupBoardConfiguration,readPendingBoardConfiguration,
  storePendingBoardConfiguration,clearPendingBoardConfiguration,
} from '../lib/appointment-board-configuration-client'
const scope:BoardScope={organizationId:'org_config',viewerUserId:'user_config',viewerSessionId:'session_config',origin:'https://studio.example.invalid'}
const command=(key='69f5615d-9f96-4924-9fd7-e7ef211e60f2'):BoardConfigurationCommand=>parseBoardConfigurationCommand({commandKey:key,intent:{boardId:'board_a',expectedBoardVersion:2,expectedVersion:0,value:{timezone:'Asia/Ho_Chi_Minh',isPublic:true,instructors:[{id:'teacher_a',windows:[]}],locations:[],services:[]}}})
const view=(input=command())=>({boardId:input.intent.boardId,boardVersion:input.intent.expectedBoardVersion,version:input.intent.expectedVersion+1,value:input.intent.value})
const receipt=(input=command())=>({state:'APPLIED',...input,configuration:view(input)})
const signal=()=>new AbortController().signal
const memory=()=>{const map=new Map<string,string>();return{map,getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value)},removeItem:(key:string)=>{map.delete(key)}}}
const optionData=()=>({organizationTimezone:'Asia/Ho_Chi_Minh',instructors:[{id:'teacher_a',name:'STUVIN teacher',active:true}],locations:[],services:[]})
afterEach(()=>vi.unstubAllGlobals())
describe('Board configuration protocol and separate durable journal',()=>{
 it('pins POST and every cache key to the current organization, actor and actual session',async()=>{
  const fetch=vi.fn().mockResolvedValue(Response.json({data:receipt()}));vi.stubGlobal('fetch',fetch)
  const abortSignal=signal();expect((await executeBoardConfiguration(scope,command(),abortSignal)).state).toBe('APPLIED')
  expect(fetch).toHaveBeenCalledWith('/api/appointments/boards/board_a/configuration',expect.objectContaining({method:'POST',signal:abortSignal,credentials:'same-origin',cache:'no-store',body:JSON.stringify(command()),headers:expect.objectContaining({'x-stuvin-expected-organization-id':scope.organizationId,'x-stuvin-expected-user-id':scope.viewerUserId,'x-stuvin-expected-session-id':scope.viewerSessionId})}))
  const renewed={...scope,viewerSessionId:'renewed'}
  expect(boardConfigurationQuery(scope,'board_a').queryKey).not.toEqual(boardConfigurationQuery(renewed,'board_a').queryKey)
  expect(boardConfigurationOptionsQuery(scope).queryKey).not.toEqual(boardConfigurationOptionsQuery(renewed).queryKey)
  expect(boardConfigurationQuery(scope,'board_a').queryKey).not.toEqual(boardConfigurationQuery(scope,'board_b').queryKey)
 })
 it.each(['EXECUTE','CLOSE','LOOKUP'] as const)('rejects a valid %s receipt for another key or assignment intent',async mode=>{
  const input=command(),otherKey=command('7f91f7b5-9734-4782-8585-8c02e86a418b'),otherIntent={...input,intent:{...input.intent,value:{...input.intent.value,isPublic:false}}}
  for(const data of [receipt(otherKey),receipt(otherIntent),{state:'CLOSED',...otherIntent},{state:'UNKNOWN',commandKey:otherKey.commandKey}]){
   vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data})))
   await expect(mode==='LOOKUP'?lookupBoardConfiguration(scope,input,signal()):executeBoardConfiguration(scope,input,signal(),mode==='CLOSE')).rejects.toThrow()
  }
  const fetch=vi.fn().mockResolvedValue(Response.json({data:{state:'CLOSED',...input}}));vi.stubGlobal('fetch',fetch)
  expect((await(mode==='LOOKUP'?lookupBoardConfiguration(scope,input,signal()):executeBoardConfiguration(scope,input,signal(),mode==='CLOSE'))).state).toBe('CLOSED')
  expect(fetch.mock.calls[0]?.[0]).toBe(mode==='LOOKUP'?'/api/appointments/boards/configuration-commands?commandKey='+input.commandKey:mode==='CLOSE'?'/api/appointments/boards/configuration-commands':'/api/appointments/boards/board_a/configuration')
 })
 it('distinguishes absent configuration from wrong-Board, malformed, denied and missing envelopes',async()=>{
  const data={boardId:'board_a',boardVersion:3,configuration:null}
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data})));expect(await fetchBoardConfiguration(scope,'board_a',signal())).toEqual(data)
  const old={...data,configuration:view()};vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data:old})));expect(await fetchBoardConfiguration(scope,'board_a',signal())).toEqual(old)
  for(const body of [{data:{...data,boardId:'board_b'}},{data:{...data,configuration:{...view(),boardId:'board_b'}}},{data:{...data,boardVersion:1,configuration:view()}},{data:{...data,configuration:undefined}},{}, {data:null}]){
   vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(body)));await expect(fetchBoardConfiguration(scope,'board_a',signal())).rejects.toThrow()
  }
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({error:'Forbidden'},{status:403})));await expect(fetchBoardConfiguration(scope,'board_a',signal())).rejects.toMatchObject({status:403})
 })
 it('requires real option lists, valid timezone, unique IDs and explicit active flags',async()=>{
  const data=optionData();vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data})));expect(await fetchBoardConfigurationOptions(scope,signal())).toEqual(data)
  for(const invalid of [{...data,organizationTimezone:'Invalid/Nowhere'},{...data,instructors:[data.instructors[0],data.instructors[0]]},{...data,locations:null},{...data,services:[{id:'s',name:'STUVIN service'}]},{...data,instructors:[{...data.instructors[0],active:'true'}]}]){
   vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data:invalid})));await expect(fetchBoardConfigurationOptions(scope,signal())).rejects.toThrow()
  }
 })
 it('preserves one exact pending command across a declared response loss, then reconciles without replacing it',async()=>{
  const storage=memory(),input=command();storePendingBoardConfiguration(storage,scope,input)
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('Declared protocol response loss')))
  await expect(executeBoardConfiguration(scope,input,signal())).rejects.toThrow();expect(readPendingBoardConfiguration(storage,scope)).toEqual(input)
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data:receipt(input)})))
  expect(await lookupBoardConfiguration(scope,input,signal())).toEqual(receipt(input))
  clearPendingBoardConfiguration(storage,scope,input);expect(readPendingBoardConfiguration(storage,scope)).toBeNull()
 })
 it('keeps configuration separate from Board CRUD and another tab, while allowing the same actor to recover after session renewal',()=>{
  const a=memory(),b=memory(),input=command(),other=command('7f91f7b5-9734-4782-8585-8c02e86a418b')
  const crud=parseAppointmentBoardCommand({commandKey:input.commandKey,intent:{operation:'DELETE',id:'board_a',expectedVersion:2}})
  storePendingBoard(a,scope,crud);storePendingBoardConfiguration(a,scope,input);storePendingBoardConfiguration(b,scope,other)
  expect(a.map.size).toBe(2);expect(readPendingBoardConfiguration(a,{...scope,viewerSessionId:'renewed'})).toEqual(input);expect(readPendingBoardConfiguration(b,scope)).toEqual(other)
  for(const different of [{...scope,organizationId:'another'},{...scope,viewerUserId:'another'},{...scope,origin:'https://another.example.invalid'}])expect(readPendingBoardConfiguration(a,different)).toBeNull()
  expect(()=>storePendingBoardConfiguration(a,scope,other)).toThrow();expect(()=>clearPendingBoardConfiguration(a,scope,other)).toThrow()
  clearPendingBoardConfiguration(a,scope,input);expect(a.map.size).toBe(1)
 })
 it('preserves corrupt storage and requires successful read-back before dispatch',()=>{
  const storage=memory();storePendingBoardConfiguration(storage,scope,command());const key=[...storage.map.keys()][0]!
  storage.map.set(key,'{corrupt');expect(()=>readPendingBoardConfiguration(storage,scope)).toThrow();expect(()=>storePendingBoardConfiguration(storage,scope,command())).toThrow();expect(storage.map.get(key)).toBe('{corrupt')
  const broken={getItem:()=>null,setItem:()=>{},removeItem:()=>{}}
  expect(()=>storePendingBoardConfiguration(broken,scope,command())).toThrow('Chưa lưu được yêu cầu')
 })
})
