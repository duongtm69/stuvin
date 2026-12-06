'use client'
import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {isExactAppointmentCommandReceipt,reconcileAppointmentCommand,type AppointmentCommandMarker,type PendingAppointmentCommand,type ReconciledAppointmentCommand} from '@stuvin/api-client'
import {customerAppointmentRequest,withAppointmentRequestDeadline} from '@/lib/customer-appointment-request'
import {authClient} from '@/lib/auth-client'
import {customerAppointmentBrowserStore} from '@/lib/customer-appointment-storage'

export function useCustomerAppointmentRecovery(userId:string|null,sessionId:string|null,organizationId:string,enabled:boolean){
  const environmentId=typeof window==='undefined'?'':window.location.origin
  const scope=userId&&sessionId&&organizationId&&environmentId?JSON.stringify([environmentId,userId,sessionId,organizationId]):null
  const authScope=userId&&sessionId?JSON.stringify([environmentId,userId,sessionId]):null
  const current=useRef(scope);current.current=scope
  const active=useRef(enabled);active.current=enabled
  const store=useMemo(()=>userId&&organizationId&&environmentId?customerAppointmentBrowserStore({environmentId,userId,organizationId}):null,[environmentId,userId,organizationId])
  const [snapshot,setSnapshot]=useState<{scope:string|null;result:ReconciledAppointmentCommand|null;loading:boolean}>({scope:null,result:null,loading:true})
  const [message,setMessage]=useState<string|null>(null),[retryKey,setRetryKey]=useState<string|null>(null)
  const sequence=useRef(0),controller=useRef<AbortController|null>(null)
  const previous=useRef<{store:NonNullable<typeof store>;authScope:string|null}|null>(null)
  const fresh=useCallback(async(captured:string,parent?:AbortSignal)=>{
    const session=await withAppointmentRequestDeadline(signal=>authClient.getSession({query:{disableCookieCache:true},fetchOptions:{signal}}),parent)
    const actual=session.data
    if(!active.current||current.current!==captured||session.error||!actual||actual.user.id!==userId||actual.session.id!==sessionId)throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng tải lại và đối chiếu yêu cầu cũ.')
  },[userId,sessionId])
  const check=useCallback(async(closeUnbound=false)=>{
    if(!store||!scope)throw new Error('Phiên khôi phục yêu cầu chưa sẵn sàng.')
    const captured=scope,run=++sequence.current;controller.current?.abort();const request=new AbortController();controller.current=request
    setSnapshot(previous=>({scope:captured,result:previous.scope===captured?previous.result:null,loading:true}));setMessage(null)
    try{
      const result=await reconcileAppointmentCommand(store,async(command:AppointmentCommandMarker)=>{
        await fresh(captured,request.signal)
        const {response,result:value}=await customerAppointmentRequest<unknown>('/api/customer/appointment-recovery',{method:'POST',signal:request.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({organizationId:command.organizationId,quoteId:command.quoteId,quoteHash:command.quoteHash,commandKey:command.key,payload:command.payload??null,action:closeUnbound?'CLOSE_UNBOUND':'CHECK'})})
        if(!response.ok)throw new Error('Chưa đối chiếu được yêu cầu với máy chủ.');return value
      })
      if(!active.current||current.current!==captured||request.signal.aborted||run!==sequence.current)throw new Error('APPOINTMENT_RECOVERY_SCOPE_CHANGED')
      setSnapshot({scope:captured,result,loading:false});return result
    }finally{if(current.current===captured&&run===sequence.current)setSnapshot(previous=>({...previous,loading:false}))}
  },[store,scope,fresh])
  useEffect(()=>{
    const prior=previous.current;previous.current=store?{store,authScope}:null
    const captured=scope;setRetryKey(null);setMessage(null);setSnapshot({scope:captured,result:null,loading:true})
    void(async()=>{
      if(prior&&prior.authScope!==authScope)await prior.store.redact('SESSION_CHANGED')
      if(current.current!==captured)return
      if(enabled&&captured&&store)await check()
      else setSnapshot({scope:captured,result:null,loading:false})
    })().catch(()=>{if(current.current===captured)setMessage('Chưa khôi phục được yêu cầu. Hãy kiểm tra lại trước khi đặt lịch.')})
    return()=>{sequence.current++;controller.current?.abort()}
  },[store,authScope,scope,enabled,check])
  const contextReady=enabled&&scope!==null
  const result=snapshot.scope===scope?snapshot.result:null,loading=contextReady&&(snapshot.scope!==scope||snapshot.loading)
  const commandForPost=useCallback(async(payload?:string):Promise<PendingAppointmentCommand>=>{
    if(!store||!scope)throw new Error('Chưa có lưu trữ để khôi phục yêu cầu.')
    const captured=scope,result=await check()
    if(result.state==='PENDING'){
      if(payload!==undefined&&payload!==result.command.payload)throw new Error('Đã khôi phục yêu cầu cũ với nội dung khác biểu mẫu. Hãy kiểm tra và gửi lại cùng yêu cầu hoặc kết thúc yêu cầu cũ trước khi chỉnh sửa.')
      return result.command
    }
    if(result.state!=='EMPTY'||payload===undefined)throw new Error('Yêu cầu trước cần được đối chiếu hoặc kết thúc trước khi gửi yêu cầu mới.')
    await fresh(captured)
    const command=await store.begin(retryKey??`appointment_${crypto.randomUUID()}`,payload)
    if(current.current!==captured)throw new Error('Phiên yêu cầu đã thay đổi. Chưa gửi lịch hẹn.')
    setSnapshot({scope:captured,result:{state:'LOOKUP_UNAVAILABLE',command},loading:false});return command
  },[store,scope,check,fresh,retryKey])
  const clear=useCallback(async(verified:ReconciledAppointmentCommand)=>{
    if(!store||!scope)throw new Error('Chưa có lưu trữ để đối chiếu yêu cầu.')
    if(verified.state!=='EXPIRED'&&verified.state!=='CLOSED'&&verified.state!=='RECORDED')throw new Error('Yêu cầu vẫn chưa được xác nhận là đã ghi nhận hoặc đã kết thúc.')
    const captured=scope
    if(!await store.clearResolved(verified.command,verified.proof))throw new Error('Chưa cập nhật được lưu trữ khôi phục. Không gửi yêu cầu mới.')
    if(current.current!==captured)return
    setRetryKey(verified.state==='RECORDED'?null:verified.command.key);setSnapshot({scope:captured,result:{state:'EMPTY'},loading:false});setMessage(null)
  },[store,scope])
  const release=useCallback(async()=>clear(await check()),[clear,check])
  const closeAndRelease=useCallback(async()=>{const verified=await check(true);if(verified.state==='RECORDED')return verified;await clear(verified);return verified},[check,clear])
  const finish=useCallback(async(appointmentId:string)=>{
    const verified=await check()
    if(verified.state!=='RECORDED'||!isExactAppointmentCommandReceipt(verified.proof,appointmentId))throw new Error('Chưa đối chiếu được kết quả lịch hẹn. Hãy kiểm tra yêu cầu cũ trước khi tạo lịch khác.')
    await clear(verified);return verified.proof
  },[check,clear])
  return{result,loading,message,contextReady,ready:contextReady&&!loading&&result!==null,canCreate:contextReady&&!loading&&result?.state==='EMPTY',canRetry:contextReady&&!loading&&(result?.state==='PENDING'||result?.state==='LOOKUP_UNAVAILABLE'&&result.command.state==='PENDING'),commandForPost,check,release,closeAndRelease,finish}
}
