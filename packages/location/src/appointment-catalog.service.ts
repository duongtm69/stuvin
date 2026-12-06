import { randomUUID } from 'node:crypto'
import { Prisma, prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import { requirePermission, getUserPermissions } from '@stuvin/auth'
import { OfferingCatalogService } from '@stuvin/offering'
import { Money } from '@stuvin/finance/money'
import { AppointmentCatalogError, type CatalogAuthority } from './appointment-catalog.contract.ts'
import { lockAppointmentSession, setAppointmentCatalogActor } from './appointment-quote.ts'
import { appointmentBookingBoardsWithinTransaction } from './appointment-board-configuration.service.ts'

const invalid=(message='Thông tin danh mục lịch hẹn chưa hợp lệ.'):never=>{throw new AppointmentCatalogError('APPOINTMENT_CATALOG_INPUT_INVALID',400,message)}
function record(raw:unknown,allowed:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();const value=raw as Record<string,unknown>;if(Object.keys(value).some(key=>!allowed.includes(key)))return invalid();return value}
function text(raw:unknown,max=200){if(typeof raw!=='string'||!raw.trim()||raw.trim().length>max)return invalid();return raw.trim()}
function integer(raw:unknown,min:number,max:number){if(typeof raw!=='number'||!Number.isInteger(raw)||raw<min||raw>max)return invalid();return raw}
function optionalText(raw:unknown,max=2000){return raw==null||raw===''?null:text(raw,max)}
function status(raw:unknown){if(raw!=='ACTIVE'&&raw!=='ARCHIVED')return invalid();return raw}
function price(amount:unknown,currency:unknown){if(typeof amount!=='string'||!/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(amount)||typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency))return invalid();try{new Money(amount,currency)}catch{return invalid('Số tiền không khớp độ chính xác tiền tệ.')}return{amount:new Prisma.Decimal(amount),currency}}
const id=()=>`ac_${randomUUID().replaceAll('-','')}`
export type CatalogEntity='categories'|'addons'|'levels'|'instructorLevels'|'levelRates'|'instructorRates'

/** Actor/session/permission, catalog row versions and actual data share one tenant transaction. */
export class AppointmentCatalogService {
  constructor(private readonly db:PrismaClient=prisma){}
  private async transaction<T>(ctx:CatalogAuthority,write:boolean,run:(tx:Prisma.TransactionClient)=>Promise<T>){
    if(ctx.actorKind!=='STAFF')throw new AppointmentCatalogError('APPOINTMENT_CATALOG_STAFF_REQUIRED',403,'Chỉ nhân sự có quyền được quản lý danh mục.')
    return withTenantContext(ctx.organizationId,async tx=>{
      await lockAppointmentSession(tx,ctx)
      if(write)await tx.$queryRaw`SELECT id FROM public.organizations WHERE id=${ctx.organizationId} AND "deletedAt" IS NULL FOR UPDATE`
      await setAppointmentCatalogActor(tx,ctx,write?'offering.manage':'offering.read')
      await requirePermission(ctx.userId,ctx.organizationId,write?'offering.manage':'offering.read',tx)
      return run(tx)
    },this.db,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})
  }
  async list(ctx:CatalogAuthority){return this.transaction(ctx,false,async tx=>{
    const org=ctx.organizationId,now=new Date()
    const [offerings,profiles,categories,addons,levels,instructorLevels,levelRates,instructorRates,links,instructors,revision]=await Promise.all([
      tx.offering.findMany({where:{organizationId:org,type:'SERVICE',deletedAt:null},include:{prices:{where:{organizationId:org,status:'ACTIVE',deletedAt:null,effectiveFrom:{lte:now},OR:[{effectiveTo:null},{effectiveTo:{gt:now}}]}}},orderBy:{name:'asc'}}),
      tx.appointmentServiceProfile.findMany({where:{organizationId:org}}),tx.appointmentCatalogCategory.findMany({where:{organizationId:org},orderBy:{name:'asc'}}),
      tx.appointmentCatalogAddon.findMany({where:{organizationId:org},orderBy:{name:'asc'}}),tx.appointmentPriceLevel.findMany({where:{organizationId:org},orderBy:{name:'asc'}}),
      tx.appointmentInstructorLevel.findMany({where:{organizationId:org}}),tx.appointmentServiceLevelRate.findMany({where:{organizationId:org}}),
      tx.appointmentInstructorServiceRate.findMany({where:{organizationId:org}}),tx.appointmentServiceAddon.findMany({where:{organizationId:org}}),
      tx.instructorProfile.findMany({where:{organizationId:org,deletedAt:null,status:'ACTIVE'},include:{staffProfile:true}}),tx.appointmentCatalogRevision.findUnique({where:{organizationId:org}})
    ])
    return {revision:revision?.version??0,categories,addons:addons.map(row=>({...row,amount:row.amount.toFixed(4)})),levels,instructorLevels,
      levelRates:levelRates.map(row=>({...row,amount:row.amount.toFixed(4)})),instructorRates:instructorRates.map(row=>({...row,amount:row.amount.toFixed(4)})),links,
      instructors:instructors.filter(row=>!row.staffProfileId||(row.staffProfile&&row.staffProfile.organizationId===org&&!row.staffProfile.deletedAt&&row.staffProfile.status==='ACTIVE')).map(row=>({id:row.id,name:row.staffProfile?.fullName??row.fullName})),
      services:offerings.map(offering=>{const profile=profiles.find(row=>row.offeringId===offering.id),current=offering.prices.length===1?offering.prices[0]:null;
        return{id:profile?.id??null,offeringId:offering.id,name:offering.name,description:offering.description,status:offering.status,offeringVersion:offering.version,
          version:profile?.version??0,categoryId:profile?.categoryId??null,durationMinutes:profile?.durationMinutes??null,configurationRequired:!profile,
          amount:current?.amount.toFixed(4)??null,currency:current?.currency??null,priceUnavailable:offering.prices.length!==1}})}
  })}
  /** Only bookable rows and required selection metadata, authorized as the actual booking actor. */
  async bookingOptions(ctx:CatalogAuthority){return withTenantContext(ctx.organizationId,async tx=>{
    await setAppointmentCatalogActor(tx,ctx)
    if(ctx.actorKind==='STAFF')await requirePermission(ctx.userId,ctx.organizationId,'appointment.read',tx)
    const org=ctx.organizationId,now=new Date()
    const [offerings,profiles,categories,addons,links,assignments,instructors,locations,rooms]=await Promise.all([
      tx.offering.findMany({where:{organizationId:org,type:'SERVICE',status:'ACTIVE',deletedAt:null,...(ctx.actorKind==='PORTAL'?{featuredAtCheckout:true}:{})},include:{prices:{where:{organizationId:org,status:'ACTIVE',deletedAt:null,effectiveFrom:{lte:now},OR:[{effectiveTo:null},{effectiveTo:{gt:now}}]}}},orderBy:{name:'asc'}}),
      tx.appointmentServiceProfile.findMany({where:{organizationId:org,status:'ACTIVE'}}),tx.appointmentCatalogCategory.findMany({where:{organizationId:org,status:'ACTIVE'}}),
      tx.appointmentCatalogAddon.findMany({where:{organizationId:org,status:'ACTIVE'}}),tx.appointmentServiceAddon.findMany({where:{organizationId:org,enabled:true}}),
      tx.appointmentInstructorLevel.findMany({where:{organizationId:org}}),tx.instructorProfile.findMany({where:{organizationId:org,status:'ACTIVE',deletedAt:null},include:{staffProfile:true}}),
      tx.location.findMany({where:{organizationId:org,status:'ACTIVE',deletedAt:null},select:{id:true,name:true}}),tx.room.findMany({where:{organizationId:org,status:'ACTIVE',deletedAt:null},select:{id:true,name:true,locationId:true,capacity:true}})
    ])
    const boards=await appointmentBookingBoardsWithinTransaction(tx,ctx)
    return{boards,locations,rooms,services:offerings.map(offering=>{const profile=profiles.find(row=>row.offeringId===offering.id),base=offering.prices.length===1?offering.prices[0]:null;return{
      id:offering.id,profileId:profile?.id??null,name:offering.name,description:offering.description,categoryId:profile?.categoryId??null,
      category:categories.find(row=>row.id===profile?.categoryId)?.name??null,durationMinutes:profile?.durationMinutes??null,
      amount:base?.amount.toFixed(4)??null,currency:base?.currency??null,configurationRequired:!profile,isActive:true,
      addons:profile?links.filter(row=>row.serviceId===profile.id).flatMap(link=>{const addon=addons.find(row=>row.id===link.addonId);return addon?[{id:addon.id,name:addon.name,amount:addon.amount.toFixed(4),currency:addon.currency,durationMinutes:addon.durationMinutes,maxQuantity:link.maxQuantity}]:[]}):[]
    }}),instructors:instructors.filter(row=>!row.staffProfileId||(row.staffProfile&&row.staffProfile.organizationId===org&&!row.staffProfile.deletedAt&&row.staffProfile.status==='ACTIVE')).map(row=>({id:row.id,name:row.staffProfile?.fullName??row.fullName,levelId:assignments.find(item=>item.instructorId===row.id)?.levelId??null}))}
  },this.db,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})}
  async saveEntity(ctx:CatalogAuthority,kind:CatalogEntity,raw:unknown){
    const value=record(raw,['id','expectedVersion','name','description','color','status','amount','currency','durationMinutes','serviceId','levelId','instructorId'])
    const target=value.id===undefined?null:text(value.id),expected=integer(value.expectedVersion,0,2147483646)
    if((target===null)!==(expected===0))return invalid()
    return this.transaction(ctx,true,async tx=>{
      const org=ctx.organizationId
      if(['addons','instructorLevels','levelRates','instructorRates'].includes(kind))await requirePermission(ctx.userId,org,'pricing.manage',tx)
      const common={...(value.name!==undefined?{name:text(value.name)}:{}),...(value.description!==undefined?{description:optionalText(value.description)}:{}),...(value.status!==undefined?{status:status(value.status)}:{})}
      let row:unknown
      if(kind==='categories'){
        const color=value.color===undefined?undefined:text(value.color,7)
        if(color!==undefined&&!/^#[A-Fa-f0-9]{6}$/.test(color))return invalid()
        if(!target){if(!common.name||!color)return invalid();row=await tx.appointmentCatalogCategory.create({data:{id:id(),organizationId:org,name:common.name,description:common.description??null,color,status:common.status??'ACTIVE'}})}
        else{const found=await tx.appointmentCatalogCategory.findFirst({where:{id:target,organizationId:org,version:expected}});if(!found)throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Danh mục đã thay đổi.');
          if(common.status==='ARCHIVED'&&await tx.appointmentServiceProfile.count({where:{organizationId:org,categoryId:target,status:'ACTIVE'}}))throw new AppointmentCatalogError('APPOINTMENT_CATEGORY_IN_USE',409,'Chuyển các dịch vụ sang danh mục khác trước khi lưu trữ.');
          row=await tx.appointmentCatalogCategory.update({where:{id:target,version:expected},data:{...common,...(color?{color}:{}),version:{increment:1}}})}
      }else if(kind==='addons'){
        const money=value.amount===undefined&&value.currency===undefined?null:price(value.amount,value.currency)
        const duration=value.durationMinutes===undefined?undefined:integer(value.durationMinutes,0,1440)
        if(!target){if(!common.name||!money||duration===undefined)return invalid();row=await tx.appointmentCatalogAddon.create({data:{id:id(),organizationId:org,name:common.name,description:common.description??null,...money,durationMinutes:duration,status:common.status??'ACTIVE'}})}
        else{const found=await tx.appointmentCatalogAddon.findFirst({where:{id:target,organizationId:org,version:expected}});if(!found)throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Dịch vụ bổ sung đã thay đổi.');row=await tx.appointmentCatalogAddon.update({where:{id:target,version:expected},data:{...common,...money,...(duration!==undefined?{durationMinutes:duration}:{}),version:{increment:1}}})}
      }else if(kind==='levels'){
        if(!target){if(!common.name)return invalid();row=await tx.appointmentPriceLevel.create({data:{id:id(),organizationId:org,name:common.name,description:common.description??null,status:common.status??'ACTIVE'}})}
        else{const found=await tx.appointmentPriceLevel.findFirst({where:{id:target,organizationId:org,version:expected}});if(!found)throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Mức giá đã thay đổi.');
          if(common.status==='ARCHIVED'&&await tx.appointmentInstructorLevel.count({where:{organizationId:org,levelId:target}}))throw new AppointmentCatalogError('APPOINTMENT_LEVEL_IN_USE',409,'Đổi phân hạng huấn luyện viên trước khi lưu trữ mức giá.');
          row=await tx.appointmentPriceLevel.update({where:{id:target,version:expected},data:{...common,version:{increment:1}}})}
      }else if(kind==='instructorLevels'){
        const instructorId=text(value.instructorId),levelId=value.levelId===null?null:text(value.levelId)
        await this.instructor(tx,org,instructorId)
        if(levelId&&!await tx.appointmentPriceLevel.findFirst({where:{id:levelId,organizationId:org,status:'ACTIVE'}}))return invalid('Mức giá không thuộc studio hoặc đã lưu trữ.')
        const found=await tx.appointmentInstructorLevel.findUnique({where:{organizationId_instructorId:{organizationId:org,instructorId}}})
        if((found?.version??0)!==expected||((found?.id??null)!==target))throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Phân hạng huấn luyện viên đã thay đổi.')
        row=found?await tx.appointmentInstructorLevel.update({where:{id:found.id,version:expected},data:{levelId,version:{increment:1}}}):await tx.appointmentInstructorLevel.create({data:{id:id(),organizationId:org,instructorId,levelId}})
      }else{
        const serviceId=text(value.serviceId),money=price(value.amount,value.currency)
        const profile=await tx.appointmentServiceProfile.findFirst({where:{id:serviceId,organizationId:org,status:'ACTIVE'}})
        if(!profile)return invalid('Không tìm thấy dịch vụ đang hoạt động.')
        const now=new Date(),base=await tx.offeringPrice.findMany({where:{organizationId:org,offeringId:profile.offeringId,status:'ACTIVE',deletedAt:null,effectiveFrom:{lte:now},OR:[{effectiveTo:null},{effectiveTo:{gt:now}}]}})
        if(base.length!==1||base[0]!.currency!==money.currency)return invalid('Tiền tệ phải khớp giá hiện hành của dịch vụ.')
        if(kind==='levelRates'){
          const levelId=text(value.levelId)
          if(!await tx.appointmentPriceLevel.findFirst({where:{id:levelId,organizationId:org,status:'ACTIVE'}}))return invalid()
          const found=await tx.appointmentServiceLevelRate.findUnique({where:{organizationId_serviceId_levelId:{organizationId:org,serviceId,levelId}}})
          if((found?.version??0)!==expected||((found?.id??null)!==target))throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Giá theo hạng đã thay đổi.')
          row=found?await tx.appointmentServiceLevelRate.update({where:{id:found.id,version:expected},data:{...money,status:common.status??found.status,version:{increment:1}}}):await tx.appointmentServiceLevelRate.create({data:{id:id(),organizationId:org,serviceId,levelId,...money,status:common.status??'ACTIVE'}})
        }else{
          const instructorId=text(value.instructorId);await this.instructor(tx,org,instructorId)
          const found=await tx.appointmentInstructorServiceRate.findUnique({where:{organizationId_serviceId_instructorId:{organizationId:org,serviceId,instructorId}}})
          if((found?.version??0)!==expected||((found?.id??null)!==target))throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Giá riêng huấn luyện viên đã thay đổi.')
          row=found?await tx.appointmentInstructorServiceRate.update({where:{id:found.id,version:expected},data:{...money,status:common.status??found.status,version:{increment:1}}}):await tx.appointmentInstructorServiceRate.create({data:{id:id(),organizationId:org,serviceId,instructorId,...money,status:common.status??'ACTIVE'}})
        }
      }
      await tx.auditLogBusiness.create({data:{organizationId:org,actorId:ctx.userId,entity:'AppointmentCatalog',entityId:target??String((row as {id:string}).id),action:`APPOINTMENT_CATALOG_${kind.toUpperCase()}_SAVED`,metadata:{expectedVersion:expected,kind}}})
      return JSON.parse(JSON.stringify(row)) as Prisma.JsonValue
    })
  }
  private async instructor(tx:Prisma.TransactionClient,org:string,instructorId:string){
    await tx.$queryRaw`SELECT id FROM public.instructor_profiles WHERE id=${instructorId} AND "organizationId"=${org} FOR SHARE`
    const found=await tx.instructorProfile.findFirst({where:{id:instructorId,organizationId:org,status:'ACTIVE',deletedAt:null},include:{staffProfile:true}})
    if(!found||(found.staffProfileId&&(!found.staffProfile||found.staffProfile.organizationId!==org||found.staffProfile.deletedAt||found.staffProfile.status!=='ACTIVE')))return invalid('Huấn luyện viên không thuộc studio hoặc không còn hoạt động.')
  }
  async saveService(ctx:CatalogAuthority,raw:unknown){
    const value=record(raw,['id','offeringId','expectedVersion','offeringExpectedVersion','name','description','categoryId','durationMinutes','price','currency','status','locationIds','isAllLocations','addons'])
    const target=value.id==null?null:text(value.id),expected=integer(value.expectedVersion,0,2147483646),duration=integer(value.durationMinutes,1,1440),categoryId=value.categoryId==null?null:text(value.categoryId)
    const rawLinks=value.addons??[];if(!Array.isArray(rawLinks)||rawLinks.length>100)return invalid()
    const selected=rawLinks.map(raw=>{const row=record(raw,['addonId','maxQuantity']);return{addonId:text(row.addonId),maxQuantity:integer(row.maxQuantity,1,20)}})
    if(new Set(selected.map(row=>row.addonId)).size!==selected.length)return invalid()
    return this.transaction(ctx,true,async tx=>{
      const org=ctx.organizationId
      if(categoryId&&!await tx.appointmentCatalogCategory.findFirst({where:{id:categoryId,organizationId:org,status:'ACTIVE'}}))return invalid('Danh mục không thuộc studio hoặc đã lưu trữ.')
      for(const link of selected){await tx.$queryRaw`SELECT id FROM public.appointment_catalog_addons WHERE id=${link.addonId} AND "organizationId"=${org} FOR SHARE`;if(!await tx.appointmentCatalogAddon.findFirst({where:{id:link.addonId,organizationId:org,status:'ACTIVE'}}))return invalid('Dịch vụ bổ sung không khả dụng.')}
      const membership=await tx.membership.findFirstOrThrow({where:{organizationId:org,userId:ctx.userId,deletedAt:null}})
      const offeringActor={...ctx,role:membership.role,permissions:await getUserPermissions(ctx.userId,org,tx)}
      const catalog=new OfferingCatalogService(),data={name:text(value.name),description:optionalText(value.description),type:'SERVICE',
        ...(value.price!==undefined?{price:text(value.price,40),currency:text(value.currency,3)}:{}),...(value.status!==undefined?{status:value.status==='DRAFT'?'DRAFT':status(value.status)}:{}),
        ...(value.locationIds!==undefined?{locationIds:value.locationIds}:{}),...(value.isAllLocations!==undefined?{isAllLocations:value.isAllLocations}:{})}
      let profile=target?await tx.appointmentServiceProfile.findFirst({where:{id:target,organizationId:org}}):null
      if(target&&(!profile||profile.version!==expected))throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Dịch vụ đã thay đổi.')
      if(!target&&expected!==0)return invalid()
      const existingOffering=value.offeringId===undefined?profile?.offeringId:text(value.offeringId)
      if(profile&&existingOffering!==profile.offeringId)return invalid('Dịch vụ không khớp hồ sơ cấu hình.')
      if(existingOffering&&!await tx.offering.findFirst({where:{id:existingOffering,organizationId:org,type:'SERVICE',deletedAt:null}}))return invalid('Không tìm thấy dịch vụ thuộc studio.')
      const offering=existingOffering?await catalog.updateWithinTransaction(offeringActor,tx,existingOffering,{...data,expectedVersion:integer(value.offeringExpectedVersion,1,2147483646)}):await catalog.createWithinTransaction(offeringActor,tx,data)
      if(!offering)return invalid()
      if(!profile&&await tx.appointmentServiceProfile.findFirst({where:{organizationId:org,offeringId:offering.id}}))throw new AppointmentCatalogError('APPOINTMENT_CATALOG_VERSION_CONFLICT',409,'Dịch vụ đã được cấu hình bởi thao tác khác.')
      profile=profile?await tx.appointmentServiceProfile.update({where:{id:profile.id,version:expected},data:{categoryId,durationMinutes:duration,status:offering.status==='ARCHIVED'?'ARCHIVED':'ACTIVE',version:{increment:1}}}):await tx.appointmentServiceProfile.create({data:{id:id(),organizationId:org,offeringId:offering.id,categoryId,durationMinutes:duration,status:offering.status==='ARCHIVED'?'ARCHIVED':'ACTIVE'}})
      await tx.appointmentServiceAddon.updateMany({where:{organizationId:org,serviceId:profile.id,enabled:true,addonId:{notIn:selected.map(row=>row.addonId)}},data:{enabled:false,version:{increment:1}}})
      for(const link of selected)await tx.appointmentServiceAddon.upsert({where:{organizationId_serviceId_addonId:{organizationId:org,serviceId:profile.id,addonId:link.addonId}},create:{id:id(),organizationId:org,serviceId:profile.id,...link,enabled:true},update:{maxQuantity:link.maxQuantity,enabled:true,version:{increment:1}}})
      await tx.auditLogBusiness.create({data:{organizationId:org,actorId:ctx.userId,entity:'AppointmentService',entityId:profile.id,action:'APPOINTMENT_SERVICE_CONFIGURED',metadata:{version:profile.version,offeringId:offering.id,offeringVersion:offering.version}}})
      return{...profile,offeringVersion:offering.version}
    })
  }
}
