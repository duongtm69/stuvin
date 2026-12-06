import { Prisma,prisma,withTenantContext,type PrismaClient } from '@stuvin/db'
import { AppointmentCatalogError,type CatalogAuthority,type AppointmentBookingBoard } from './appointment-catalog.contract.ts'
import { parseAppointmentBoardCommandKey } from './appointment-board.contract.ts'
import { parseBoardConfigurationFields,parseBoardConfigurationCommand,readBoardConfiguration,readBoardConfigurationDisposition,type BoardConfigurationCommand,type BoardConfigurationView,type BoardConfigurationDisposition } from './appointment-board-configuration.contract.ts'
import { setAppointmentCatalogActor } from './appointment-quote.ts'

type Tx=Prisma.TransactionClient
/** Candidate selections only. The quote rechecks the complete interval and current versions in PostgreSQL. */
export async function appointmentBookingBoardsWithinTransaction(tx:Tx,ctx:CatalogAuthority):Promise<AppointmentBookingBoard[]> {
  await setAppointmentCatalogActor(tx,ctx)
  const organizationId=ctx.organizationId
  const [boards,configurations,staff,venues,services,instructors,locations,offerings]=await Promise.all([
    tx.appointmentBoard.findMany({where:{organizationId,deletedAt:null},orderBy:[{name:'asc'},{id:'asc'}]}),
    tx.appointmentBoardConfiguration.findMany({where:{organizationId,...(ctx.actorKind==='PORTAL'?{isPublic:true}:{})}}),
    tx.appointmentBoardInstructor.findMany({where:{organizationId}}),tx.appointmentBoardLocation.findMany({where:{organizationId}}),
    tx.appointmentBoardService.findMany({where:{organizationId}}),
    tx.instructorProfile.findMany({where:{organizationId,status:'ACTIVE',deletedAt:null},include:{staffProfile:true}}),
    tx.location.findMany({where:{organizationId,status:'ACTIVE',deletedAt:null},select:{id:true}}),
    tx.offering.findMany({where:{organizationId,type:'SERVICE',status:'ACTIVE',deletedAt:null,...(ctx.actorKind==='PORTAL'?{featuredAtCheckout:true}:{})},select:{id:true}}),
  ])
  const liveStaff=new Set(instructors.filter(row=>!row.staffProfileId||(row.staffProfile&&row.staffProfile.organizationId===organizationId&&row.staffProfile.status==='ACTIVE'&&!row.staffProfile.deletedAt)).map(row=>row.id))
  const liveVenues=new Set(locations.map(row=>row.id)),liveServices=new Set(offerings.map(row=>row.id))
  const result:AppointmentBookingBoard[]=[]
  for(const board of boards){
    const configuration=configurations.find(row=>row.boardId===board.id)
    if(!configuration)continue
    const value=parseBoardConfigurationFields({timezone:configuration.timezone,isPublic:configuration.isPublic,services:configuration.services,
      instructors:staff.filter(row=>row.boardId===board.id).map(row=>({id:row.instructorId,windows:row.windows})),locations:venues.filter(row=>row.boardId===board.id).map(row=>({id:row.locationId,windows:row.windows}))})
    const instructorIds=value.instructors.filter(row=>row.windows.length>0&&liveStaff.has(row.id)).map(row=>row.id)
    const locationIds=value.locations.filter(row=>row.windows.length>0&&liveVenues.has(row.id)).map(row=>row.id)
    const serviceIds=value.services.filter(row=>row.windows.length>0&&liveServices.has(row.id)&&services.some(link=>link.boardId===board.id&&link.offeringId===row.id)).map(row=>row.id)
    if(instructorIds.length&&locationIds.length&&serviceIds.length)result.push({id:board.id,organizationId,name:board.name,version:board.version,configurationVersion:configuration.version,timezone:value.timezone,slotInterval:board.slotInterval,instructorIds,locationIds,serviceIds})
  }
  await setAppointmentCatalogActor(tx,ctx)
  return result
}
/** Current staff authority, assignment state and exact immutable command evidence share one transaction. */
export class AppointmentBoardConfigurationService {
  constructor(private readonly db:PrismaClient=prisma){}
  private async transaction<T>(ctx:CatalogAuthority,permission:'appointment.read'|'appointment.manage'|'appointment.history',run:(tx:Tx)=>Promise<T>){
    if(ctx.actorKind!=='STAFF'||!ctx.organizationId||!ctx.userId||!ctx.sessionId)throw new AppointmentCatalogError('APPOINTMENT_BOARD_STAFF_REQUIRED',403,'Chỉ nhân sự có quyền được cấu hình bảng lịch.')
    return withTenantContext(ctx.organizationId,async tx=>{
      await tx.$executeRaw`SELECT set_config('app.current_user_id',${ctx.userId},true),set_config('app.current_session_id',${ctx.sessionId},true)`
      await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor(${permission})`
      const result=await run(tx)
      await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor(${permission})`
      return result
    },this.db,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})
  }
  async get(ctx:CatalogAuthority,boardId:string):Promise<{boardId:string;boardVersion:number;configuration:BoardConfigurationView|null}>{
    if(!/^[A-Za-z0-9_-]{1,200}$/.test(boardId))throw new AppointmentCatalogError('APPOINTMENT_BOARD_CONFIGURATION_INVALID',400,'Bảng lịch chưa hợp lệ.')
    return this.transaction(ctx,'appointment.read',async tx=>{
      const board=await tx.appointmentBoard.findFirst({where:{organizationId:ctx.organizationId,id:boardId,deletedAt:null},select:{version:true}})
      if(!board)throw new AppointmentCatalogError('APPOINTMENT_BOARD_NOT_FOUND',404,'Không tìm thấy bảng lịch.')
      const [row]=await tx.$queryRaw<Array<{value:Prisma.JsonValue|null}>>`SELECT public.stuvin_board_configuration_result(${ctx.organizationId},${boardId}) value`
      return{boardId,boardVersion:board.version,configuration:row?.value?readBoardConfiguration(row.value):null}
    })
  }
  async options(ctx:CatalogAuthority){
    return this.transaction(ctx,'appointment.read',async tx=>{
      const [organization,instructors,locations,services]=await Promise.all([
        tx.organization.findUniqueOrThrow({where:{id:ctx.organizationId},select:{timezone:true}}),
        tx.instructorProfile.findMany({where:{organizationId:ctx.organizationId},select:{id:true,fullName:true,status:true,deletedAt:true,staffProfileId:true,staffProfile:{select:{organizationId:true,status:true,deletedAt:true}}},orderBy:[{fullName:'asc'},{id:'asc'}]}),
        tx.location.findMany({where:{organizationId:ctx.organizationId},select:{id:true,name:true,status:true,deletedAt:true},orderBy:[{name:'asc'},{id:'asc'}]}),
        tx.offering.findMany({where:{organizationId:ctx.organizationId,type:'SERVICE'},select:{id:true,name:true,status:true,deletedAt:true},orderBy:[{name:'asc'},{id:'asc'}]}),
      ])
      return{organizationTimezone:organization.timezone,
        instructors:instructors.map(row=>({id:row.id,name:row.fullName,active:row.status==='ACTIVE'&&!row.deletedAt&&(!row.staffProfileId||(!!row.staffProfile&&row.staffProfile.organizationId===ctx.organizationId&&row.staffProfile.status==='ACTIVE'&&!row.staffProfile.deletedAt))})),
        locations:locations.map(row=>({id:row.id,name:row.name,active:row.status==='ACTIVE'&&!row.deletedAt})),
        services:services.map(row=>({id:row.id,name:row.name,active:row.status==='ACTIVE'&&!row.deletedAt}))}
    })
  }
  /** Read with the caller's actual tenant transaction; used by the teacher profile's separately authorized panel. */
  async assignedWithinTransaction(tx:Tx,ctx:CatalogAuthority,instructorId:string){
    await tx.$executeRaw`SELECT set_config('app.current_user_id',${ctx.userId},true),set_config('app.current_session_id',${ctx.sessionId},true)`
    await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor('appointment.read')`
    return tx.$queryRaw<Array<{id:string;name:string;color:string;payRate:null}>>`SELECT b.id,b.name,b.color,NULL::text AS "payRate"
      FROM public.appointment_board_instructors i JOIN public.appointment_boards b ON b."organizationId"=i."organizationId" AND b.id=i."boardId"
      WHERE i."organizationId"=${ctx.organizationId} AND i."instructorId"=${instructorId} AND b."deletedAt" IS NULL
      ORDER BY b.name COLLATE "C",b.id COLLATE "C"`
  }
  private disposition(row:{state:string;commandKey:string;intent:Prisma.JsonValue;result:Prisma.JsonValue}){
    return readBoardConfigurationDisposition({state:row.state,commandKey:row.commandKey,intent:row.intent,...(row.state==='APPLIED'?{configuration:row.result}:{})})
  }
  async lookup(ctx:CatalogAuthority,key:unknown):Promise<BoardConfigurationDisposition>{
    const commandKey=parseAppointmentBoardCommandKey(key)
    return this.transaction(ctx,'appointment.history',async tx=>{
      const row=await tx.appointmentBoardConfigurationCommand.findUnique({where:{organizationId_actorUserId_commandKey:{organizationId:ctx.organizationId,actorUserId:ctx.userId,commandKey}}})
      return row?this.disposition(row):{state:'UNKNOWN',commandKey}
    })
  }
  private async commandContext(tx:Tx,ctx:CatalogAuthority,command:BoardConfigurationCommand){
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(['board-configuration',ctx.organizationId,ctx.userId,command.commandKey])},0))`
    const intent=JSON.stringify(command.intent)
    await tx.$executeRaw`SELECT set_config('app.board_configuration_key',${command.commandKey},true),set_config('app.board_configuration_intent',${intent},true)`
    const [hash]=await tx.$queryRaw<Array<{value:string}>>`SELECT public.stuvin_appointment_quote_hash(${intent}::jsonb) value`
    if(!hash)throw new AppointmentCatalogError('APPOINTMENT_BOARD_CONFIGURATION_UNAVAILABLE',503,'Chưa đối chiếu được cấu hình bảng lịch.')
    const row=await tx.appointmentBoardConfigurationCommand.findUnique({where:{organizationId_actorUserId_commandKey:{organizationId:ctx.organizationId,actorUserId:ctx.userId,commandKey:command.commandKey}}})
    if(row&&row.intentHash!==hash.value)throw new AppointmentCatalogError('APPOINTMENT_BOARD_COMMAND_CONFLICT',409,'Yêu cầu đã được dùng cho cấu hình khác. Vui lòng đối chiếu kết quả cũ.')
    return{existing:row,intentHash:hash.value}
  }
  private async record(tx:Tx,ctx:CatalogAuthority,command:BoardConfigurationCommand,intentHash:string,result:BoardConfigurationView|null){
    return this.disposition(await tx.appointmentBoardConfigurationCommand.create({data:{organizationId:ctx.organizationId,actorUserId:ctx.userId,actorSessionId:ctx.sessionId,commandKey:command.commandKey,boardId:command.intent.boardId,state:result?'APPLIED':'CLOSED',intent:command.intent as unknown as Prisma.InputJsonValue,intentHash,result:result?result as unknown as Prisma.InputJsonValue:Prisma.JsonNull}}))
  }
  async close(ctx:CatalogAuthority,raw:unknown):Promise<BoardConfigurationDisposition>{
    const command=parseBoardConfigurationCommand(raw)
    return this.transaction(ctx,'appointment.history',async tx=>{
      const {existing,intentHash}=await this.commandContext(tx,ctx,command)
      return existing?this.disposition(existing):this.record(tx,ctx,command,intentHash,null)
    })
  }
  async save(ctx:CatalogAuthority,raw:unknown):Promise<BoardConfigurationDisposition>{
    const command=parseBoardConfigurationCommand(raw),{intent}=command
    return this.transaction(ctx,'appointment.manage',async tx=>{
      const {existing,intentHash}=await this.commandContext(tx,ctx,command)
      if(existing)return this.disposition(existing)
      const [board]=await tx.$queryRaw<Array<{version:number;deletedAt:Date|null}>>`SELECT version,"deletedAt" FROM public.appointment_boards WHERE "organizationId"=${ctx.organizationId} AND id=${intent.boardId} FOR UPDATE`
      const key={organizationId:ctx.organizationId,boardId:intent.boardId},where={organizationId_boardId:key}
      const previous=await tx.appointmentBoardConfiguration.findUnique({where,select:{version:true}})
      if(!board||board.deletedAt||board.version!==intent.expectedBoardVersion||(previous?.version??0)!==intent.expectedVersion)throw new AppointmentCatalogError('APPOINTMENT_BOARD_CONFIGURATION_CONFLICT',409,'Bảng lịch hoặc phân công đã thay đổi. Vui lòng đọc lại trước khi lưu.')
      const value=intent.value,fields={boardVersion:board.version,version:intent.expectedVersion+1,timezone:value.timezone,isPublic:value.isPublic,services:value.services as unknown as Prisma.InputJsonValue,lastCommandKey:command.commandKey,lastActorUserId:ctx.userId}
      if(previous)await tx.appointmentBoardConfiguration.update({where,data:fields})
      else await tx.appointmentBoardConfiguration.create({data:{...key,...fields}})
      await tx.appointmentBoardInstructor.deleteMany({where:key});await tx.appointmentBoardLocation.deleteMany({where:key})
      if(value.instructors.length)await tx.appointmentBoardInstructor.createMany({data:value.instructors.map(row=>({...key,instructorId:row.id,windows:row.windows as unknown as Prisma.InputJsonValue}))})
      if(value.locations.length)await tx.appointmentBoardLocation.createMany({data:value.locations.map(row=>({...key,locationId:row.id,windows:row.windows as unknown as Prisma.InputJsonValue}))})
      const [row]=await tx.$queryRaw<Array<{value:Prisma.JsonValue}>>`SELECT public.stuvin_board_configuration_result(${ctx.organizationId},${intent.boardId}) value`
      if(!row?.value)throw new AppointmentCatalogError('APPOINTMENT_BOARD_CONFIGURATION_UNAVAILABLE',503,'Chưa đọc được cấu hình bảng lịch.')
      return this.record(tx,ctx,command,intentHash,readBoardConfiguration(row.value))
    })
  }
}
