import type {NextRequest} from 'next/server'
import {z} from 'zod'
import {withTenantContext} from '@stuvin/db'
import {CustomerAppointmentPurchaseService,CustomerAppointmentPurchaseSchema,PortalDomainError} from '@stuvin/portal'
import type {CustomerAppointmentPurchaseView} from '@stuvin/api-client'
import {getTenantContext} from '@/lib/tenant'
import {hasSameRequestOrigin} from '@/lib/request-origin'
import {customerPurchaseAuthority,customerPurchaseError} from '@/lib/customer-package-purchase'

const service=new CustomerAppointmentPurchaseService()
const Input=CustomerAppointmentPurchaseSchema.extend({organizationId:z.string().trim().min(1).max(200)}).strict()
const headers={'Cache-Control':'private, no-store'}
async function authority(request:NextRequest,organizationId:string,write:boolean){
  const ctx=await customerPurchaseAuthority(request,organizationId,false),tenant=await getTenantContext()
  if(request.headers.has('x-stuvin-expected-session-id')&&request.headers.get('x-stuvin-expected-session-id')!==ctx.sessionId)
    throw new PortalDomainError('Phiên đăng nhập đã thay đổi. Vui lòng tải lại trang.','PURCHASE_SESSION_CHANGED',409)
  if(write&&!hasSameRequestOrigin(request)&&request.headers.get('origin')!=='stuvin://')throw new PortalDomainError('Nguồn yêu cầu không hợp lệ.','PURCHASE_ORIGIN_REQUIRED',403)
  if(tenant&&tenant.organizationId!==organizationId||['x-org-id','x-tenant-id','x-organization-id'].some(key=>request.headers.has(key)&&request.headers.get(key)!==organizationId))
    throw new PortalDomainError('Studio đã thay đổi. Vui lòng tải lại.','PURCHASE_CONTEXT_CHANGED',409)
  return ctx
}
async function view(ctx:Awaited<ReturnType<typeof authority>>,result:Awaited<ReturnType<typeof service.lookup>>):Promise<CustomerAppointmentPurchaseView>{
  const receipt=result.receipt
  const bank=receipt?.canPay&&receipt.currency==='VND'?await withTenantContext(ctx.organizationId,tx=>tx.paymentProviderAccount.findFirst({
    where:{organizationId:ctx.organizationId,provider:'SEPAY',isActive:true,bankCode:{not:null},bankAccount:{not:null}},select:{bankCode:true,bankAccount:true},
  })):null
  const amount=receipt?/^(\d{1,15})(?:\.0{1,4})?$/.exec(receipt.outstandingAmount)?.[1]:null
  // Use only configured bank identity. The studio name is not evidence of an account-holder name.
  const bankInfo=bank?.bankCode&&bank.bankAccount&&amount?{bankCode:bank.bankCode,bankAccount:bank.bankAccount}:null
  const qrUrl=bankInfo&&receipt?`https://img.vietqr.io/image/${encodeURIComponent(bankInfo.bankCode)}-${encodeURIComponent(bankInfo.bankAccount)}-compact2.png?${new URLSearchParams({amount:amount!,addInfo:receipt.paymentCode})}`:null
  return {...result,bankInfo,qrUrl}
}
function failure(error:unknown){
  const result=customerPurchaseError(error)
  if(result.status===401||result.status===403)return Response.json({error:result.status===401?'Vui lòng đăng nhập lại.':'Bạn không còn quyền truy cập thanh toán của lịch hẹn này.',code:result.status===401?'UNAUTHORIZED':'CUSTOMER_PAYMENT_ACCESS_DENIED'},{status:result.status,headers})
  result.headers.set('Cache-Control','private, no-store');return result
}
async function readBody(request:NextRequest){
  const reader=request.body?.getReader()
  if(!reader)throw new SyntaxError('Missing JSON body')
  const chunks:Uint8Array[]=[];let bytes=0
  try{
    while(true){
      const part=await reader.read();if(part.done)break
      bytes+=part.value.byteLength
      if(bytes>8192){await reader.cancel();throw new PortalDomainError('Yêu cầu quá lớn.','PURCHASE_BODY_TOO_LARGE',413)}
      chunks.push(part.value)
    }
  }finally{reader.releaseLock()}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}
export async function GET(request:NextRequest){
  try{
    const query=new URL(request.url).searchParams
    if(query.getAll('organizationId').length!==1||query.getAll('appointmentId').length!==1)throw new PortalDomainError('Lựa chọn lịch hẹn chưa hợp lệ.','INVALID_PURCHASE_SCOPE',400)
    const {organizationId,...input}=Input.parse(Object.fromEntries(query)),ctx=await authority(request,organizationId,false)
    return Response.json({data:await view(ctx,await service.lookup(ctx,input))},{headers})
  }catch(error){return failure(error)}
}
export async function POST(request:NextRequest){
  try{
    const {organizationId,...input}=Input.parse(await readBody(request)),ctx=await authority(request,organizationId,true)
    return Response.json({data:await view(ctx,await service.create(ctx,input))},{status:201,headers})
  }catch(error){return failure(error)}
}
