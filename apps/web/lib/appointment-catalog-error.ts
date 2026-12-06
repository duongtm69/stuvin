import {AppointmentCatalogError} from '@stuvin/location/appointment-catalog-contract'
import {handleApiError} from '@/lib/api-response'
const conflict=new Set(['APPOINTMENT_QUOTE_STALE','APPOINTMENT_PARTICIPANT_UNAVAILABLE','APPOINTMENT_QUOTE_BINDING_UNAVAILABLE','APPOINTMENT_QUOTE_APPOINTMENT_MISMATCH','APPOINTMENT_QUOTE_BINDING_EVIDENCE_REQUIRED','APPOINTMENT_QUOTE_AMENDMENT_REQUIRED','APPOINTMENT_SERVICE_CONFIGURATION_REQUIRED','APPOINTMENT_SERVICE_UNAVAILABLE','APPOINTMENT_CATEGORY_UNAVAILABLE','APPOINTMENT_LOCATION_UNAVAILABLE','APPOINTMENT_INSTRUCTOR_UNAVAILABLE','APPOINTMENT_ROOM_UNAVAILABLE','APPOINTMENT_RESOURCE_UNAVAILABLE','APPOINTMENT_BASE_PRICE_NOT_UNIQUE','APPOINTMENT_PRICE_LEVEL_UNAVAILABLE','APPOINTMENT_LEVEL_PRICE_NOT_CONFIGURED','APPOINTMENT_PRICE_CURRENCY_MISMATCH','APPOINTMENT_ADDON_UNAVAILABLE','APPOINTMENT_ADDON_NOT_ELIGIBLE'])
const denied=new Set(['APPOINTMENT_BUYER_ACCESS_REQUIRED', 'APPOINTMENT_CATALOG_APP_CONTEXT_REQUIRED', 'APPOINTMENT_CATALOG_CUSTOM_ROLE_UNAVAILABLE', 'APPOINTMENT_CATALOG_FEATURE_DISABLED', 'APPOINTMENT_CATALOG_MEMBERSHIP_UNAVAILABLE', 'APPOINTMENT_CATALOG_ORGANIZATION_UNAVAILABLE', 'APPOINTMENT_CATALOG_PERMISSION_INVALID', 'APPOINTMENT_CATALOG_PERMISSION_REQUIRED', 'APPOINTMENT_CATALOG_PORTAL_ACCESS_REQUIRED', 'APPOINTMENT_CATALOG_STUDIO_RESTRICTED', 'APPOINTMENT_CATALOG_STUDIO_UNAVAILABLE', 'APPOINTMENT_CATALOG_TENANT_REQUIRED', 'APPOINTMENT_DEPENDENT_ACCESS_REQUIRED', 'APPOINTMENT_QUOTE_ACTOR_REQUIRED', 'APPOINTMENT_QUOTE_BINDING_UNAVAILABLE', 'APPOINTMENT_SERVICE_NOT_PUBLIC'])
const invalid=new Set(['APPOINTMENT_QUOTE_INPUT_INVALID','APPOINTMENT_RESOURCE_INPUT_INVALID','APPOINTMENT_DUPLICATE_ADDON','APPOINTMENT_ADDON_INPUT_INVALID','APPOINTMENT_QUOTE_TOTAL_INVALID','APPOINTMENT_CATALOG_MONEY_PRECISION_INVALID'])
/** Map only controlled protocol tokens. Never echo a database message or SQL payload. */
export function appointmentCatalogErrorResponse(error:unknown):Response{
  let mapped=error
  if(error&&typeof error==='object'&&'code'in error){
    const value=error as {code?:unknown;meta?:{message?:unknown};message?:unknown}
    if(value.code==='P2010'){
      const message=typeof value.meta?.message==='string'?value.meta.message:''
      const token=message.match(/\bAPPOINTMENT_[A-Z_]+\b/)?.[0]
      if(token==='APPOINTMENT_BOARD_SELECTION_REQUIRED')mapped=new AppointmentCatalogError(token,400,'Chọn bảng lịch đã cấu hình trước khi xem báo giá.')
      else if(token==='APPOINTMENT_BOARD_SELECTION_STALE'||token==='APPOINTMENT_BOARD_SELECTION_UNAVAILABLE')mapped=new AppointmentCatalogError(token,409,'Phân công hoặc giờ sẵn sàng đã thay đổi. Vui lòng xem lại bảng lịch và báo giá.')
      else if(token==='APPOINTMENT_CATALOG_SESSION_UNAVAILABLE')mapped=new AppointmentCatalogError(token,401,'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
      else if(token&&denied.has(token))mapped=new AppointmentCatalogError(token,403,'Quyền truy cập lịch hẹn không còn hợp lệ.')
      else if(token&&conflict.has(token))mapped=new AppointmentCatalogError(token,409,'Dịch vụ hoặc báo giá đã thay đổi. Vui lòng đọc lại dữ liệu và chọn báo giá mới.')
      else if(token&&invalid.has(token))mapped=new AppointmentCatalogError(token,400,'Thông tin lựa chọn hoặc số tiền chưa hợp lệ.')
    }
  }
  if(mapped instanceof AppointmentCatalogError){
    const status=[400,401,403,404,409,422,503].includes(mapped.statusCode)?mapped.statusCode:500
    const body=status===500?{error:'Không thể xử lý yêu cầu lịch hẹn. Vui lòng thử lại.',code:'APPOINTMENT_CATALOG_UNEXPECTED_ERROR'}:{error:mapped.message,code:mapped.code}
    return Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
  }
  const response=handleApiError(mapped);response.headers.set('Cache-Control','private, no-store');return response
}
