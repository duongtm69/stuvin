/** Cancelling a client wait does not cancel a committed booking or make a replacement safe. */
export async function withAppointmentRequestDeadline<T>(run:(signal:AbortSignal)=>Promise<T>,parent?:AbortSignal|null,timeoutMs=20_000):Promise<T> {
  const controller=new AbortController()
  const abort=()=>controller.abort()
  if(parent?.aborted)abort()
  else parent?.addEventListener('abort',abort,{once:true})
  const timer=setTimeout(abort,timeoutMs)
  try {
    if(controller.signal.aborted)throw new Error('APPOINTMENT_REQUEST_ABORTED')
    const result=await run(controller.signal)
    if(controller.signal.aborted)throw new Error('APPOINTMENT_REQUEST_ABORTED')
    return result
  } catch(reason) {
    if(controller.signal.aborted||reason instanceof TypeError||reason instanceof SyntaxError)
      throw new Error('Chưa nhận được phản hồi đầy đủ. Vui lòng kiểm tra lại yêu cầu đã lưu trước khi gửi tiếp.')
    throw reason
  } finally {
    clearTimeout(timer)
    parent?.removeEventListener('abort',abort)
  }
}
/** The response is complete only after its JSON body has been read. */
export function customerAppointmentRequest<T>(url:string,options:RequestInit={},timeoutMs=20_000):Promise<{response:Response;result:T}> {
  return withAppointmentRequestDeadline(async signal=>{
    const response=await fetch(url,{...options,signal})
    const result:T=await response.json()
    return{response,result}
  },options.signal,timeoutMs)
}
