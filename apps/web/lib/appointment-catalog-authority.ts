import { headers } from 'next/headers'
import { type NextRequest } from 'next/server'
import { auth } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { STUDIO_SCOPE_HEADERS } from '@/lib/studio-scope-contract'
import { hasSameRequestOrigin } from '@/lib/request-origin'
import { AppointmentCatalogError, type CatalogActorKind, type CatalogAuthority } from '@stuvin/location/appointment-catalog-contract'

export async function appointmentCatalogAuthority(req:NextRequest,actorKind:CatalogActorKind,selectedOrganizationId?:string,operation:'NEW'|'HISTORY'='NEW'):Promise<CatalogAuthority>{
  const session=await auth.api.getSession({headers:await headers()})
  if(!session?.user||!session.session.id)throw new AppointmentCatalogError('UNAUTHORIZED',401,'Vui lòng đăng nhập lại.')
  const tenant=actorKind==='PORTAL'&&selectedOrganizationId?{organizationId:selectedOrganizationId}:await requireTenant()
  const selectors=[...req.nextUrl.searchParams.getAll('organizationId'),...['x-org-id','x-organization-id','x-tenant-id'].map(name=>req.headers.get(name))].filter(value=>value!==null)
  if(selectors.some(value=>value!==tenant.organizationId)||!tenant.organizationId||tenant.organizationId.length>200)throw new AppointmentCatalogError('STUDIO_CONTEXT_CHANGED',409,'Lựa chọn studio không khớp.')
  if(operation==='NEW'){
    await requireFeatureFlag(tenant.organizationId,'feature_appointments_enabled')
    if(actorKind==='PORTAL')await requireFeatureFlag(tenant.organizationId,'feature_customer_portal_enabled')
  }
  const expectedOrg=req.headers.get(STUDIO_SCOPE_HEADERS.organization),expectedActor=req.headers.get(STUDIO_SCOPE_HEADERS.viewer)
  if((actorKind==='STAFF'&&(expectedOrg!==tenant.organizationId||expectedActor!==session.user.id))
    ||(expectedOrg!==null&&expectedOrg!==tenant.organizationId)||(expectedActor!==null&&expectedActor!==session.user.id))
    throw new AppointmentCatalogError('STUDIO_CONTEXT_CHANGED',409,'Studio hoặc tài khoản đã thay đổi. Vui lòng tải lại.')
  if(req.method!=='GET'){
    const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site')
    const allowed=actorKind==='STAFF'?hasSameRequestOrigin(req)
      :!((origin&&origin!==req.nextUrl.origin&&origin!=='stuvin://')||(!origin&&(site==='cross-site'||site==='same-site')))
    if(!allowed)throw new AppointmentCatalogError('ORIGIN_FORBIDDEN',403,'Yêu cầu không hợp lệ.')
  }
  return{organizationId:tenant.organizationId,userId:session.user.id,sessionId:session.session.id,actorKind}
}
export function catalogResponse(data:unknown,status=200){return Response.json({data},{status,headers:{'Cache-Control':'private, no-store'}})}
