import {createHash} from 'node:crypto'
import {z} from 'zod'
import {getUserPermissions} from '@stuvin/auth'
import {withTenantContext,type Prisma,type Appointment} from '@stuvin/db'
import {Money} from '@stuvin/finance/money'
import {readMemberInvoiceCashBalance} from '@stuvin/finance/member-invoice-cash'
import {readVerifiedAppointmentCheckoutSnapshot,readVerifiedAppointmentCheckoutContract} from '@stuvin/finance/appointment-checkout-contract'
import {appointmentBookingFeaturesEnabled} from '@stuvin/location/appointment-catalog-contract'
import {PortalAccessService} from './portal-access.service.ts'
import {PortalCheckoutService} from './portal-checkout.service.ts'
import {assertCanAccessPortal} from './policies.ts'
import {PortalDomainError,PortalNotFoundError,type TenantContext} from './types.ts'
import {lockCurrentPortalSession} from './portal-session-authority.ts'

export const CustomerAppointmentPurchaseSchema=z.object({appointmentId:z.string().trim().min(1).max(200)}).strict()
export type CustomerAppointmentPurchaseContext=TenantContext&{sessionId:string}
export type AppointmentPurchaseState='UNPAID'|'AWAITING_APPROVAL'|'NO_PAYMENT_REQUIRED'|'NOT_PAYABLE'|'PENDING'|'PAID'|'CANCELLED'|'REVIEW'

/** A booking has one primary obligation. Its command identity survives reloads and other devices. */
export class CustomerAppointmentPurchaseService{
  private readonly checkout=new PortalCheckoutService()
  private readonly access=new PortalAccessService()
  private key(ctx:CustomerAppointmentPurchaseContext,id:string){return 'customer-appointment-checkout:v1:'+createHash('sha256').update(JSON.stringify([ctx.organizationId,id,ctx.userId])).digest('hex')}
  private async session(tx:Prisma.TransactionClient,ctx:CustomerAppointmentPurchaseContext){
    await lockCurrentPortalSession(tx,ctx)
  }
  private async live(tx:Prisma.TransactionClient,ctx:CustomerAppointmentPurchaseContext){
    await this.session(tx,ctx)
    const current={...ctx,permissions:await getUserPermissions(ctx.userId,ctx.organizationId,tx)}
    assertCanAccessPortal(current)
    return current
  }
  private async appointment(tx:Prisma.TransactionClient,ctx:CustomerAppointmentPurchaseContext,id:string){
    const row=await tx.appointment.findFirst({where:{id,organizationId:ctx.organizationId,deletedAt:null}})
    if(!row)throw new PortalNotFoundError('Không tìm thấy lịch hẹn.')
    if(!row.customerId||!row.customerProfileId)throw new PortalDomainError('Studio cần đối chiếu người mua và người tham gia.','APPOINTMENT_PARTY_REVIEW_REQUIRED',409)
    await this.access.assertDependentAuthorized(ctx,row.customerId,row.customerProfileId,tx)
    if(await tx.customerProfile.count({where:{organizationId:ctx.organizationId,id:{in:[row.customerId,row.customerProfileId]},archivedAt:{not:null}}}))throw new PortalDomainError('Hồ sơ đã lưu trữ.','PORTAL_ACCESS_DENIED',403)
    return row
  }
  private async enabled(tx:Prisma.TransactionClient,ctx:CustomerAppointmentPurchaseContext){
    const flags=await tx.featureFlag.findMany({where:{organizationId:ctx.organizationId,key:{in:['feature_appointments_enabled','feature_customer_portal_enabled']}},select:{key:true,enabled:true}})
    const subscription=await tx.platformSubscription.findUnique({where:{organizationId:ctx.organizationId},select:{status:true}})
    return appointmentBookingFeaturesEnabled(flags,'PORTAL',subscription?.status??null)
  }
  private eligibility(row:Appointment,enabled:boolean):{state:AppointmentPurchaseState;canStart:boolean;message:string}{
    if(row.status==='REQUESTED')return {state:'AWAITING_APPROVAL',canStart:false,message:'Đang chờ studio xác nhận lịch hẹn. Chưa yêu cầu thanh toán.'}
    if(!['HELD','CONFIRMED','COMPLETED'].includes(row.status)||row.status==='COMPLETED'&&!row.completedAt
      ||row.status==='HELD'&&(!row.holdExpiresAt||row.startAt<=new Date())
      ||row.status!=='COMPLETED'&&row.holdExpiresAt!==null&&row.holdExpiresAt<=new Date())return {state:'NOT_PAYABLE',canStart:false,message:'Lịch hẹn chưa đủ điều kiện thanh toán. Vui lòng liên hệ studio.'}
    if(!row.priceAmount||!row.currency)return {state:'REVIEW',canStart:false,message:'Studio cần kiểm tra giá của lịch hẹn.'}
    try{new Money(row.priceAmount,row.currency)}catch{return {state:'REVIEW',canStart:false,message:'Studio cần kiểm tra giá và tiền tệ của lịch hẹn.'}}
    if(row.priceAmount.isNegative())return {state:'REVIEW',canStart:false,message:'Studio cần kiểm tra giá của lịch hẹn.'}
    if(row.priceAmount.isZero())return {state:'NO_PAYMENT_REQUIRED',canStart:false,message:'Lịch hẹn không yêu cầu thu tiền.'}
    if(!enabled)return {state:'NOT_PAYABLE',canStart:false,message:'Studio đang tạm dừng tạo đơn thanh toán trực tuyến.'}
    return {state:'UNPAID',canStart:true,message:'Lịch hẹn chưa có đơn thanh toán. Bạn có thể tạo đơn để xem hướng dẫn.'}
  }
  async lookup(ctx:CustomerAppointmentPurchaseContext,raw:unknown){
    const {appointmentId}=CustomerAppointmentPurchaseSchema.parse(raw)
    return withTenantContext(ctx.organizationId,async tx=>{
      const current=await this.live(tx,ctx)
      // Settlement locks invoices before appointments. Read the identity first, then take the same fence order.
      const candidate=await tx.appointment.findFirst({where:{id:appointmentId,organizationId:ctx.organizationId,deletedAt:null},select:{customerId:true,customerProfileId:true}})
      if(!candidate)throw new PortalNotFoundError('Không tìm thấy lịch hẹn.')
      if(!candidate.customerId||!candidate.customerProfileId)throw new PortalDomainError('Studio cần đối chiếu người mua và người tham gia.','APPOINTMENT_PARTY_REVIEW_REQUIRED',409)
      if(!await tx.customerPortalAccess.findFirst({where:{organizationId:ctx.organizationId,userId:ctx.userId,customerProfileId:candidate.customerId,status:'ACTIVE',deletedAt:null},select:{id:true}}))throw new PortalDomainError('Bạn không có quyền xem thanh toán của lịch hẹn này.','PORTAL_ACCESS_DENIED',403)
      const primary=await tx.invoice.findMany({where:{organizationId:ctx.organizationId,OR:[{pricingSourceType:'APPOINTMENT',pricingSourceId:appointmentId},{sourceType:'PACKAGE',sourceId:appointmentId}]},orderBy:{id:'asc'}})
      for(const invoice of primary)await tx.$queryRaw`SELECT id FROM invoices WHERE id=${invoice.id} AND "organizationId"=${ctx.organizationId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM appointments WHERE id=${appointmentId} AND "organizationId"=${ctx.organizationId} FOR SHARE`
      const appointment=await this.appointment(tx,current,appointmentId),enabled=await this.enabled(tx,ctx)
      const base={organizationId:ctx.organizationId,viewerUserId:ctx.userId,viewerSessionId:ctx.sessionId,appointmentId,appointmentStatus:appointment.status,
        totalAmount:appointment.priceAmount?.toFixed(4)??null,currency:appointment.currency}
      const finish=async<T,>(result:T)=>{await this.session(tx,ctx);return result}
      const review=()=>({...base,state:'REVIEW' as const,canStart:false,receipt:null,message:'Studio cần đối chiếu chứng từ thanh toán hiện có. Chưa tạo đơn thay thế.'})
      const nowPrimary=await tx.invoice.findMany({where:{organizationId:ctx.organizationId,OR:[{pricingSourceType:'APPOINTMENT',pricingSourceId:appointmentId},{sourceType:'PACKAGE',sourceId:appointmentId}]},orderBy:{id:'asc'},select:{id:true}})
      if(JSON.stringify(nowPrimary.map(row=>row.id))!==JSON.stringify(primary.map(row=>row.id)))return finish(review())
      if(!primary.length)return finish({...base,...this.eligibility(appointment,enabled),receipt:null})
      if(primary.length!==1)return finish(review())
      const invoice=await tx.invoice.findFirstOrThrow({where:{id:primary[0]!.id,organizationId:ctx.organizationId}})
      const sessions=await tx.onlineCheckoutSession.findMany({where:{organizationId:ctx.organizationId,invoiceId:invoice.id,appointmentId,sessionType:'APPOINTMENT'}})
      if(sessions.length!==1||sessions[0]!.userId!==ctx.userId)return finish(review())
      const session=sessions[0]!,purchase=await readVerifiedAppointmentCheckoutSnapshot(tx,invoice,session)
      if(!purchase||purchase.buyerId!==appointment.customerId||purchase.participantId!==appointment.customerProfileId)return finish(review())
      const balance=await readMemberInvoiceCashBalance(tx,{organizationId:ctx.organizationId,invoiceId:invoice.id})
      const remainder=invoice.amount.minus(balance.net),outstanding=remainder.gt(0)?remainder:remainder.mul(0)
      const paymentReview=await tx.outboxEvent.findFirst({where:{organizationId:ctx.organizationId,aggregateId:invoice.id,eventType:'appointment.payment_review_required'},select:{id:true}})
      const requiresReview=balance.requiresReview||balance.reserved.gt(0)||balance.refunded.gt(0)||balance.net.gt(invoice.amount)
        ||invoice.status==='PAID'&&(!invoice.paidAt||!balance.net.eq(invoice.amount))||session.status==='COMPLETED'&&invoice.status!=='PAID'
        ||invoice.status==='CANCELLED'&&balance.net.gt(0)||!!paymentReview
        ||!['REQUESTED','HELD','CONFIRMED','COMPLETED'].includes(appointment.status)&&balance.net.gt(0)
      const paid=invoice.status==='PAID'&&!!invoice.paidAt&&balance.net.eq(invoice.amount)&&!requiresReview
      const allowed=this.eligibility(appointment,enabled)
      const contract=allowed.canStart&&['PENDING','HELD'].includes(session.status)?await readVerifiedAppointmentCheckoutContract(tx,invoice,session,true):null
      const canPay=!!contract&&!requiresReview&&invoice.status==='PENDING'&&outstanding.gt(0)
      const cancelled=['CANCELLED','EXPIRED','FAILED'].includes(session.status)||invoice.status==='CANCELLED'
      const state:AppointmentPurchaseState=requiresReview?'REVIEW':paid?'PAID':cancelled?'CANCELLED':canPay?'PENDING':'REVIEW'
      return finish({...base,state,canStart:false,receipt:{checkoutSessionId:session.id,invoiceId:invoice.id,status:session.status,invoiceStatus:invoice.status,
        totalAmount:session.totalAmount.toFixed(4),currency:session.currency,outstandingAmount:outstanding.toFixed(4),capturedAmount:balance.captured.toFixed(4),
        refundedAmount:balance.refunded.toFixed(4),paymentCode:invoice.paymentCode,canPay,requiresReview:state==='REVIEW',fulfilled:session.status==='COMPLETED'},
        message:state==='PAID'?session.status==='COMPLETED'?'Đã nhận đủ tiền và hoàn tất đơn thanh toán.':'Đã nhận đủ tiền. Studio đang hoàn tất cập nhật lịch.':state==='PENDING'?'Đơn đang chờ thanh toán. Lịch chỉ được cập nhật sau khoản thu đã xác minh.':state==='CANCELLED'?'Đơn thanh toán đã kết thúc. Vui lòng liên hệ studio nếu cần thanh toán lại.':'Studio đang đối chiếu giao dịch. Chưa gửi thanh toán mới.'})
    })
  }
  async create(ctx:CustomerAppointmentPurchaseContext,raw:unknown){
    const {appointmentId}=CustomerAppointmentPurchaseSchema.parse(raw),key=this.key(ctx,appointmentId)
    await withTenantContext(ctx.organizationId,async tx=>{
      const current=await this.live(tx,ctx)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${ctx.organizationId}:checkout-create:${key}`}))`
      await tx.$queryRaw`SELECT id FROM appointments WHERE id=${appointmentId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`
      const appointment=await this.appointment(tx,current,appointmentId)
      // Recovery also finds an earlier valid Portal ingress; never replace a primary obligation.
      if(await tx.onlineCheckoutSession.findFirst({where:{organizationId:ctx.organizationId,appointmentId,sessionType:'APPOINTMENT'},select:{id:true}}))return
      const eligibility=this.eligibility(appointment,await this.enabled(tx,ctx))
      if(!eligibility.canStart)throw new PortalDomainError(eligibility.message,'APPOINTMENT_PAYMENT_NOT_AVAILABLE',409)
      await this.checkout.createCheckoutSession(current,{sessionType:'APPOINTMENT',appointmentId,customerProfileId:appointment.customerId!,idempotencyKey:key},tx)
      await this.session(tx,ctx)
    })
    // Read the committed receipt under invoice→appointment locks, including a lost create response.
    return this.lookup(ctx,{appointmentId})
  }
}
