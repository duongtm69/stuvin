'use client'
import {useRef,useState} from 'react'
import {useLocale} from 'next-intl'
import {customerBookingStatusLabel} from '@stuvin/api-client'
import {Button} from '@/components/ui/button'
import type {useCustomerAppointmentRecovery} from './use-customer-appointment-recovery'

export function CustomerAppointmentRecoveryPanel({recovery,onReleased,onViewBookings}:{recovery:ReturnType<typeof useCustomerAppointmentRecovery>;onReleased:()=>void;onViewBookings:()=>void}){
  const locale=useLocale(),isVi=locale!=='en'
  const [error,setError]=useState<string|null>(null),busy=useRef(false)
  const result=recovery.result
  const bookingDisabled=result?.state==='REVIEW'&&result.proof?.state==='UNBOUND_ACTIVE'&&!result.proof.bookingEnabled
  async function run(action:()=>Promise<unknown>,release=false){
    if(busy.current)return;busy.current=true;setError(null)
    try{await action();if(release)onReleased()}catch(value){setError(value instanceof Error?value.message:(isVi?'Chưa đối chiếu được yêu cầu. Vui lòng thử lại.':'Could not reconcile the request. Please try again.'))}
    finally{busy.current=false}
  }
  if(!recovery.contextReady||!recovery.loading&&result?.state==='EMPTY'&&!error)return null
  return <section className="grid gap-3 rounded-xl border border-[var(--border-default)] p-4" aria-label={isVi?'Khôi phục yêu cầu đặt lịch':'Recover booking request'}>
    {recovery.loading?<p role="status">{isVi?'Đang kiểm tra yêu cầu đã lưu…':'Checking saved request…'}</p>:result?.state==='RECORDED'?<><p role="status">{result.proof.matchesCommand&&result.proof.matchesIntent?(isVi?'Yêu cầu trước đã được ghi nhận: ':'Previous request was recorded: '):(isVi?'Đã có lịch liên quan, nhưng chưa đối chiếu khớp nội dung yêu cầu. Hãy kiểm tra lịch: ':'A related booking exists, but details could not be matched. Please check your bookings: ')}{customerBookingStatusLabel(result.proof.status)}{result.proof.removed?(isVi?' · Đã được studio gỡ khỏi lịch':' · Removed from schedule by studio'):''}.</p><Button variant="secondary" onClick={onViewBookings}>{isVi?'Xem lịch đặt':'View bookings'}</Button><Button variant="secondary" onClick={()=>void run(recovery.release,true)}>{isVi?'Đã xem kết quả, chuẩn bị yêu cầu mới':'Reviewed result, prepare new request'}</Button></>:result?.state==='EXPIRED'||result?.state==='CLOSED'?<><p role="status">{isVi?'Yêu cầu cũ đã kết thúc và chưa tạo lịch hẹn.':'The previous request has ended without creating an appointment.'}</p><Button variant="secondary" onClick={()=>void run(recovery.release,true)}>{isVi?'Chuẩn bị yêu cầu mới':'Prepare new request'}</Button></>:result?.state==='PENDING'?<p role="status">{isVi?'Đã khôi phục nội dung yêu cầu trước. Chưa thấy kết quả được ghi nhận; bạn có thể gửi lại cùng yêu cầu.':'Previous request restored. No recorded result yet; you may resubmit the same request.'}</p>:result?.state==='UNAVAILABLE'?<p role="alert">{isVi?'Chưa truy cập được lưu trữ khôi phục. Hệ thống chưa gửi yêu cầu đặt lịch mới. Hãy bật lưu trữ trình duyệt và kiểm tra lại.':'Recovery storage is unavailable. No new booking request was sent. Please enable browser storage and try again.'}</p>:result?.state==='REVIEW'?<p role="alert">{bookingDisabled?(isVi?'Studio đang tạm dừng đặt lịch mới. Bạn vẫn có thể kiểm tra kết quả hoặc kết thúc yêu cầu đang chờ.':'The studio has paused new bookings. You can still check the result or close the pending request.'):(isVi?'Yêu cầu cũ cần được đối chiếu. Hệ thống giữ mã yêu cầu và chưa gửi yêu cầu thay thế.':'Previous request requires review. The system kept your request ID and did not send a replacement.')}</p>:<p role="alert">{isVi?'Chưa xác nhận được kết quả yêu cầu cũ. Hãy kiểm tra với máy chủ trước khi tiếp tục.':'Could not confirm the previous request result. Please check with the server before continuing.'}</p>}
    {!recovery.loading&&result?.state!=='EMPTY'&&<Button variant="secondary" onClick={()=>void run(()=>recovery.check())}>{isVi?'Kiểm tra yêu cầu':'Check request'}</Button>}
    {!recovery.loading&&result&&'command'in result&&result.command.quoteId&&result.command.quoteHash&&!['RECORDED','EXPIRED','CLOSED'].includes(result.state)&&<Button variant="secondary" onClick={()=>{
      if(window.confirm(isVi?'Hệ thống sẽ kiểm tra yêu cầu cũ. Nếu lịch đã tạo, kết quả sẽ được hiển thị. Nếu chưa tạo, yêu cầu cũ sẽ được kết thúc để bạn chỉnh sửa.':'The system will check the previous request. If a booking was created, it will be shown. Otherwise, the pending request will be closed so you can edit.'))void run(()=>recovery.closeAndRelease(),true)
    }}>{isVi?'Kiểm tra và kết thúc yêu cầu đang chờ':'Check and close pending request'}</Button>}
    {!recovery.loading&&result?.state==='REVIEW'&&<Button variant="secondary" onClick={onViewBookings}>{isVi?'Xem lịch để đối chiếu với studio':'View bookings to verify with studio'}</Button>}
    {(error||recovery.message)&&<p role="alert">{error??recovery.message}</p>}
  </section>
}
