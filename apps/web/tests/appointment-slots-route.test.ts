/** Route/transport protocol only. Auth/feature adapters and service output are declared doubles; PostgreSQL is covered separately. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/customer/appointment-slots/route'

const {listDay,getSession,requireFeatureFlag}=vi.hoisted(()=>({listDay:vi.fn(),getSession:vi.fn(),requireFeatureFlag:vi.fn()}))
vi.mock('@stuvin/location/appointment-availability',()=>({AppointmentAvailabilityService:class{listDay(...args:unknown[]){return listDay(...args)}}}))
vi.mock('@stuvin/auth',()=>({auth:{api:{getSession}},ForbiddenError:class ForbiddenError extends Error{}}))
vi.mock('next/headers',()=>({headers:async()=>new Headers()}))
vi.mock('@/lib/feature-flags',()=>({requireFeatureFlag}))
vi.mock('@/lib/tenant',()=>({requireTenant:vi.fn()}))
const input={organizationId:'org-a',boardId:'board-a',expectedBoardVersion:1,expectedConfigurationVersion:2,serviceId:'service-a',instructorId:'instructor-a',locationId:'location-a',roomId:null,resourceIds:[],addons:[],date:'2030-11-03'}
const url='https://app.example.invalid/api/customer/appointment-slots'
const request=(body?:string|Uint8Array<ArrayBuffer>,headers?:Record<string,string>)=>new NextRequest(url,{method:'POST',...(body!==undefined?{body}:{}),headers:{'Content-Type':'application/json',...headers}})
beforeEach(()=>{listDay.mockReset().mockResolvedValue({organizationId:'org-a',slots:[]});getSession.mockReset().mockResolvedValue({user:{id:'customer-a'},session:{id:'session-a'}});requireFeatureFlag.mockReset().mockResolvedValue(undefined)})
describe('Live slot POST bounded body and current authority route contract',()=>{
  for(const body of [undefined,'','{','null','[]','true'])it(`returns controlled400 and private/no-store for malformed/empty payload ${String(body)}`,async()=>{
    const response=await POST(request(body))
    expect(response.status).toBe(400);expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await response.json()).toMatchObject({code:'APPOINTMENT_SLOTS_INPUT_INVALID'})
    expect(listDay).not.toHaveBeenCalled()
  })
  it('rejects actual streamed bytes beyond32KiB without trusting Content-Length',async()=>{
    const req=request('x'.repeat(32*1024+1));expect(req.headers.has('content-length')).toBe(false)
    const response=await POST(req)
    expect(response.status).toBe(400);expect(await response.json()).toMatchObject({code:'APPOINTMENT_SLOTS_INPUT_INVALID'});expect(listDay).not.toHaveBeenCalled()
  })
  it('rejects an oversized declared length and malformed UTF8',async()=>{
    for(const req of [request('{}',{'Content-Length':String(32*1024+1)}),request(new Uint8Array([0xc3,0x28]))]){
      const response=await POST(req);expect(response.status).toBe(400);expect(await response.json()).toMatchObject({code:'APPOINTMENT_SLOTS_INPUT_INVALID'})
    }
    expect(listDay).not.toHaveBeenCalled()
  })
  it('delegates only the body selection and actual current user/session/organization to the service',async()=>{
    const response=await POST(request(JSON.stringify(input)))
    expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await response.json()).toEqual({data:{organizationId:'org-a',slots:[]}})
    const {organizationId:ignored,...selection}=input;expect(ignored).toBe('org-a')
    expect(listDay).toHaveBeenCalledExactlyOnceWith({organizationId:'org-a',userId:'customer-a',sessionId:'session-a',actorKind:'PORTAL'},selection)
    expect(requireFeatureFlag.mock.calls).toEqual([['org-a','feature_appointments_enabled'],['org-a','feature_customer_portal_enabled']])
  })
  it('rejects missing sessions, foreign selectors and cross-origin requests before service execution',async()=>{
    getSession.mockResolvedValueOnce(null)
    expect((await POST(request(JSON.stringify(input)))).status).toBe(401)
    const foreign=new NextRequest(url+'?organizationId=org-b',{method:'POST',body:JSON.stringify(input),headers:{'Content-Type':'application/json'}})
    expect((await POST(foreign)).status).toBe(409)
    expect((await POST(request(JSON.stringify(input),{Origin:'https://foreign.example.invalid'}))).status).toBe(403)
    expect(listDay).not.toHaveBeenCalled()
  })
})
