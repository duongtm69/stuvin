import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {isExactAppointmentCommandReceipt,reconcileAppointmentCommand,type PendingAppointmentCommand,type ReconciledAppointmentCommand} from '@stuvin/api-client'
import {authService} from './auth'
import {createOperationId} from './idempotency'
import {mobileApiClient} from './api'
import {customerAppointmentNativeStore} from './appointment-command-storage'

export function useAppointmentCommandRecovery(scope:string,organizationId:string|null){
  const userId=authService.getCurrentUser()?.id??null
  const store=useMemo(()=>userId&&organizationId?customerAppointmentNativeStore(userId,organizationId):null,[userId,organizationId])
  const current=useRef(scope);current.current=scope
  const [snapshot,setSnapshot]=useState<{scope:string;result:ReconciledAppointmentCommand|null;loading:boolean}>({scope:'',result:null,loading:true})
  const [message,setMessage]=useState<string|null>(null),[retryKey,setRetryKey]=useState<string|null>(null)
  const sequence=useRef(0),controller=useRef<AbortController|null>(null)
  const previous=useRef<{store:NonNullable<typeof store>;userId:string|null}|null>(null)
  const fresh=useCallback((captured:string)=>{
    const actual=`${authService.getCurrentUser()?.id??''}:${authService.getActiveTenantId()??''}:${authService.getActiveGeneration()}`
    if(current.current!==captured||actual!==captured||authService.getCurrentUser()?.id!==userId||authService.getActiveTenantId()!==organizationId)throw new Error('Tài khoản hoặc studio đã thay đổi. Vui lòng mở lại yêu cầu hiện tại.')
  },[userId,organizationId])
  const check=useCallback(async(closeUnbound=false)=>{
    if(!store||!userId||!organizationId)throw new Error('Phiên khôi phục yêu cầu chưa sẵn sàng.')
    const captured=scope,run=++sequence.current;controller.current?.abort();const request=new AbortController();controller.current=request
    setSnapshot(previous=>({scope:captured,result:previous.scope===captured?previous.result:null,loading:true}));setMessage(null)
    try{
      const result=await reconcileAppointmentCommand(store,async command=>{
        fresh(captured)
        return mobileApiClient.portal.appointmentRecovery({organizationId:command.organizationId,quoteId:command.quoteId!,quoteHash:command.quoteHash!,commandKey:command.key,payload:command.payload??null,action:closeUnbound?'CLOSE_UNBOUND':'CHECK'},{signal:request.signal})
      })
      fresh(captured)
      if(request.signal.aborted||run!==sequence.current)throw new Error('APPOINTMENT_RECOVERY_SCOPE_CHANGED')
      setSnapshot({scope:captured,result,loading:false});return result
    }finally{if(current.current===captured&&run===sequence.current)setSnapshot(previous=>({...previous,loading:false}))}
  },[store,scope,userId,organizationId,fresh])
  useEffect(()=>{
    const prior=previous.current;previous.current=store?{store,userId}:null
    const captured=scope;setRetryKey(null);setMessage(null);setSnapshot({scope:captured,result:null,loading:true})
    void(async()=>{
      if(prior&&prior.userId!==userId)await prior.store.redact('SESSION_CHANGED')
      if(current.current===captured&&store&&userId&&organizationId)await check()
    })().catch(()=>{if(current.current===captured)setMessage('Chưa khôi phục được yêu cầu. Vui lòng kiểm tra lại trước khi đặt lịch.')})
    return()=>{sequence.current++;controller.current?.abort()}
  },[store,scope,userId,organizationId,check])
  const result=snapshot.scope===scope?snapshot.result:null,loading=snapshot.scope!==scope||snapshot.loading
  const commandForPost=useCallback(async(payload?:string):Promise<PendingAppointmentCommand>=>{
    if(!store)throw new Error('Chưa có lưu trữ an toàn để khôi phục yêu cầu.')
    const captured=scope,result=await check()
    if(result.state==='PENDING'){
      if(payload!==undefined&&payload!==result.command.payload)throw new Error('Đã khôi phục yêu cầu cũ với nội dung khác biểu mẫu. Hãy kiểm tra và gửi lại cùng yêu cầu hoặc kết thúc yêu cầu cũ trước khi chỉnh sửa.')
      return result.command
    }
    if(result.state!=='EMPTY'||payload===undefined)throw new Error('Yêu cầu cũ cần được đối chiếu hoặc kết thúc trước khi gửi yêu cầu mới.')
    fresh(captured)
    // The operation key is generated only for a verified empty durable store.
    const key=retryKey??createOperationId('appointment')
    const command=await store.begin(key,payload)
    fresh(captured)
    setSnapshot({scope:captured,result:{state:'LOOKUP_UNAVAILABLE',command},loading:false});return command
  },[store,scope,check,fresh,retryKey])
  const clear=useCallback(async(verified:ReconciledAppointmentCommand)=>{
    if(!store||!['RECORDED','EXPIRED','CLOSED'].includes(verified.state))throw new Error('Chưa có kết quả xác nhận để kết thúc yêu cầu.')
    if(verified.state!=='RECORDED'&&verified.state!=='EXPIRED'&&verified.state!=='CLOSED')return
    const captured=scope
    if(!await store.clearResolved(verified.command,verified.proof))throw new Error('Chưa cập nhật được lưu trữ khôi phục. Không gửi yêu cầu mới.')
    fresh(captured);setRetryKey(verified.state==='RECORDED'?null:verified.command.key);setSnapshot({scope:captured,result:{state:'EMPTY'},loading:false});setMessage(null)
  },[store,scope,fresh])
  const release=useCallback(async()=>clear(await check()),[clear,check])
  const closeAndRelease=useCallback(async()=>{const verified=await check(true);if(verified.state==='RECORDED')return verified;await clear(verified);return verified},[check,clear])
  const finish=useCallback(async(appointmentId:string)=>{const verified=await check();if(verified.state!=='RECORDED'||!isExactAppointmentCommandReceipt(verified.proof,appointmentId))throw new Error('Chưa đối chiếu được kết quả lịch hẹn. Vui lòng kiểm tra yêu cầu cũ.');await clear(verified);return verified.proof},[check,clear])
  return{result,loading,message,canCreate:!loading&&result?.state==='EMPTY',canRetry:!loading&&(result?.state==='PENDING'||result?.state==='LOOKUP_UNAVAILABLE'&&result.command.state==='PENDING'),commandForPost,check,release,closeAndRelease,finish}
}
