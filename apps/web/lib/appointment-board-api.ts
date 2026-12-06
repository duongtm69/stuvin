import type { NextRequest } from 'next/server'
import { AppointmentCatalogError } from '@stuvin/location/appointment-catalog-contract'
import { appointmentCatalogAuthority, catalogResponse } from './appointment-catalog-authority'
import { appointmentCatalogErrorResponse } from './appointment-catalog-error'

export async function appointmentBoardAuthority(req: NextRequest, history = false) {
  const keys = history && req.method === 'GET' ? ['organizationId', 'commandKey'] : ['organizationId']
  if ([...req.nextUrl.searchParams.keys()].some(key => !keys.includes(key))
    || keys.some(key => req.nextUrl.searchParams.getAll(key).length > 1))
    throw new AppointmentCatalogError('APPOINTMENT_BOARD_INPUT_INVALID', 400, 'Lựa chọn bảng lịch chưa hợp lệ.')
  const actor = await appointmentCatalogAuthority(req, 'STAFF', undefined, history ? 'HISTORY' : 'NEW')
  if (req.headers.get('x-stuvin-expected-session-id') !== actor.sessionId)
    throw new AppointmentCatalogError('STUDIO_CONTEXT_CHANGED', 409, 'Phiên làm việc đã thay đổi. Vui lòng tải lại.')
  return actor
}

export async function appointmentBoardBody(req: NextRequest, maximumBytes = 65536): Promise<unknown> {
  const reader=req.body?.getReader(),chunks:Uint8Array[]=[],decoder=new TextDecoder('utf-8',{fatal:true})
  let bytes=0
  if(reader)try{while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>maximumBytes){await reader.cancel();throw new AppointmentCatalogError('APPOINTMENT_BOARD_INPUT_TOO_LARGE',413,'Yêu cầu bảng lịch vượt kích thước cho phép.')}chunks.push(next.value)}}finally{reader.releaseLock()}
  const buffer=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){buffer.set(chunk,offset);offset+=chunk.byteLength}
  try { return JSON.parse(decoder.decode(buffer)) as unknown }
  catch { throw new AppointmentCatalogError('APPOINTMENT_BOARD_INPUT_INVALID', 400, 'Thông tin bảng lịch chưa hợp lệ.') }
}

const sqlErrors: Record<string, { status: number; message: string }> = {
  APPOINTMENT_BOARD_CONFIGURATION_INVALID: {status:400,message:'Phân công hoặc giờ sẵn sàng chưa hợp lệ.'},
  APPOINTMENT_BOARD_CONFIGURATION_COMMAND_REQUIRED: {status:409,message:'Yêu cầu cấu hình cần được đối chiếu lại.'},
  APPOINTMENT_BOARD_CONFIGURATION_CONFLICT: {status:409,message:'Bảng lịch hoặc phân công đã thay đổi. Vui lòng đọc lại.'},
  APPOINTMENT_BOARD_CONFIGURATION_EVIDENCE_REQUIRED: {status:409,message:'Kết quả phân công cần được đối chiếu.'},
  APPOINTMENT_BOARD_INSTRUCTOR_UNAVAILABLE: {status:422,message:'Giáo viên không còn khả dụng trong studio này.'},
  APPOINTMENT_BOARD_LOCATION_UNAVAILABLE: {status:422,message:'Địa điểm không còn khả dụng trong studio này.'},
  APPOINTMENT_BOARD_CONTEXT_REQUIRED: { status: 403, message: 'Quyền truy cập bảng lịch không còn hợp lệ.' },
  APPOINTMENT_BOARD_COMMAND_REQUIRED: { status: 409, message: 'Yêu cầu bảng lịch cần được đối chiếu lại.' },
  APPOINTMENT_BOARD_INPUT_INVALID: { status: 400, message: 'Thông tin bảng lịch chưa hợp lệ.' },
  APPOINTMENT_BOARD_VERSION_CONFLICT: { status: 409, message: 'Bảng lịch đã thay đổi. Vui lòng tải lại.' },
  APPOINTMENT_BOARD_SERVICE_UNAVAILABLE: { status: 422, message: 'Dịch vụ không còn khả dụng trong studio này.' },
  APPOINTMENT_BOARD_EVIDENCE_REQUIRED: { status: 409, message: 'Kết quả thay đổi bảng lịch cần được đối chiếu.' },
  APPOINTMENT_CATALOG_SESSION_UNAVAILABLE: { status: 401, message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' },
  APPOINTMENT_CATALOG_PERMISSION_REQUIRED: { status: 403, message: 'Bạn không có quyền thực hiện thao tác bảng lịch.' },
  APPOINTMENT_CATALOG_MEMBERSHIP_UNAVAILABLE: { status: 403, message: 'Quyền truy cập studio không còn hợp lệ.' },
  APPOINTMENT_CATALOG_ORGANIZATION_UNAVAILABLE: { status: 403, message: 'Studio không còn khả dụng.' },
  APPOINTMENT_CATALOG_STUDIO_RESTRICTED: { status: 403, message: 'Studio hiện bị giới hạn truy cập.' },
  APPOINTMENT_CATALOG_FEATURE_DISABLED: { status: 403, message: 'Tính năng lịch hẹn hiện không được bật.' },
  APPOINTMENT_CATALOG_CUSTOM_ROLE_UNAVAILABLE: { status: 403, message: 'Quyền truy cập studio cần được kiểm tra lại.' },
}
/** Expose controlled protocol errors, never SQL text or customer-supplied values. */
export function appointmentBoardErrorResponse(error: unknown): Response {
  if (error instanceof AppointmentCatalogError && error.statusCode === 413)
    return Response.json({ error: error.message, code: error.code }, { status: 413, headers: { 'Cache-Control': 'private, no-store' } })
  if (error && typeof error === 'object' && 'code' in error) {
    const value = error as { code?: unknown; meta?: { message?: unknown; database_error?: unknown } }
    if (value.code === 'P2010' || value.code === 'P2004') {
      const message = [value.meta?.message, value.meta?.database_error].filter((part): part is string => typeof part === 'string').join('\n')
      const token = message.match(/(?:^|ERROR:\s*)(APPOINTMENT_[A-Z_]+)(?:$|[\r\n])/m)?.[1]
      const mapped = token ? sqlErrors[token] : undefined
      if (token && mapped) error = new AppointmentCatalogError(token, mapped.status, mapped.message)
    }
  }
  if(error instanceof Error&&error.name==='PrismaClientUnknownRequestError'){
    // Prisma delegates may wrap a trigger error without a P-code. Match only the actual PostgreSQL error envelope.
    const token=error.message.match(/(?:^|\n)ConnectorError\(ConnectorError \{[^\n]*kind: QueryError\(PostgresError \{ code: "(?:23514|42501)", message: "(APPOINTMENT_[A-Z_]+)", severity: "ERROR",/)?.[1]
    const mapped=token?sqlErrors[token]:undefined
    if(token&&mapped)error=new AppointmentCatalogError(token,mapped.status,mapped.message)
  }
  return appointmentCatalogErrorResponse(error)
}
export const boardResponse = catalogResponse
