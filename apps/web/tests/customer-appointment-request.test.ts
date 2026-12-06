/** Declared transport-only fixtures; no runtime catalog, customer, payment or API business data. */
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {customerAppointmentRequest} from '../lib/customer-appointment-request'
function untilAbort(signal:AbortSignal):Promise<never> {
  return new Promise((_,reject)=>{
    const abort=()=>reject(new DOMException('Aborted','AbortError'))
    if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true})
  })
}
beforeEach(()=>vi.useFakeTimers())
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})
describe('bounded customer appointment transport',()=>{
  it('ends a header wait without automatically sending a replacement',async()=>{
    const transport=vi.fn((_url:string,init:RequestInit)=>untilAbort(init.signal!));vi.stubGlobal('fetch',transport)
    const result=customerAppointmentRequest('/test-transport',{method:'POST',body:'exact-command-body'});const rejected=expect(result).rejects.toThrow('Chưa nhận được phản hồi đầy đủ')
    await vi.advanceTimersByTimeAsync(20_000);await rejected;expect(transport).toHaveBeenCalledTimes(1)
  })
  it('keeps the deadline active while the response body has not completed',async()=>{
    const transport=vi.fn(async(_url:string,init:RequestInit)=>({ok:true,status:200,json:()=>untilAbort(init.signal!)}));vi.stubGlobal('fetch',transport)
    const result=customerAppointmentRequest('/test-transport',{method:'POST'});const rejected=expect(result).rejects.toThrow('Chưa nhận được phản hồi đầy đủ')
    await vi.advanceTimersByTimeAsync(20_000);await rejected;expect(transport).toHaveBeenCalledTimes(1)
  })
  it('honors caller cancellation while reading a body',async()=>{
    const parent=new AbortController();vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>({ok:true,json:()=>untilAbort(init.signal!)})))
    const result=customerAppointmentRequest('/test-transport',{signal:parent.signal});const rejected=expect(result).rejects.toThrow('Chưa nhận được phản hồi đầy đủ')
    await Promise.resolve();parent.abort();await rejected
  })
  it('does not send a request whose caller is already cancelled',async()=>{
    const parent=new AbortController(),transport=vi.fn();parent.abort();vi.stubGlobal('fetch',transport)
    await expect(customerAppointmentRequest('/test-transport',{signal:parent.signal})).rejects.toThrow('Chưa nhận được phản hồi đầy đủ');expect(transport).not.toHaveBeenCalled()
  })
  it('returns a complete HTTP error response for the caller to interpret',async()=>{
    const response=new Response(JSON.stringify({error:'DECLARED_TEST_CONFLICT'}),{status:409});vi.stubGlobal('fetch',vi.fn(async()=>response))
    const result=await customerAppointmentRequest<{error:string}>('/test-transport');expect(result.response.status).toBe(409);expect(result.result.error).toBe('DECLARED_TEST_CONFLICT')
  })
})
