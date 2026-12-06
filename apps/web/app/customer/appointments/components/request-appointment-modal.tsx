"use client";

/**
 * apps/web/app/customer/appointments/components/request-appointment-modal.tsx
 *
 * Interactive service appointment booking modal for customers.
 * Connects to real database offerings, instructors, locations, and rooms.
 */

import {useCustomerAppointmentRecovery} from '@/components/appointments/use-customer-appointment-recovery';
import {CustomerAppointmentRecoveryPanel} from '@/components/appointments/customer-appointment-recovery-panel';
import {customerAppointmentRequest,withAppointmentRequestDeadline} from '@/lib/customer-appointment-request';
import {authClient} from '@/lib/auth-client';
import {formatMoney} from '@/lib/money';
import type {AppointmentSlotsRequest,AppointmentSlotsView} from '@stuvin/api-client';
import type {AppointmentQuoteView,AppointmentBookingBoard} from '@stuvin/location/appointment-catalog-contract';
import { CustomerAppointmentDialog } from '@/components/appointments/customer-appointment-dialog';
import React, { useState, useEffect, useRef, useMemo } from "react";
import { useLocale } from "next-intl";
import Image from "next/image";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  X,
  CalendarBlank,
  Clock,
  User,
  MapPin,
  CurrencyCircleDollar,
  NotePencil,
  SpinnerGap,
  CheckCircle,
} from "@phosphor-icons/react";

export interface AppointmentServiceItem {
  id: string;
  organizationId: string;
  studioName: string;
  name: string;
  description?: string | null;
  profileId:string|null;
  durationMinutes:number|null;
  addons:Array<{id:string;name:string;amount:string;currency:string;durationMinutes:number;maxQuantity:number}>;
  priceAmount:string|null;
  bookable: boolean;
  isAllLocations: boolean;
  locationIds: string[];
  currency:string|null;
}

export interface AppointmentTeacherItem {
  id: string;
  organizationId: string;
  studioName: string;
  fullName: string;
  avatarUrl?: string | null;
  specialties?: string[] | null;
  bio?: string | null;
}

export interface AppointmentLocationItem {
  id: string;
  organizationId: string;
  studioName: string;
  name: string;
  address?: string | null;
  rooms: Array<{ id: string; name: string; capacity?: number | null }>;
}

export interface AppointmentStudioItem {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
  currency: string;
  timezone?: string | null;
}

interface AppointmentServicesResponse {
  success: boolean;
  boards: AppointmentBookingBoard[];
  studios: AppointmentStudioItem[];
  services: AppointmentServiceItem[];
  teachers: AppointmentTeacherItem[];
  locations: AppointmentLocationItem[];
}

interface RequestAppointmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
}

export function RequestAppointmentModal({
  isOpen,
  onClose,
  onSuccessToast,
  onErrorToast,
}: RequestAppointmentModalProps) {
  const locale = useLocale();
  const isVi = locale !== "en";
  const queryClient = useQueryClient();
  const {data:session,isPending:sessionLoading}=authClient.useSession();
  const scope=session?JSON.stringify([session.user.id,session.session.id,typeof window==='undefined'?'':window.location.origin]):null;
  const currentScope=useRef(scope);currentScope.current=scope;
  const currentOpen=useRef(isOpen);currentOpen.current=isOpen;
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
  const requests=useRef(new Set<AbortController>());
  useEffect(()=>{const active=requests.current;return()=>{for(const pending of active)pending.abort();active.clear()}},[scope,isOpen]);
  async function request<T>(url:string,options:RequestInit={}) {
    const controller=new AbortController();requests.current.add(controller);
    try{return await customerAppointmentRequest<T>(url,{...options,signal:controller.signal})}
    finally{requests.current.delete(controller)}
  }

  // 1. Fetch real services, instructors, locations
  const { data, isLoading, error:catalogError, refetch:reloadCatalog } = useQuery<AppointmentServicesResponse>({
    queryKey: ["customer-appointment-services",scope],
    queryFn: async ({signal}) => {
      const {response,result}=await customerAppointmentRequest<AppointmentServicesResponse>("/api/customer/appointment-services",{signal});
      if(!response.ok)throw new Error(isVi ? "Không thể tải studio và dịch vụ. Vui lòng thử lại." : "Unable to load studios and services. Please try again.");
      return result;
    },
    enabled:isOpen&&scope!==null,
    staleTime: 60000,
  });

  const studios = useMemo(()=>data?.studios??[],[data?.studios]);
  const allServices = data?.services || [];
  const allTeachers = data?.teachers || [];
  const allLocations = data?.locations || [];

  // Form states
  const [selectedStudioId, setSelectedStudioId] = useState<string>("");
  const [selectedBoardId,setSelectedBoardId]=useState("");
  const [selectedServiceId, setSelectedServiceId] = useState<string>("");
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>("");
  const [selectedLocationId, setSelectedLocationId] = useState<string>("");
  const [selectedRoomId, setSelectedRoomId] = useState<string>("");

  // Tomorrow's date as default
  const tomorrowStr = new Date(Date.now() + 86400000)
    .toISOString()
    .slice(0, 10);
  const [selectedDate, setSelectedDate] = useState<string>(tomorrowStr);
  const [selectedStartAt, setSelectedStartAt] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [addons,setAddons]=useState<Record<string,number>>({});
  const [quoted,setQuoted]=useState<{intent:string;quote:AppointmentQuoteView}|null>(null);
  const [quoting,setQuoting]=useState(false);
  const recovery=useCustomerAppointmentRecovery(session?.user.id??null,session?.session.id??null,selectedStudioId,isOpen);
  const pending=!recovery.canCreate;
  const canRetry=recovery.canRetry;
  const quoteBusy=useRef(false);



  // Sync default studio & service selection
  useEffect(() => {
    const firstStudio = studios[0];
    if (firstStudio && !selectedStudioId) {
      setSelectedStudioId(firstStudio.id);
    }
  }, [studios, selectedStudioId]);

  const boards=(data?.boards??[]).filter(board=>board.organizationId===selectedStudioId);
  const selectedBoard=boards.find(board=>board.id===selectedBoardId);

  // Filter items by selected studio
  const filteredServices = allServices.filter(
    (s) => s.organizationId === selectedStudioId && !!selectedBoard?.serviceIds.includes(s.id),
  );
  const filteredTeachers = allTeachers.filter(
    (t) => t.organizationId === selectedStudioId && !!selectedBoard?.instructorIds.includes(t.id),
  );
  const selectedService = filteredServices.find(
    (s) => s.id === selectedServiceId,
  );
  const filteredLocations = allLocations.filter(
    (l) =>
      l.organizationId === selectedStudioId && !!selectedBoard?.locationIds.includes(l.id) &&
      (!selectedService ||
        selectedService.isAllLocations ||
        selectedService.locationIds.includes(l.id)),
  );

  useEffect(() => {
    const firstService = filteredServices.find((service) => service.bookable);
    if (
      firstService &&
      (!selectedServiceId ||
        !filteredServices.some((s) => s.id === selectedServiceId && s.bookable))
    ) {
      setSelectedServiceId(firstService.id);
    }
  }, [filteredServices, selectedServiceId]);

  useEffect(() => {
    const firstLoc = filteredLocations[0];
    if (
      firstLoc &&
      (!selectedLocationId ||
        !filteredLocations.some((l) => l.id === selectedLocationId))
    ) {
      setSelectedLocationId(firstLoc.id);
      const firstRoom = firstLoc.rooms[0];
      if (firstRoom) {
        setSelectedRoomId(firstRoom.id);
      } else {
        setSelectedRoomId("");
      }
    }
  }, [filteredLocations, selectedLocationId]);

  const selectedLocation = filteredLocations.find(
    (l) => l.id === selectedLocationId,
  );
  const availableRooms = selectedLocation?.rooms || [];

  const selectedTeacher = filteredTeachers.find(
    (t) => t.id === selectedTeacherId,
  );
  const slotsInput=useMemo<(AppointmentSlotsRequest & {organizationId:string})|null>(()=>{
    if(!selectedBoard||!selectedService?.profileId||!selectedTeacher||!selectedLocation||!selectedDate)return null;
    return {organizationId:selectedStudioId,boardId:selectedBoard.id,expectedBoardVersion:selectedBoard.version,
      expectedConfigurationVersion:selectedBoard.configurationVersion,serviceId:selectedService.profileId,
      instructorId:selectedTeacherId,locationId:selectedLocationId,roomId:selectedRoomId||null,resourceIds:[],
      addons:Object.entries(addons).filter(([,quantity])=>quantity>0).map(([addonId,quantity])=>({addonId,quantity})).sort((a,b)=>a.addonId.localeCompare(b.addonId)),date:selectedDate};
  },[selectedBoard,selectedService,selectedTeacher,selectedLocation,selectedStudioId,selectedTeacherId,selectedLocationId,selectedRoomId,selectedDate,addons]);
  const slotsIntent=JSON.stringify(slotsInput);
  const {data:slotsResult,isFetching:slotsLoading,error:slotsError,refetch:reloadSlots}=useQuery({
    queryKey:['customer-appointment-slots',scope,slotsIntent],
    queryFn:async({signal})=>{
      if(!slotsInput)throw new Error(isVi ? 'Chọn đủ dịch vụ, giáo viên, cơ sở và ngày.' : 'Select a service, instructor, location, and date.');
      const {response,result}=await customerAppointmentRequest<{data?:AppointmentSlotsView;error?:string}>('/api/customer/appointment-slots',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(slotsInput),signal,
      });
      if(!response.ok)throw new Error(result.error??(isVi ? 'Không thể tải khung giờ trống.' : 'Unable to load available time slots.'));
      const value=result.data;
      if(!value||value.organizationId!==slotsInput.organizationId||value.date!==slotsInput.date||value.board.id!==slotsInput.boardId
        ||value.board.version!==slotsInput.expectedBoardVersion||value.board.configurationVersion!==slotsInput.expectedConfigurationVersion)
        throw new Error(isVi ? 'Cấu hình bảng lịch đã thay đổi. Vui lòng tải lại dữ liệu và chọn lại khung giờ.' : 'Schedule board configuration has changed. Please reload and select a slot again.');
      return value;
    },enabled:isOpen&&scope!==null&&!pending&&slotsInput!==null,retry:false,staleTime:0,
  });
  // Options carry exact UTC instants; a repeated DST wall time remains two distinct choices.
  const selectedSlot=slotsError?undefined:slotsResult?.slots.find(slot=>slot.startAt===selectedStartAt);
  const slotsContext=JSON.stringify([scope,isOpen,slotsIntent]);
  const slotsEpoch=useRef({intent:slotsContext,version:0});
  if(slotsEpoch.current.intent!==slotsContext)slotsEpoch.current={intent:slotsContext,version:slotsEpoch.current.version+1};
  const refreshingSlots=useRef<{epoch:number;sequence:number}|null>(null),refreshSequence=useRef(0);
  const quoteSelection=JSON.stringify([scope,selectedStudioId,selectedBoardId,selectedServiceId,selectedTeacherId,selectedLocationId,selectedRoomId,selectedDate,selectedStartAt,Object.entries(addons).sort(),slotsResult?.generatedAt,slotsResult?.catalogRevision,selectedSlot?.endAt]);
  const currentQuoteSelection=useRef(quoteSelection);currentQuoteSelection.current=quoteSelection;
  const quoteIntent=JSON.stringify([quoteSelection,selectedBoard?.version,selectedBoard?.configurationVersion]);
  const quote=selectedSlot&&!slotsLoading&&quoted?.intent===quoteIntent&&quoted.quote.terms.catalogRevision===slotsResult?.catalogRevision&&quoted.quote.terms.startAt===selectedSlot.startAt?quoted.quote:null;
  async function refreshDay(refreshCatalog=false){
    const epoch=slotsEpoch.current.version;
    if(refreshingSlots.current?.epoch===epoch)return;
    const sequence=++refreshSequence.current;refreshingSlots.current={epoch,sequence};setQuoted(null);
    try{if(refreshCatalog)await reloadCatalog();if(slotsEpoch.current.version===epoch)await reloadSlots()}
    finally{if(refreshingSlots.current?.sequence===sequence)refreshingSlots.current=null}
  }
  useEffect(()=>{setSelectedStartAt('');setQuoted(null)},[slotsIntent,scope]);
  const slotLabel=(slot:AppointmentSlotsView['slots'][number])=>{
    const absolute=Math.abs(slot.utcOffsetMinutes),hours=String(Math.floor(absolute/60)).padStart(2,'0'),minutes=String(absolute%60).padStart(2,'0');
    return `${slot.localStart} (UTC${slot.utcOffsetMinutes>=0?'+':'-'}${hours}:${minutes})`;
  };


  const submitting = useRef(false);
  useEffect(()=>{submitting.current=false;quoteBusy.current=false;setQuoting(false);setQuoted(null);setAddons({});setNotes('');setSelectedStudioId('');setSelectedBoardId('');setSelectedServiceId('');setSelectedTeacherId('');setSelectedLocationId('');setSelectedRoomId('')},[scope]);
  useEffect(()=>{setAddons({});setQuoted(null)},[selectedServiceId]);
  async function freshSession(captured:string){
    const controller=new AbortController();requests.current.add(controller);
    try{
      const fresh=await withAppointmentRequestDeadline(signal=>authClient.getSession({query:{disableCookieCache:true},fetchOptions:{signal}}),controller.signal);
      if(!mounted.current||!currentOpen.current||currentScope.current!==captured||fresh.error||fresh.data?.user.id!==session?.user.id||fresh.data?.session.id!==session?.session.id)throw new Error(isVi ? 'Phiên đăng nhập đã thay đổi. Vui lòng tải lại và kiểm tra yêu cầu cũ.' : 'Your session changed. Please reload and check your previous request.');
    }finally{requests.current.delete(controller)}
  }
  async function getQuote(){
    if(quoteBusy.current||refreshingSlots.current?.epoch===slotsEpoch.current.version||pending||!scope||!selectedService?.profileId||!selectedBoard||!selectedTeacher||!selectedLocation||!selectedSlot||slotsLoading)return;
    const captured=scope,intent=quoteIntent,selection=quoteSelection;quoteBusy.current=true;setQuoting(true);setQuoted(null);
    try{
      await freshSession(captured);
      const {response,result:body}=await request<{error?:string;data?:AppointmentQuoteView}>('/api/customer/appointment-quotes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({organizationId:selectedStudioId,boardId:selectedBoard.id,serviceId:selectedService.profileId,instructorId:selectedTeacherId,locationId:selectedLocationId,roomId:selectedRoomId||null,resourceIds:[],startAt:selectedSlot.startAt,addons:Object.entries(addons).filter(([,quantity])=>quantity>0).map(([addonId,quantity])=>({addonId,quantity}))})});
      if(currentScope.current!==captured||currentQuoteSelection.current!==selection)return;
      if(!response.ok)throw new Error(body.error??(isVi ? 'Chưa lấy được báo giá.' : 'Unable to fetch quote.'));
      const value=body.data as AppointmentQuoteView;
      if(!value?.id||value.board?.boardId!==selectedBoard.id||value.terms.organizationId!==selectedStudioId||value.terms.actorUserId!==session?.user.id)throw new Error(isVi ? 'Báo giá cần kiểm tra lại.' : 'Quote needs verification.');
      if(value.board?.boardVersion!==selectedBoard.version||value.board.configurationVersion!==selectedBoard.configurationVersion){
        await reloadCatalog();
        if(!mounted.current||!currentOpen.current||currentScope.current!==captured||currentQuoteSelection.current!==selection)return;
        setSelectedStartAt('');
        throw new Error(isVi ? 'Cấu hình bảng lịch đã thay đổi. Kiểm tra bảng vừa tải lại và chọn lại giờ.' : 'Schedule board configuration changed. Please review the refreshed board and pick a time again.');
      }
      if(value.terms.catalogRevision!==slotsResult?.catalogRevision||value.terms.startAt!==selectedSlot.startAt||value.terms.endAt!==selectedSlot.endAt||value.terms.durationMinutes!==slotsResult?.durationMinutes){
        setSelectedStartAt('');onErrorToast(isVi ? 'Dịch vụ hoặc khung giờ vừa thay đổi. Vui lòng chọn lại sau khi tải khung giờ mới.' : 'Service or slot just changed. Please select again after slots refresh.');void reloadSlots();return;
      }
      setQuoted({intent,quote:value});
    }catch(error){if(mounted.current&&currentOpen.current&&currentScope.current===captured&&currentQuoteSelection.current===selection)onErrorToast(error instanceof Error?error.message:(isVi ? 'Chưa lấy được báo giá.' : 'Unable to fetch quote.'))}
    finally{if(mounted.current&&currentScope.current===captured){quoteBusy.current=false;setQuoting(false)}}
  }


  // Booking Mutation
  const bookMutation = useMutation({
    onMutate:()=>({capturedScope:scope}),
    mutationFn: async () => {
      if(!scope)throw new Error(isVi ? 'Vui lòng đăng nhập lại.' : 'Please sign in again.');
      const captured=scope;
      let payload:string|undefined;
      if(recovery.canCreate){
        if(refreshingSlots.current?.epoch===slotsEpoch.current.version||!selectedBoard||!selectedTeacher||!selectedLocation||!selectedSlot||slotsLoading||!selectedService?.bookable||!quote?.available||Date.parse(quote.expiresAt)<=Date.now())throw new Error(isVi ? 'Vui lòng xem báo giá còn hiệu lực và chọn khung giờ trống.' : 'Please review a valid quote and select an available slot.');
        payload=JSON.stringify({organizationId:selectedStudioId,appointmentServiceId:selectedServiceId,teacherId:selectedTeacherId,locationId:selectedLocationId,roomId:selectedRoomId||undefined,startAt:quote.terms.startAt,durationMinutes:quote.terms.durationMinutes,catalogQuoteId:quote.id,catalogQuoteHash:quote.hash,notes:notes.trim()||undefined});
      }
      const command=await recovery.commandForPost(payload);
      if(currentScope.current!==captured)throw new Error(isVi ? 'Phiên yêu cầu đã thay đổi. Chưa gửi lịch hẹn.' : 'Request session changed. Appointment was not submitted.');
      const {response:res,result:json} = await request<{success?:boolean;bookingId?:string;error?:string;message?:string}>("/api/customer/book", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key":command.key,
        },
        body:command.payload,
      });

      if(currentScope.current!==captured)throw new Error(isVi ? 'Phiên đăng nhập đã thay đổi.' : 'Session has changed.');
      if(!res.ok){
        void recovery.check().catch(()=>{});
        throw new Error(json.error||(isVi ? 'Chưa xác nhận kết quả. Hãy thử lại cùng yêu cầu.' : 'Result unconfirmed. Please retry the same request.'));
      }
      if(!json.success||typeof json.bookingId!=='string')throw new Error(isVi ? 'Phản hồi chưa được xác nhận. Hãy thử lại cùng yêu cầu.' : 'Response unconfirmed. Please retry the same request.');
      await recovery.finish(json.bookingId);
      return{...json,capturedScope:captured};
    },
    onSuccess: (resData) => {
      if(!mounted.current||currentScope.current!==resData.capturedScope)return;
      if(!currentOpen.current){void queryClient.invalidateQueries({queryKey:["customer-bookings"]});return;}
      setQuoted(null);setNotes('');
      onSuccessToast(resData.message || (isVi ? "Đã gửi yêu cầu đặt lịch dịch vụ!" : "Appointment request submitted!"));
      queryClient.invalidateQueries({ queryKey: ["customer-bookings"] });
      onClose();
    },
    onError: (err: Error,_variables,context) => {
      if(!mounted.current||!currentOpen.current||context?.capturedScope!==currentScope.current)return;
      onErrorToast(
        err.message || (isVi ? "Không thể gửi yêu cầu đặt lịch. Vui lòng thử lại." : "Could not submit appointment request. Please try again."),
      );
    },
    onSettled: () => {
      submitting.current = false;
    },
  });


  if (!isOpen) return null;


  return (
    <CustomerAppointmentDialog label={isVi ? "Đặt lịch dịch vụ" : "Book appointment"} size="lg" onClose={onClose}>
      <div
        className="relative w-full max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── HEADER ── */}
        <div className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-center justify-between bg-[var(--bg-surface)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-primary)] flex items-center justify-center">
              <CalendarBlank size={22} weight="bold" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)] font-manrope">
                {isVi ? "Đặt lịch dịch vụ với huấn luyện viên" : "Book an appointment with an instructor"}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {isVi ? "Tập luyện cá nhân hóa theo mục tiêu và thể trạng của bạn" : "Personalized training tailored to your goals and fitness level"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer border-none bg-transparent"
          >
            <X size={18} />
          </button>
        </div>

        {/* ── BODY ── */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs">
          {sessionLoading&&<p role="status">{isVi ? 'Đang kiểm tra phiên đăng nhập…' : 'Checking your session…'}</p>}
          {!sessionLoading&&!session&&<p role="alert">{isVi ? 'Vui lòng đăng nhập lại để kiểm tra yêu cầu của bạn.' : 'Please sign in again to check your request.'}</p>}
          {catalogError&&<div role="alert" className="grid gap-2"><p>{isVi ? 'Chưa tải được studio và dịch vụ. Yêu cầu đã lưu vẫn được giữ nguyên.' : 'Unable to load studios and services. Any saved request is preserved.'}</p><button type="button" className="underline" onClick={()=>void reloadCatalog()}>{isVi ? 'Thử tải lại' : 'Retry'}</button></div>}
          {!isLoading&&!catalogError&&scope&&studios.length===0&&<p role="status">{isVi ? 'Chưa có studio cấp quyền truy cập cho tài khoản này. Vui lòng liên hệ studio để đối chiếu yêu cầu cũ.' : 'No studio has granted access to this account yet. Please contact the studio to verify previous requests.'}</p>}
          {studios.length>1&&<label className="grid gap-1">Studio<select className="rounded border p-2" value={selectedStudioId} disabled={bookMutation.isPending} onChange={event=>{setSelectedStudioId(event.target.value);setSelectedBoardId('');setSelectedServiceId('');setSelectedTeacherId('');setSelectedLocationId('');setSelectedRoomId('');setQuoted(null);setNotes('')}}>{studios.map(studio=><option key={studio.id} value={studio.id}>{studio.name}</option>)}</select></label>}
          <CustomerAppointmentRecoveryPanel key={`${scope}:${selectedStudioId}`} recovery={recovery} onViewBookings={()=>{void queryClient.invalidateQueries({queryKey:["customer-bookings"]});onClose()}} onReleased={()=>{setQuoted(null);setNotes('');setAddons({})}}/>
          {isLoading ? (
            <div className="py-16 text-center text-xs text-[var(--text-muted)] flex flex-col items-center justify-center gap-3">
              <SpinnerGap
                size={24}
                className="animate-spin text-[var(--brand-primary)]"
              />
              <span>{isVi ? "Đang tải danh sách dịch vụ và huấn luyện viên..." : "Loading services and instructors..."}</span>
            </div>
          ) : (
            <fieldset disabled={pending||bookMutation.isPending} hidden={pending} className="min-w-0 border-0 p-0 m-0 space-y-5">
              <label className="grid gap-2 font-semibold">{isVi ? 'Bảng lịch *' : 'Booking board *'}<select aria-label={isVi ? "Bảng lịch đặt hẹn" : "Appointment booking board"} value={selectedBoardId} className="min-h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-base" onChange={event=>{setSelectedBoardId(event.target.value);setSelectedServiceId('');setSelectedTeacherId('');setSelectedLocationId('');setSelectedRoomId('');setQuoted(null);setAddons({})}}><option value="">{isVi ? 'Chọn bảng lịch' : 'Select booking board'}</option>{boards.map(board=><option key={board.id} value={board.id}>{board.name}</option>)}</select></label>
              {boards.length===0&&<p role="status">{isVi ? 'Studio chưa mở bảng lịch có phân công và giờ sẵn sàng cho khách đặt.' : 'This studio has not opened a booking board with available hours yet.'}</p>}
              {/* 2. CHỌN DỊCH VỤ (OFFERING SERVICE) */}
              <div>
                <label className="block font-semibold text-[var(--text-primary)] mb-2 flex items-center gap-1.5">
                  <CurrencyCircleDollar
                    size={15}
                    className="text-[var(--brand-primary)]"
                  />
                  <span>{isVi ? "Dịch vụ tập luyện (* Bắt buộc)" : "Training service (* Required)"}</span>
                </label>
                {filteredServices.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-[var(--border-default)] text-center text-[var(--text-muted)]">
                    {selectedBoard
                      ? (isVi ? 'Bảng lịch này chưa mở dịch vụ hẹn riêng nào.' : 'This booking board has no appointment services available yet.')
                      : (isVi ? 'Chọn bảng lịch để xem dịch vụ có thể đặt.' : 'Select a booking board to view available services.')}
                  </div>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {filteredServices.map((srv) => (
                      <button
                        type="button"
                        disabled={!srv.bookable}
                        key={srv.id}
                        onClick={() => setSelectedServiceId(srv.id)}
                        className={`w-full text-left p-3.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between gap-3 ${
                          selectedServiceId === srv.id
                            ? "border-[var(--brand-primary)] bg-[var(--brand-surface)]/60 text-[var(--text-primary)] ring-1 ring-[var(--brand-primary)]"
                            : "border-[var(--border-default)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)]"
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-[var(--text-primary)]">
                              {srv.name}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
                              {srv.durationMinutes??'—'} {isVi ? 'phút cơ bản' : 'base min'}
                            </span>
                          </div>
                          {srv.description && (
                            <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                              {srv.description}
                            </p>
                          )}
                        </div>
                        <span className="font-extrabold text-xs text-[var(--brand-text)] shrink-0">
                          {srv.priceAmount === null||!srv.currency
                            ? (isVi ? "Chưa có giá hợp lệ" : "Price unavailable")
                            : formatMoney(srv.priceAmount, srv.currency)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. CHỌN HUẤN LUYỆN VIÊN */}
              <div>
                <label className="block font-semibold text-[var(--text-primary)] mb-2 flex items-center gap-1.5">
                  <User size={15} className="text-[var(--brand-primary)]" />
                  <span>{isVi ? "Huấn luyện viên phụ trách" : "Instructor"}</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {filteredTeachers.map((tch) => (
                    <button
                      type="button"
                      key={tch.id}
                      onClick={() => setSelectedTeacherId(tch.id)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all flex items-center gap-2.5 ${
                        selectedTeacherId === tch.id
                          ? "border-[var(--brand-primary)] bg-[var(--brand-surface)] ring-1 ring-[var(--brand-primary)] font-bold"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div className="w-8 h-8 rounded-full bg-[var(--brand-surface)] text-[var(--brand-primary)] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden border border-[var(--border-subtle)]">
                        {tch.avatarUrl ? (
                          <Image
                            src={tch.avatarUrl}
                            alt={tch.fullName}
                            unoptimized
                            width={32}
                            height={32}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          tch.fullName.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="overflow-hidden">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {tch.fullName}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] truncate">
                          {tch.specialties?.length
                            ? tch.specialties.join(", ")
                            : (isVi ? "Chưa cập nhật chuyên môn" : "No specialties listed")}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. CHỌN ĐỊA ĐIỂM & PHÒNG TẬP */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-[var(--text-primary)] mb-1.5 flex items-center gap-1.5">
                    <MapPin size={15} className="text-[var(--brand-primary)]" />
                    <span>{isVi ? "Chi nhánh / Cơ sở" : "Location"}</span>
                  </label>
                  <select
                    aria-label={isVi ? "Chi nhánh" : "Location"}
                    value={selectedLocationId}
                    onChange={(e) => {
                      setSelectedLocationId(e.target.value);
                      setSelectedRoomId("");
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                  >
                    {filteredLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[var(--text-primary)] mb-1.5">
                    {isVi ? "Phòng tập" : "Room"}
                  </label>
                  <select
                    aria-label={isVi ? "Phòng tập" : "Room"}
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    disabled={availableRooms.length === 0}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] disabled:opacity-50"
                  >
                    {availableRooms.length === 0 ? (
                      <option value="">{isVi ? "Studio tự sắp xếp phòng" : "Auto-assigned by studio"}</option>
                    ) : (
                      availableRooms.map((rm) => (
                        <option key={rm.id} value={rm.id}>
                          {rm.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* 5. NGÀY & KHUNG GIỜ */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-semibold text-[var(--text-primary)] mb-1.5 flex items-center gap-1.5">
                      <CalendarBlank
                        size={15}
                        className="text-[var(--brand-primary)]"
                      />
                      <span>{isVi ? "Ngày tập hẹn" : "Appointment date"}</span>
                    </label>
                    <input
                      aria-label={isVi ? "Ngày tập hẹn" : "Appointment date"}
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[var(--text-primary)] mb-1.5 flex items-center gap-1.5">
                      <Clock
                        size={15}
                        className="text-[var(--brand-primary)]"
                      />
                      <span>{isVi ? "Giờ bắt đầu" : "Start time"}</span>
                    </label>
                    <select aria-label={isVi ? "Khung giờ trống tại studio" : "Available studio time slots"} value={selectedSlot?.startAt??''}
                      disabled={!slotsInput||slotsLoading||!!slotsError||pending}
                      onChange={event=>setSelectedStartAt(event.target.value)}
                      className="min-h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-base text-[var(--text-primary)]">
                      <option value="">{slotsLoading ? (isVi ? 'Đang tải khung giờ…' : 'Loading slots…') : (isVi ? 'Chọn khung giờ trống' : 'Select an available slot')}</option>
                      {slotsResult?.slots.map(slot=><option key={slot.startAt} value={slot.startAt}>{slotLabel(slot)}</option>)}
                    </select>
                  </div>
                </div>

                <p className="text-sm text-[var(--text-muted)]">
                  {selectedBoard
                    ? (isVi
                        ? `Giờ theo ${selectedBoard.timezone}, bắt đầu theo nhịp ${selectedBoard.slotInterval} phút. Chọn khung giờ đang trống; hệ thống kiểm tra lại khi lấy báo giá và đặt lịch.`
                        : `Times in ${selectedBoard.timezone}, starting in ${selectedBoard.slotInterval}-minute intervals. Select an available slot; availability is re-verified at quote and booking.`)
                    : (isVi ? 'Chọn bảng lịch để xem múi giờ.' : 'Select a booking board to view timezone.')}
                </p>
              </div>

              {slotsError&&<div role="alert" className="rounded border p-3 text-red-600"><p>{slotsError instanceof Error?slotsError.message:(isVi ? 'Không thể tải khung giờ trống.' : 'Unable to load available slots.')}</p><button type="button" className="min-h-11 rounded border px-3" onClick={()=>void refreshDay(true)}>{isVi ? 'Tải lại dữ liệu và khung giờ' : 'Reload data and slots'}</button></div>}
              {slotsInput&&!slotsLoading&&!slotsError&&slotsResult?.slots.length===0&&<p role="status">{isVi ? 'Không có khung giờ trống cho lựa chọn này. Hãy chọn ngày, giáo viên hoặc cơ sở khác.' : 'No available slots for this selection. Please try another date, instructor, or location.'}</p>}
              {slotsInput&&!slotsLoading&&!slotsError&&!!slotsResult?.slots.length&&<button type="button" className="min-h-11 rounded border px-3" onClick={()=>void refreshDay()}>{isVi ? 'Cập nhật khung giờ trống' : 'Refresh available slots'}</button>}
              {selectedService&&<fieldset className="grid gap-2"><legend>{isVi ? 'Dịch vụ bổ sung' : 'Add-ons'}</legend>{selectedService.addons.map(addon=><label key={addon.id}>{addon.name} · {formatMoney(addon.amount,addon.currency)} · +{addon.durationMinutes} {isVi ? 'phút' : 'min'}<input className="block rounded border p-2" type="number" min={0} max={addon.maxQuantity} value={addons[addon.id]??0} onChange={event=>setAddons(previous=>({...previous,[addon.id]:Number(event.target.value)}))}/></label>)}</fieldset>}
              <button type="button" disabled={quoting||pending||slotsLoading||!selectedSlot||!selectedBoard||!selectedTeacherId||!selectedLocationId||!selectedService?.profileId} onClick={()=>void getQuote()} className="rounded border p-3">{quoting ? (isVi ? 'Đang lấy báo giá…' : 'Getting quote…') : (isVi ? 'Xem giá và kiểm tra khung giờ' : 'Check price & availability')}</button>
              {quote&&<div role="status" className="rounded border p-3"><strong>{formatMoney(quote.terms.amount,quote.terms.currency)} · {quote.terms.durationMinutes} {isVi ? 'phút' : 'min'}</strong>{quote.terms.addons.map(row=><p key={row.addonId}>{row.name} × {row.quantity}</p>)}<p>{quote.available ? (isVi ? 'Khung giờ đang trống. Hệ thống sẽ kiểm tra lại khi đặt lịch.' : 'Time slot is available. Availability will be re-checked upon booking.') : (quote.conflictReason??(isVi ? 'Khung giờ không khả dụng.' : 'Time slot is unavailable.'))}</p><p>{isVi ? 'Báo giá hết hạn:' : 'Quote expires:'} {new Date(quote.expiresAt).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US')}</p></div>}
              {/* 6. GHI CHÚ CHO HUẤN LUYỆN VIÊN */}
              <div>
                <label className="block font-semibold text-[var(--text-primary)] mb-1.5 flex items-center gap-1.5">
                  <NotePencil
                    size={15}
                    className="text-[var(--brand-primary)]"
                  />
                  <span>{isVi ? "Ghi chú cho Huấn luyện viên (Không bắt buộc)" : "Notes for Instructor (Optional)"}</span>
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isVi ? "Ví dụ: Mục tiêu phục hồi khớp vai, đau mỏi thắt lưng, muốn kiểm tra tư thế cột sống..." : "e.g. Shoulder recovery focus, lower back tension, posture check..."}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
                />
              </div>

              {/* 7. SUMMARY BOX */}
              {selectedService && (
                <div className="p-4 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] space-y-2">
                  <div className="font-bold text-xs text-[var(--text-primary)] flex items-center justify-between">
                    <span>{isVi ? "Tóm tắt lịch đặt" : "Booking summary"}</span>
                    <span className="text-[var(--brand-text)] font-extrabold">
                      {quote?formatMoney(quote.terms.amount,quote.terms.currency):(isVi ? 'Xem báo giá để xác nhận tổng tiền' : 'Check quote to confirm total')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--text-muted)]">
                    <div>
                      {isVi ? "Dịch vụ:" : "Service:"}{" "}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {selectedService.name}
                      </span>
                    </div>
                    <div>
                      {isVi ? "HLV:" : "Instructor:"}{" "}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {selectedTeacher?.fullName || (isVi ? "Chưa chọn giáo viên" : "Not selected")}
                      </span>
                    </div>
                    <div>
                      {isVi ? "Thời gian:" : "Time:"}{" "}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {selectedDate} ({selectedSlot?slotLabel(selectedSlot):(isVi ? 'Chưa chọn khung giờ' : 'No slot selected')}) ·{" "}
                        {selectedBoard?.timezone}
                      </span>
                    </div>
                    <div>
                      {isVi ? "Địa điểm:" : "Location:"}{" "}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {selectedLocation?.name || "Studio"}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </fieldset>
          )}
        </div>

        {/* ── FOOTER ACTIONS ── */}
        <div className="px-6 py-4 border-t border-[var(--border-subtle)] flex items-center justify-end gap-3 bg-[var(--bg-surface)]">
          <button
            type="button"
            onClick={onClose}
            disabled={bookMutation.isPending}
            className="px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer bg-transparent"
          >
            {isVi ? "Hủy bỏ" : "Cancel"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (submitting.current) return;
              submitting.current = true;
              bookMutation.mutate();
            }}
            disabled={
              bookMutation.isPending||quoting||recovery.loading||(!canRetry&&(!recovery.canCreate||slotsLoading||!selectedSlot||!quote?.available||!selectedService?.bookable||!selectedTeacherId||!selectedLocationId||isLoading))
            }
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:bg-[var(--brand-primary-hover)] transition-all cursor-pointer border-none shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {bookMutation.isPending ? (
              <>
                <SpinnerGap size={15} className="animate-spin" />
                <span>{isVi ? "Đang gửi yêu cầu..." : "Submitting request..."}</span>
              </>
            ) : (
              <>
                <CheckCircle size={15} weight="bold" />
                <span>{canRetry ? (isVi ? 'Thử lại cùng yêu cầu' : 'Retry same request') : (isVi ? 'Xác nhận gửi yêu cầu' : 'Confirm request')}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </CustomerAppointmentDialog>
  );
}
