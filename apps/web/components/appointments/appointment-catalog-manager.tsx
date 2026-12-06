'use client'

import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {useLocale} from 'next-intl'
import {matchesScopedPermission} from '@stuvin/auth/permission-match'
import type {AppointmentCatalogView,CatalogServiceRow,CatalogNamedRow,CatalogAddonRow,CatalogRateRow,CatalogAssignmentRow} from '@stuvin/location/appointment-catalog-contract'
import {authClient} from '@/lib/auth-client'
import {useStudioIdentity,useStudioPermissions} from '@/components/studio-permissions'
import {studioScopeHeaders} from '@/lib/studio-scope-contract'
import {formatMoney} from '@/lib/money'
import {Button} from '@/components/ui/button'

type Kind='services'|'categories'|'addons'|'levels'|'instructorLevels'|'levelRates'|'instructorRates'
type Row=CatalogServiceRow|CatalogNamedRow|CatalogAddonRow|CatalogRateRow|CatalogAssignmentRow
interface Editor {kind:Kind;row:Row|null}
const inputClass='w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm'
function Field({label,children}:{label:string;children:ReactNode}){return <label className="grid gap-1 text-sm"><span>{label}</span>{children}</label>}

export function AppointmentCatalogManager(){
  const locale=useLocale(),en=locale==='en',identity=useStudioIdentity(),permissions=useStudioPermissions(),queryClient=useQueryClient()
  const {data:session}=authClient.useSession()
  const scope=identity&&session?.user.id===identity.viewerUserId&&session.session.id?JSON.stringify([identity.organizationId,identity.viewerUserId,session.session.id]):null
  const current=useRef(scope);current.current=scope
  const canManage=permissions.some(p=>matchesScopedPermission(p,'offering.manage'))
  const canPrice=permissions.some(p=>matchesScopedPermission(p,'pricing.manage'))
  const canRead=permissions.some(p=>matchesScopedPermission(p,'offering.read'))
  const [tab,setTab]=useState<Kind>('services'),[editor,setEditor]=useState<Editor|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState<string|null>(null),[uncertain,setUncertain]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null),saving=useRef(false)
  const query=useQuery<{data:AppointmentCatalogView}>({queryKey:['appointment-catalog',scope],enabled:!!scope&&canRead,retry:false,queryFn:async({signal})=>{
    if(!identity||!scope)throw new Error(en?'Reload your studio session.':'Tải lại phiên studio.')
    const response=await fetch('/api/appointments/catalog',{signal,headers:studioScopeHeaders(identity),cache:'no-store'})
    const body=await response.json();if(!response.ok)throw new Error(body.error??(en?'Could not load catalog.':'Chưa tải được danh mục.'))
    return body
  }})
  const catalog=query.data?.data
  useEffect(()=>{setEditor(null);setMessage(null);setUncertain(false);setBusy(false);saving.current=false},[scope])
  useEffect(()=>{const node=dialog.current;if(editor&&!node?.open)node?.showModal();else if(!editor&&node?.open)node.close()},[editor])
  const text=(vi:string,english:string)=>en?english:vi
  const name=(rows:Array<{id:string|null;name:string|null}>,id:string|null|undefined)=>rows.find(row=>row.id===id)?.name??'—'
  const reload=useCallback(async()=>{await query.refetch();await queryClient.invalidateQueries({queryKey:['appointments-services',scope]})},[query,queryClient,scope])
  async function save(kind:Kind,value:Record<string,unknown>){
    if(saving.current||!scope||!identity||!session||!canManage||uncertain)return
    const priceWrite=['addons','instructorLevels','levelRates','instructorRates'].includes(kind)||kind==='services'&&value.price!==undefined
    if(priceWrite&&!canPrice){setMessage(text('Bạn cần quyền quản lý giá.','Pricing permission is required.'));return}
    saving.current=true;setBusy(true);setMessage(null)
    const captured=scope;let dispatched=false
    try{
      const fresh=await authClient.getSession({query:{disableCookieCache:true}})
      if(current.current!==captured)return
      if(fresh.error||!fresh.data||fresh.data.user.id!==identity.viewerUserId||fresh.data.session.id!==session.session.id)throw new Error(text('Phiên đăng nhập thay đổi. Vui lòng tải lại.','Your session changed. Reload this page.'))
      dispatched=true
      const response=await fetch('/api/appointments/catalog',{method:'POST',headers:{'Content-Type':'application/json',...studioScopeHeaders(identity)},body:JSON.stringify({kind,value})})
      const body=await response.json().catch(()=>null)
      if(current.current!==captured)return
      if(!response.ok){
        if(response.status>=500||[408,425,429,499].includes(response.status)){setUncertain(true);throw new Error(text('Chưa xác nhận kết quả lưu. Tải lại dữ liệu và đối chiếu trước khi gửi tiếp.','Save outcome is unknown. Reload and review records before another write.'))}
        dispatched=false;throw new Error(body?.error??text('Chưa lưu được danh mục.','Could not save catalog.'))
      }
      if(!body||!body.data){setUncertain(true);throw new Error(text('Phản hồi lưu chưa hợp lệ. Hãy đối chiếu dữ liệu.','The save response could not be verified. Review the records.'))}
      dispatched=false;setEditor(null);setMessage(text('Đã lưu. Đang đọc lại dữ liệu từ máy chủ.','Saved. Reloading the server records.'));await reload()
    }catch(error){if(current.current===captured){if(dispatched)setUncertain(true);setMessage(error instanceof Error?error.message:text('Chưa lưu được.','Save failed.'))}}
    finally{if(current.current===captured){saving.current=false;setBusy(false)}}
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!editor||!catalog)return
    const form=new FormData(event.currentTarget),read=(key:string)=>String(form.get(key)??'').trim(),number=(key:string)=>Number(read(key))
    const {kind,row}=editor
    if(kind==='services'){
      const service=row as CatalogServiceRow|null
      const addons=catalog.addons.filter(addon=>form.has(`addon:${addon.id}`)).map(addon=>({addonId:addon.id,maxQuantity:number(`quantity:${addon.id}`)}))
      const price=read('amount'),currency=read('currency')
      const changedPrice=!service||price!==service.amount||currency!==service.currency
      await save(kind,{...(service?.id?{id:service.id}:{}),...(service?{offeringId:service.offeringId,offeringExpectedVersion:service.offeringVersion}:{}),expectedVersion:service?.version??0,
        name:read('name'),description:read('description'),categoryId:read('categoryId')||null,durationMinutes:number('durationMinutes'),status:read('status'),addons,
        ...(changedPrice&&price?{price,currency}:{})})
      return
    }
    const value:Record<string,unknown>={...(row?{id:row.id}:{}),expectedVersion:row?.version??0}
    if(kind==='categories'||kind==='addons'||kind==='levels')Object.assign(value,{name:read('name'),description:read('description'),status:read('status')})
    if(kind==='categories')value.color=read('color')
    if(kind==='addons')Object.assign(value,{amount:read('amount'),currency:read('currency'),durationMinutes:number('durationMinutes')})
    if(kind==='instructorLevels')Object.assign(value,{instructorId:read('instructorId'),levelId:read('levelId')||null})
    if(kind==='levelRates'||kind==='instructorRates')Object.assign(value,{serviceId:read('serviceId'),amount:read('amount'),currency:read('currency'),status:read('status'),...(kind==='levelRates'?{levelId:read('levelId')}:{instructorId:read('instructorId')})})
    await save(kind,value)
  }
  const titles:Record<Kind,string>={services:text('Dịch vụ','Services'),categories:text('Danh mục','Categories'),addons:text('Dịch vụ bổ sung','Add-ons'),levels:text('Hạng giá','Price levels'),instructorLevels:text('Hạng huấn luyện viên','Instructor levels'),levelRates:text('Giá theo hạng','Service level rates'),instructorRates:text('Giá riêng huấn luyện viên','Instructor service rates')}
  const rows:Row[]=catalog?.[tab]??[]
  function canEdit(kind:Kind){return canManage&&(!['addons','instructorLevels','levelRates','instructorRates'].includes(kind)||canPrice)&&!busy&&!uncertain}
  const editing=editor?.row as Partial<CatalogServiceRow&CatalogAddonRow&CatalogRateRow&CatalogAssignmentRow>&{color?:string}|null
  const kind=editor?.kind
  const isNamed=kind==='services'||kind==='categories'||kind==='addons'||kind==='levels'
  const select=(key:string,label:string,options:Array<{id:string|null;name:string|null}>,empty=false)=><Field label={label}><select className={inputClass} name={key} defaultValue={String((editing as Record<string,unknown>|null)?.[key]??'')} required={!empty} aria-readonly={!!editing&&(key==='instructorId'||key==='serviceId'||key==='levelId'&&kind==='levelRates')}><option value="">{empty?text('Không phân hạng','No level'):text('Chọn…','Choose…')}</option>{options.map(row=><option key={row.id} value={row.id??''}>{row.name??row.id}</option>)}</select></Field>
  return <section className="grid gap-4" aria-label={text('Danh mục lịch hẹn','Appointment catalog')}>
    <div className="flex flex-wrap gap-2">{(Object.keys(titles)as Kind[]).map(key=><Button key={key} variant={tab===key?'primary':'secondary'} onClick={()=>setTab(key)}>{titles[key]}</Button>)}</div>
    <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{titles[tab]}</h2><Button disabled={!scope||!catalog||!canEdit(tab)} onClick={()=>{setMessage(null);setEditor({kind:tab,row:null})}}>{text('Thêm mới','Add')}</Button></div>
    {message&&<p role={uncertain?'alert':'status'}>{message}</p>}
    {uncertain&&<div className="grid gap-2 rounded-lg border p-3"><p>{text('Đọc lại và kiểm tra bản ghi đã lưu trước khi tạo thao tác khác.','Reload and inspect the saved records before starting another change.')}</p><Button variant="secondary" onClick={()=>void reload().then(()=>setMessage(text('Đã đọc lại. Kiểm tra dữ liệu bên dưới.','Reloaded. Review the records below.')))}>{text('Đọc lại dữ liệu','Reload records')}</Button><Button variant="secondary" onClick={()=>{if(window.confirm(text('Bạn đã đối chiếu và xác định kết quả thao tác trước?','Have you reviewed and resolved the previous save outcome?'))){setUncertain(false);setEditor(null)}}}>{text('Đã đối chiếu kết quả','I reviewed the outcome')}</Button></div>}
    {!canRead?<p>{text('Bạn cần quyền xem danh mục.','Catalog read permission is required.')}</p>:query.isPending?<p role="status">{text('Đang tải…','Loading…')}</p>:query.error?<div role="alert"><p>{query.error.message}</p><Button variant="secondary" onClick={()=>void query.refetch()}>{text('Thử lại','Retry')}</Button></div>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th className="p-2">{text('Tên / lựa chọn','Name / selection')}</th><th className="p-2">{text('Giá / cấu hình','Price / configuration')}</th><th className="p-2">{text('Trạng thái','Status')}</th><th className="p-2">{text('Thao tác','Actions')}</th></tr></thead><tbody>{rows.map(row=>{
      const value=row as Partial<CatalogServiceRow&CatalogAddonRow&CatalogRateRow&CatalogAssignmentRow>,rowKey=tab==='services'?value.offeringId:row.id
      const label=value.name??(tab==='instructorLevels'?name(catalog!.instructors,value.instructorId):`${name(catalog!.services,value.serviceId)} · ${tab==='levelRates'?name(catalog!.levels,value.levelId):name(catalog!.instructors,value.instructorId)}`)
      return <tr key={rowKey} className="border-t border-[var(--color-border)]"><td className="p-2">{label}</td><td className="p-2">{value.amount!=null&&value.currency?formatMoney(value.amount,value.currency,locale):tab==='instructorLevels'?name(catalog!.levels,value.levelId):'—'}{value.durationMinutes!=null&&` · ${value.durationMinutes} ${text('phút','min')}`}{value.configurationRequired&&<span className="block">{text('Cần cấu hình thời lượng trước khi đặt lịch.','Configure duration before booking.')}</span>}</td><td className="p-2">{value.status??'—'}</td><td className="p-2"><Button variant="secondary" disabled={!canEdit(tab)} onClick={()=>{setMessage(null);setEditor({kind:tab,row})}}>{text('Sửa','Edit')}</Button></td></tr>
    })}{rows.length===0&&<tr><td className="p-4" colSpan={4}>{text('Chưa có bản ghi.','No records yet.')}</td></tr>}</tbody></table></div>}
    <dialog ref={dialog} onCancel={event=>{if(busy){event.preventDefault();return}setEditor(null)}} onClose={()=>{if(!busy)setEditor(null)}} className="m-auto max-h-[90vh] w-[min(42rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-[var(--color-text)] backdrop:bg-black/50" aria-labelledby="appointment-catalog-editor-title">
      {editor&&catalog&&<form onSubmit={submit} className="grid gap-4" key={`${kind}:${editing?.id??(editing as CatalogServiceRow|null)?.offeringId??'new'}`}>
        <h3 id="appointment-catalog-editor-title" className="text-lg font-semibold">{titles[editor.kind]}</h3>
        <fieldset disabled={busy||uncertain} className="grid gap-3">
          {isNamed&&<><Field label={text('Tên *','Name *')}><input autoFocus className={inputClass} name="name" required maxLength={200} defaultValue={editing?.name??''}/></Field><Field label={text('Mô tả','Description')}><textarea className={inputClass} name="description" maxLength={2000} defaultValue={editing?.description??''}/></Field></>}
          {kind==='categories'&&<Field label={text('Màu *','Color *')}><input name="color" type="color" defaultValue={editing?.color??'#4F46E5'}/></Field>}
          {kind==='services'&&<>{select('categoryId',text('Danh mục','Category'),catalog.categories.filter(row=>row.status==='ACTIVE'),true)}<Field label={text('Thời lượng cơ bản (phút) *','Base duration (minutes) *')}><input className={inputClass} name="durationMinutes" type="number" min={1} max={1440} required defaultValue={editing?.durationMinutes??''}/></Field><fieldset className="grid gap-2"><legend>{text('Dịch vụ bổ sung được phép','Eligible add-ons')}</legend>{catalog.addons.filter(row=>row.status==='ACTIVE').map(addon=>{const link=catalog.links.find(row=>row.serviceId===editing?.id&&row.addonId===addon.id&&row.enabled);return <div key={addon.id} className="flex flex-wrap items-center gap-2"><label><input type="checkbox" name={`addon:${addon.id}`} defaultChecked={!!link}/> {addon.name} · {formatMoney(addon.amount,addon.currency,locale)} · +{addon.durationMinutes} {text('phút','min')}</label><Field label={text('Số lượng tối đa','Maximum quantity')}><input className={inputClass} name={`quantity:${addon.id}`} type="number" min={1} max={20} defaultValue={link?.maxQuantity??1}/></Field></div>})}</fieldset></>}
          {(kind==='services'||kind==='addons'||kind==='levelRates'||kind==='instructorRates')&&<div className="grid grid-cols-2 gap-3"><Field label={text('Số tiền *','Amount *')}><input className={inputClass} name="amount" type="text" inputMode="decimal" autoComplete="off" maxLength={20} required={kind!=='services'||!editing} readOnly={!canPrice} defaultValue={editing?.amount??''}/></Field><Field label={text('Tiền tệ *','Currency *')}><input className={inputClass} name="currency" pattern="[A-Z]{3}" maxLength={3} required={kind!=='services'||!editing} readOnly={!canPrice} defaultValue={editing?.currency??''}/></Field></div>}
          {kind==='addons'&&<Field label={text('Thời lượng bổ sung (phút) *','Additional duration (minutes) *')}><input className={inputClass} name="durationMinutes" type="number" min={0} max={1440} required defaultValue={editing?.durationMinutes??''}/></Field>}
          {(kind==='levelRates'||kind==='instructorRates')&&select('serviceId',text('Dịch vụ *','Service *'),catalog.services.filter(row=>row.id&&row.status==='ACTIVE'))}
          {(kind==='instructorLevels'||kind==='instructorRates')&&select('instructorId',text('Huấn luyện viên *','Instructor *'),catalog.instructors)}
          {(kind==='instructorLevels'||kind==='levelRates')&&select('levelId',text('Hạng giá','Price level'),catalog.levels.filter(row=>row.status==='ACTIVE'),kind==='instructorLevels')}
          {kind!=='instructorLevels'&&<Field label={text('Trạng thái','Status')}><select className={inputClass} name="status" defaultValue={editing?.status??'ACTIVE'}>{kind==='services'&&<option value="DRAFT">{text('Bản nháp','Draft')}</option>}<option value="ACTIVE">{text('Hoạt động','Active')}</option><option value="ARCHIVED">{text('Lưu trữ','Archived')}</option></select></Field>}
        </fieldset>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={()=>setEditor(null)}>{text('Đóng','Close')}</Button><Button type="submit" disabled={busy||uncertain||!canEdit(editor.kind)}>{busy?text('Đang lưu…','Saving…'):text('Lưu','Save')}</Button></div>
      </form>}
    </dialog>
  </section>
}
