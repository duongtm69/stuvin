/** Declared HTTP protocol and tab-storage doubles. Actual route/PostgreSQL/browser gates are separate. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseAppointmentBoardCommand, type AppointmentBoardCommand } from '@stuvin/location/appointment-board-contract'
import { appointmentBoardsQuery, browserBoardStorage, clearPendingBoard, executeAppointmentBoard, fetchAppointmentBoards, lookupAppointmentBoard, readPendingBoard, storePendingBoard, type BoardScope } from '../lib/appointment-board-client'

const scope: BoardScope = {organizationId:'org_board',viewerUserId:'user_board',viewerSessionId:'session_board',origin:'https://studio.example.invalid'}
const command = (key='69f5615d-9f96-4924-9fd7-e7ef211e60f2'): AppointmentBoardCommand => parseAppointmentBoardCommand({commandKey:key,intent:{operation:'CREATE',id:'board_a',expectedVersion:0,value:{name:'STUVIN board',slotInterval:30,color:'#123ABC',serviceIds:[]}}})
const receipt = (input=command()) => ({state:'APPLIED',...input,board:{id:input.intent.id,name:'STUVIN board',slotInterval:30,color:'#123ABC',serviceIds:[],version:1,deletedAt:null}})
const memory = () => {
  const map = new Map<string,string>()
  return {map,getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value)},removeItem:(key:string)=>{map.delete(key)}}
}
afterEach(()=>vi.unstubAllGlobals())
describe('Board browser transport and durable per-tab intent', () => {
  it('pins organization, user and actual session on the same-origin request, with the caller abort signal', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({data:receipt()})); vi.stubGlobal('fetch',fetch)
    const signal = new AbortController().signal
    expect((await executeAppointmentBoard(scope,command(),signal)).state).toBe('APPLIED')
    expect(fetch).toHaveBeenCalledWith('/api/appointments/boards',expect.objectContaining({method:'POST',signal,credentials:'same-origin',cache:'no-store',headers:expect.objectContaining({
      'x-stuvin-expected-organization-id':scope.organizationId,'x-stuvin-expected-user-id':scope.viewerUserId,'x-stuvin-expected-session-id':scope.viewerSessionId,
    })}))
    expect(appointmentBoardsQuery(scope).queryKey).not.toEqual(appointmentBoardsQuery({...scope,viewerSessionId:'other_session'}).queryKey)
  })
  it.each(['EXECUTE','CLOSE','LOOKUP'] as const)('binds %s results to the submitted command key and exact normalized intent', async mode => {
    const input = command(), other = command('7f91f7b5-9734-4782-8585-8c02e86a418b')
    const differentIntent = {...input,intent:{...input.intent,id:'board_b'}}
    const invalid = [receipt(other),receipt(differentIntent),{state:'CLOSED',...differentIntent},{state:'UNKNOWN',commandKey:other.commandKey}]
    for (const data of invalid) {
      vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data})))
      const action = mode==='LOOKUP'?lookupAppointmentBoard(scope,input,new AbortController().signal):executeAppointmentBoard(scope,input,new AbortController().signal,mode==='CLOSE')
      await expect(action).rejects.toThrow()
    }
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data:{state:'CLOSED',...input}})))
    const result = mode==='LOOKUP'?await lookupAppointmentBoard(scope,input,new AbortController().signal):await executeAppointmentBoard(scope,input,new AbortController().signal,mode==='CLOSE')
    expect(result.state).toBe('CLOSED')
  })
  it('distinguishes a real empty list from permission, protocol and network failures', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({data:[]})))
    expect(await fetchAppointmentBoards(scope,new AbortController().signal)).toEqual([])
    for (const response of [Response.json({error:'Forbidden'},{status:403}),Response.json({data:null}),Response.json({data:[{}]})]) {
      vi.stubGlobal('fetch',vi.fn().mockResolvedValue(response));await expect(fetchAppointmentBoards(scope,new AbortController().signal)).rejects.toThrow()
    }
    vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('Declared protocol connection loss')))
    await expect(fetchAppointmentBoards(scope,new AbortController().signal)).rejects.toThrow()
  })
  it('uses sessionStorage, with independent pending journals for two browser tabs', () => {
    const tabA = memory(), tabB = memory(), sharedLocal = memory()
    vi.stubGlobal('window',{sessionStorage:tabA,localStorage:sharedLocal})
    expect(browserBoardStorage()).toBe(tabA)
    const a = command(), b = command('7f91f7b5-9734-4782-8585-8c02e86a418b')
    storePendingBoard(tabA,scope,a);storePendingBoard(tabB,scope,b)
    expect(readPendingBoard(tabA,scope)).toEqual(a);expect(readPendingBoard(tabB,scope)).toEqual(b)
    expect(sharedLocal.map.size).toBe(0)
    expect(()=>storePendingBoard(tabA,scope,b)).toThrow()
    expect(()=>clearPendingBoard(tabA,scope,b)).toThrow()
    expect(readPendingBoard(tabA,scope)).toEqual(a)
    clearPendingBoard(tabB,scope,b);expect(readPendingBoard(tabA,scope)).toEqual(a)
  })
  it('allows read-only restoration after session renewal while isolating another user, studio or origin', () => {
    const storage = memory(), input = command();storePendingBoard(storage,scope,input)
    expect(readPendingBoard(storage,{...scope,viewerSessionId:'new_actual_session'})).toEqual(input)
    for (const different of [{...scope,viewerUserId:'other'},{...scope,organizationId:'other'},{...scope,origin:'https://other.example.invalid'}]) expect(readPendingBoard(storage,different)).toBeNull()
    expect(readPendingBoard(storage,scope)).toEqual(input)
  })
  it('preserves malformed journals and fails before a new intent can overwrite them', () => {
    const storage = memory();storePendingBoard(storage,scope,command())
    const key = [...storage.map.keys()][0]!;storage.map.set(key,'{invalid')
    expect(()=>readPendingBoard(storage,scope)).toThrow();expect(()=>storePendingBoard(storage,scope,command())).toThrow()
    expect(storage.map.get(key)).toBe('{invalid')
  })
  it('requires successful storage read-back before dispatch is safe', () => {
    const broken = {getItem:()=>null,setItem:()=>{},removeItem:()=>{}}
    expect(()=>storePendingBoard(broken,scope,command())).toThrow('Chưa lưu được yêu cầu')
  })
})
