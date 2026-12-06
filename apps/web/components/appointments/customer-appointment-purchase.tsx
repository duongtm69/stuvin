'use client'

import {useEffect,useRef,useState} from 'react'
import {useLocale} from 'next-intl'
import Image from 'next/image'
import {z} from 'zod'
import {useQueryClient} from '@tanstack/react-query'
import {customerBookingStatusLabel,type CustomerAppointmentPurchaseView} from '@stuvin/api-client'
import {customerAppointmentRequest} from '@/lib/customer-appointment-request'
import {studioScopeHeaders} from '@/lib/studio-scope-contract'
import {formatMoney} from '@/lib/money'
import {Button} from '@/components/ui/button'
import {CustomerAppointmentDialog} from './customer-appointment-dialog'

const text=z.string().max(1000),amount=z.string().regex(/^-?\d+\.\d{4}$/),currency=z.string().regex(/^[A-Z]{3}$/)
const View:z.ZodType<CustomerAppointmentPurchaseView>=z.object({
  organizationId:text,viewerUserId:text,viewerSessionId:text,appointmentId:text,appointmentStatus:text,totalAmount:amount.nullable(),currency:currency.nullable(),
  state:z.enum(['UNPAID','AWAITING_APPROVAL','NO_PAYMENT_REQUIRED','NOT_PAYABLE','PENDING','PAID','CANCELLED','REVIEW']),canStart:z.boolean(),message:text,
  receipt:z.object({checkoutSessionId:text,invoiceId:text,status:text,invoiceStatus:text,totalAmount:amount,currency,outstandingAmount:amount,
    capturedAmount:amount,refundedAmount:amount,paymentCode:text,canPay:z.boolean(),requiresReview:z.boolean(),fulfilled:z.boolean()}).strict().nullable(),
  qrUrl:z.string().max(2000).nullable(),bankInfo:z.object({bankCode:text,bankAccount:text}).strict().nullable(),
}).strict()
interface PurchaseScope{organizationId:string;viewerUserId:string;sessionId:string;appointmentId:string}

/** Reads never create an obligation. Create is a server-derived operation for this exact appointment. */
export function CustomerAppointmentPurchase({scope,title,onClose}:{scope:PurchaseScope;title:string;onClose:()=>void}){
  const locale=useLocale(),isVi=locale!=='en'
  const queryClient=useQueryClient(),key=JSON.stringify([scope.organizationId,scope.viewerUserId,scope.sessionId,scope.appointmentId])
  const current=useRef(key);current.current=key
  const active=useRef(false),flight=useRef(false),controller=useRef<AbortController|null>(null)
  const sequence=useRef(0)
  const [snapshot,setSnapshot]=useState<{key:string;data:CustomerAppointmentPurchaseView|null;verified:boolean}>({key,data:null,verified:false})
  const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null)
  const data=snapshot.key===key?snapshot.data:null,verified=snapshot.key===key&&snapshot.verified&&!busy
  const run=useRef<(create?:boolean)=>Promise<void>>(async()=>{})
  run.current=async(create=false)=>{
    if(flight.current||!active.current)return
    const captured=key,request=new AbortController(),attempt=++sequence.current;flight.current=true;controller.current=request
    setBusy(true);setError(null);setSnapshot(previous=>({...previous,verified:false}))
    const ownsAttempt=()=>active.current&&current.current===captured&&sequence.current===attempt&&controller.current===request
    const fresh=()=>ownsAttempt()&&!request.signal.aborted&&navigator.onLine&&document.visibilityState==='visible'
    try{
      if(!navigator.onLine||document.visibilityState==='hidden')throw new Error('Vui lòng mở lại trang và kết nối mạng để kiểm tra thanh toán.')
      const read=async(method:'GET'|'POST')=>{
        const query=new URLSearchParams({organizationId:scope.organizationId,appointmentId:scope.appointmentId})
        const {response,result}=await customerAppointmentRequest<{data?:unknown;error?:string}>('/api/customer/appointment-purchases'+(method==='GET'?'?'+query:''),{
          method,signal:request.signal,cache:'no-store',headers:{...studioScopeHeaders(scope),'x-stuvin-expected-session-id':scope.sessionId,'Content-Type':'application/json'},
          ...(method==='POST'?{body:JSON.stringify({organizationId:scope.organizationId,appointmentId:scope.appointmentId})}:{}),
        })
        if(!response.ok)throw new Error(result.error??'Chưa kiểm tra được đơn thanh toán.')
        const parsed=View.safeParse(result.data)
        if(!parsed.success)throw new Error('Phản hồi chưa được xác nhận. Vui lòng kiểm tra lại đơn thanh toán.')
        const value=parsed.data
        if(value.organizationId!==scope.organizationId||value.viewerUserId!==scope.viewerUserId||value.viewerSessionId!==scope.sessionId||value.appointmentId!==scope.appointmentId)throw new Error('Kết quả không thuộc lịch hẹn hoặc phiên đăng nhập đang xem.')
        if(value.canStart&&(value.state!=='UNPAID'||value.receipt)||value.receipt?.canPay&&value.state!=='PENDING')throw new Error('Trạng thái đơn cần được studio kiểm tra.')
        if(value.qrUrl){
          const url=new URL(value.qrUrl),receipt=value.receipt,bank=value.bankInfo,integer=receipt?/^(\d{1,15})\.0000$/.exec(receipt.outstandingAmount)?.[1]:null
          if(!receipt?.canPay||receipt.currency!=='VND'||!bank||!integer||integer==='0'||url.protocol!=='https:'||url.hostname!=='img.vietqr.io'||url.port||url.username||url.password||url.hash
            ||url.pathname!==`/image/${encodeURIComponent(bank.bankCode)}-${encodeURIComponent(bank.bankAccount)}-compact2.png`
            ||url.searchParams.get('amount')!==integer||url.searchParams.get('addInfo')!==receipt.paymentCode)throw new Error('Thông tin mã thanh toán cần được studio kiểm tra.')
        }else if(value.bankInfo)throw new Error('Thông tin ngân hàng cần được studio kiểm tra.')
        return value
      }
      let value=await read('GET')
      if(!fresh())return
      if(create&&value.canStart){
        const saved=await read('POST')
        if(!fresh())return
        value=await read('GET')
        if(saved.receipt&&value.receipt?.invoiceId!==saved.receipt.invoiceId)throw new Error('Chưa đối chiếu được kết quả tạo đơn. Hãy kiểm tra lại đơn hiện có.')
      }
      if(!fresh())return
      setSnapshot({key:captured,data:value,verified:true})
      if(value.state==='PAID')void queryClient.invalidateQueries({queryKey:['customer-bookings']})
    }catch(reason){if(ownsAttempt()){setSnapshot({key:captured,data:null,verified:false});setError(reason instanceof Error?reason.message:'Chưa xác định được kết quả. Hãy kiểm tra lại đơn thanh toán.')}}
    finally{if(ownsAttempt()){flight.current=false;setBusy(false);controller.current=null}}
  }
  useEffect(()=>{
    active.current=true;void run.current()
    const refresh=()=>{
      setSnapshot(previous=>({...previous,verified:false}))
      if(document.visibilityState==='hidden'||!navigator.onLine){controller.current?.abort();controller.current=null;sequence.current++;flight.current=false;setBusy(false);setError('Thông tin thanh toán đang ẩn. Kết nối mạng và kiểm tra lại trước khi thanh toán.')}
      if(document.visibilityState==='visible'&&navigator.onLine)void run.current()
    }
    window.addEventListener('focus',refresh);window.addEventListener('online',refresh);window.addEventListener('offline',refresh);document.addEventListener('visibilitychange',refresh)
    const timer=window.setInterval(refresh,15000)
    return()=>{active.current=false;sequence.current++;controller.current?.abort();flight.current=false;window.clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);window.removeEventListener('offline',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[key])
  const receipt=verified?data?.receipt:null
  return <CustomerAppointmentDialog label={isVi?'Thanh toán lịch hẹn':'Appointment payment'} size="md" onClose={onClose}>
    <section className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--border-default)] p-4"><div><h2 className="font-semibold">{isVi?'Thanh toán lịch hẹn':'Appointment payment'}</h2><p className="text-sm">{title}</p></div><Button variant="secondary" onClick={onClose}>{isVi?'Đóng':'Close'}</Button></header>
      <div className="grid min-h-0 gap-4 overflow-y-auto p-4 text-sm">
        {busy&&<p role="status">{isVi?'Đang kiểm tra đơn thanh toán…':'Checking payment order…'}</p>}
        {error&&<p role="alert">{error} {isVi?'Chưa gửi yêu cầu thay thế. Hãy kiểm tra lại đơn hiện có.':'No replacement request was sent. Please check the existing order.'}</p>}
        {verified&&data&&<>
          <p>{isVi?'Trạng thái lịch:':'Booking status:'} {customerBookingStatusLabel(data.appointmentStatus)}</p>
          <p role="status">{data.message}</p>
          {data.totalAmount!==null&&data.currency&&<p>{isVi?'Giá lịch hẹn:':'Appointment price:'} <strong>{formatMoney(data.totalAmount,data.currency)}</strong></p>}
          {receipt&&<dl className="grid gap-2"><div><dt>{isVi?'Mã đơn':'Invoice ID'}</dt><dd className="break-all">{receipt.invoiceId}</dd></div><div><dt>{isVi?'Tổng tiền trên đơn':'Order total'}</dt><dd>{formatMoney(receipt.totalAmount,receipt.currency)}</dd></div><div><dt>{isVi?'Đã ghi nhận thu':'Captured amount'}</dt><dd>{formatMoney(receipt.capturedAmount,receipt.currency)}</dd></div><div><dt>{isVi?'Còn phải thanh toán':'Outstanding balance'}</dt><dd>{formatMoney(receipt.outstandingAmount,receipt.currency)}</dd></div></dl>}
          {receipt?.canPay&&<>
            {data.qrUrl&&data.bankInfo?<><Image unoptimized src={data.qrUrl} alt={isVi?'Mã VietQR thanh toán lịch hẹn':'VietQR appointment payment code'} width={224} height={224} className="mx-auto rounded-lg"/><p className="break-all">{isVi?'Ngân hàng:':'Bank:'} {data.bankInfo.bankCode} · {isVi?'Số tài khoản:':'Account number:'} {data.bankInfo.bankAccount}</p><p className="break-all">{isVi?'Nội dung chuyển khoản:':'Transfer memo:'} <strong>{receipt.paymentCode}</strong></p></>:<p>{isVi?`Vui lòng liên hệ studio để thanh toán bằng phương thức được hỗ trợ cho ${receipt.currency}.`:`Please contact the studio to pay using a supported method for ${receipt.currency}.`}</p>}
            <p>{isVi?'Thông tin được đọc lại định kỳ. Trước khi chuyển khoản, kiểm tra đúng số tiền còn lại và người nhận trên ứng dụng ngân hàng.':'Payment status refreshes automatically. Before transferring, verify the exact remaining balance and recipient in your banking app.'}</p>
          </>}
          {data.canStart&&<Button onClick={()=>void run.current(true)}>{isVi?'Tạo đơn và xem hướng dẫn':'Create order & view instructions'}</Button>}
        </>}
        <Button variant="secondary" disabled={busy} onClick={()=>void run.current()}>{isVi?'Kiểm tra thanh toán':'Check payment status'}</Button>
      </div>
    </section>
  </CustomerAppointmentDialog>
}
