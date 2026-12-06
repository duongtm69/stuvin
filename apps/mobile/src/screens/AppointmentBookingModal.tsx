/** Appointment requests use studio services, instructors and locations from the server. */
import { useEffect, useState, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Alert,
  StyleSheet,
  useColorScheme,
} from "react-native";
import { formatAppointmentMoney,type AppointmentQuoteView,type AppointmentBookingBoard,type AppointmentSlotsView,type AppointmentSlotsRequest } from "@stuvin/api-client";
import {validBoardDate,readMobileAppointmentSlots,appointmentSlotLabel,MobileAppointmentSlotsError} from '../services/appointment-slots';
import {useAppointmentCommandRecovery} from '../services/use-appointment-command-recovery';
import {AppointmentRecoveryPanel} from '../components/AppointmentRecoveryPanel';
import { mobileApiClient } from "../services/api";
import {
  executeIdempotentMutation,
} from "../services/idempotency";
import { tenantService } from "../services/tenant";
import { useNativeScope } from "../services/use-cursor-resource";
import { type AppScreen, type RouteParams } from "../navigation/routes";

export interface AppointmentBookingModalProps {
  onNavigate: (screen: AppScreen, params?: RouteParams) => void;
  onClose: () => void;
}

type Service = {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  profileId:string|null;
  durationMinutes:number|null;
  addons:Array<{id:string;name:string;amount:string;currency:string;durationMinutes:number;maxQuantity:number}>;
  priceAmount: string | null;
  currency: string|null;
  bookable: boolean;
  timezone: string;
  isAllLocations: boolean;
  locationIds: string[];
};
type Teacher = { id: string; organizationId: string; fullName: string };
type Location = { id: string; organizationId: string; name: string };

export function AppointmentBookingModal({
  onNavigate,
  onClose,
}: AppointmentBookingModalProps) {
  const scope = useNativeScope();
  const activeScope=useRef(scope);activeScope.current=scope;
  const busy = useRef(false);
  const mutationController = useRef<AbortController | null>(null);
  const dark = useColorScheme() === "dark";
  const tenant = tenantService.getActiveTenant();
  const [catalogGeneration,setCatalogGeneration]=useState(0);
  const [boards,setBoards]=useState<AppointmentBookingBoard[]>([]);
  const [boardId,setBoardId]=useState("");
  const [services, setServices] = useState<Service[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [localDate, setLocalDate] = useState("");
  const [catalogScope,setCatalogScope]=useState<string|null>(null);
  const [slotSnapshot,setSlotSnapshot]=useState<{intent:string;sequence:number;view:AppointmentSlotsView}|null>(null);
  const [slotChoice,setSlotChoice]=useState<{sequence:number;startAt:string}|null>(null);
  const [loadingSlots,setLoadingSlots]=useState(false);
  const slotsBusy=useRef(false),slotsController=useRef<AbortController|null>(null),quoteController=useRef<AbortController|null>(null),slotSequence=useRef(0);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addons,setAddons]=useState<Record<string,number>>({});
  const [quoted,setQuoted]=useState<{intent:string;quote:AppointmentQuoteView}|null>(null);
  const [quoting,setQuoting]=useState(false);
  const recovery=useAppointmentCommandRecovery(scope,tenant?.id??null);
  const pending=!recovery.canCreate,canRetry=recovery.canRetry;

  const quoteBusy=useRef(false);
  const currentBoards=catalogScope===scope?boards:[];
  const selectedBoard=currentBoards.find(row=>row.id===boardId);
  const bookingServices=services.filter(row=>catalogScope===scope&&selectedBoard?.serviceIds.includes(row.id));
  const bookingTeachers=teachers.filter(row=>catalogScope===scope&&selectedBoard?.instructorIds.includes(row.id));
  const bookingLocations=locations.filter(row=>catalogScope===scope&&selectedBoard?.locationIds.includes(row.id));
  const selectedService=bookingServices.find(row=>row.id===serviceId);
  const selectedAddons=Object.entries(addons).filter(([,quantity])=>quantity>0).map(([addonId,quantity])=>({addonId,quantity})).sort((a,b)=>a.addonId.localeCompare(b.addonId));
  const slotsIntent=JSON.stringify([scope,boardId,selectedBoard?.version,selectedBoard?.configurationVersion,selectedBoard?.timezone,selectedService?.profileId,teacherId,locationId,localDate,selectedAddons]);
  const selectionEpoch=useRef({key:slotsIntent,version:0});
  if(selectionEpoch.current.key!==slotsIntent)selectionEpoch.current={key:slotsIntent,version:selectionEpoch.current.version+1};
  const slots=slotSnapshot?.intent===slotsIntent?slotSnapshot:null;
  const selectedSlot=slots&&slotChoice?.sequence===slots.sequence?slots.view.slots.find(row=>row.startAt===slotChoice.startAt):undefined;
  const quoteSelection=JSON.stringify([slotsIntent,slots?.sequence,slots?.view.catalogRevision,selectedSlot?.startAt,selectedSlot?.utcOffsetMinutes]);
  const currentQuoteSelection=useRef(quoteSelection);currentQuoteSelection.current=quoteSelection;
  const quoteIntent=quoteSelection;
  const quote=selectedSlot&&!loadingSlots&&!slotsBusy.current&&quoted?.intent===quoteIntent?quoted.quote:null;
  const dayReady=!!(selectedBoard&&selectedService?.bookable&&selectedService.profileId&&bookingTeachers.some(row=>row.id===teacherId)&&bookingLocations.some(row=>row.id===locationId)&&validBoardDate(localDate));

  useEffect(()=>{
    slotsController.current?.abort();quoteController.current?.abort();
    slotsBusy.current=false;quoteBusy.current=false;
    setSlotSnapshot(null);setSlotChoice(null);setQuoted(null);setLoadingSlots(false);setQuoting(false);
    return()=>{slotsController.current?.abort();quoteController.current?.abort()};
  },[slotsIntent]);


  useEffect(() => {
    busy.current = false;
    setSending(false);setQuoted(null);setAddons({});setQuoting(false);quoteBusy.current=false;setLocalDate("");
    return () => mutationController.current?.abort();
  }, [scope]);

  useEffect(() => {
    const controller = new AbortController();
    setBoardId("");setBoards([]);setCatalogScope(null);
    setServiceId("");
    setTeacherId("");
    setLocationId("");
    setServices([]);
    setTeachers([]);
    setLocations([]);
    if (!tenant?.id) {
      setError("Vui lòng chọn studio trước khi đặt lịch.");
      return;
    }
    setLoading(true);
    void mobileApiClient.portal
      .appointmentServices(tenant.id, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.success) throw new Error("Invalid services response");
        setCatalogScope(scope);setBoards(result.boards.filter(row=>row.organizationId===tenant.id));setServices(result.services.filter(row=>row.organizationId===tenant.id));
        setTeachers(result.teachers.filter(row=>row.organizationId===tenant.id));
        setLocations(result.locations.filter(row=>row.organizationId===tenant.id));
        setError(null);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            "Không thể tải dịch vụ và huấn luyện viên. Vui lòng thử lại.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [tenant?.id, scope, catalogGeneration]);

  async function submit(){
    if(busy.current||!tenant?.id||recovery.loading||(!recovery.canCreate&&!canRetry)||recovery.canCreate&&(slotsBusy.current||loadingSlots))return;
    const capturedScope=scope,controller=new AbortController();mutationController.current=controller;busy.current=true;setSending(true);
    try{
      let payload:string|undefined;
      if(recovery.canCreate){
        const service=bookingServices.find(row=>row.id===serviceId);
        if(!selectedBoard||!bookingTeachers.some(row=>row.id===teacherId)||!bookingLocations.some(row=>row.id===locationId)||!service?.bookable||!teacherId||!locationId||!selectedSlot||!quote?.available||Date.parse(quote.expiresAt)<=Date.now())throw new Error('Vui lòng xem báo giá còn hiệu lực và chọn khung giờ trống trước khi gửi yêu cầu.');
        if(!service.isAllLocations&&!service.locationIds.includes(locationId))throw new Error('Dịch vụ không mở tại chi nhánh đã chọn.');
        payload=JSON.stringify({appointmentServiceId:serviceId,teacherId,locationId,organizationId:tenant.id,startAt:quote.terms.startAt,durationMinutes:quote.terms.durationMinutes,catalogQuoteId:quote.id,catalogQuoteHash:quote.hash});
      }
      const command=await recovery.commandForPost(payload);
      if(controller.signal.aborted||activeScope.current!==capturedScope)return;
      const result=await executeIdempotentMutation(command.key,key=>{
        if(controller.signal.aborted||activeScope.current!==capturedScope)throw new Error('Phiên yêu cầu đã thay đổi.');
        return mobileApiClient.portal.bookAppointment(JSON.parse(command.payload) as Parameters<typeof mobileApiClient.portal.bookAppointment>[0],{idempotencyKey:key,signal:controller.signal});
      },{maxRetries:0});
      if(controller.signal.aborted||activeScope.current!==capturedScope)return;
      if(!result.success||!result.bookingId)throw new Error('Phản hồi chưa được xác nhận. Hãy kiểm tra yêu cầu cũ.');
      await recovery.finish(result.bookingId);
      if(controller.signal.aborted||activeScope.current!==capturedScope)return;
      setQuoted(null);
      Alert.alert('Đã gửi yêu cầu đặt lịch','Studio sẽ xác nhận lịch hẹn. Bạn có thể xem trạng thái trong lịch đặt.',[{text:'Xem lịch đặt',onPress:()=>{onClose();onNavigate('CustomerBookings')}},{text:'Đóng',onPress:onClose}]);
    }catch(cause){
      if(!controller.signal.aborted&&activeScope.current===capturedScope)Alert.alert('Chưa xác nhận kết quả',`${cause instanceof Error?cause.message:'Không nhận được xác nhận.'} Hãy kiểm tra hoặc gửi lại cùng yêu cầu trước khi tạo lịch khác.`);
    }finally{if(activeScope.current===capturedScope&&!controller.signal.aborted){busy.current=false;setSending(false);}}
  }

  function invalidateSlotSelection(){
    slotsController.current?.abort();quoteController.current?.abort();
    slotsBusy.current=false;quoteBusy.current=false;
    setSlotSnapshot(null);setSlotChoice(null);setQuoted(null);setLoadingSlots(false);setQuoting(false);
  }
  function refreshBoardOptions(){
    setLocalDate('');setSlotSnapshot(null);setSlotChoice(null);setQuoted(null);setCatalogGeneration(current=>current+1);
  }
  async function getSlots(){
    if(slotsBusy.current||pending||sending||!tenant?.id||!selectedBoard||!selectedService?.profileId||!dayReady)return;
    const capturedScope=scope,capturedIntent=slotsIntent,capturedEpoch=selectionEpoch.current.version,sequence=++slotSequence.current;
    const request:AppointmentSlotsRequest={boardId:selectedBoard.id,expectedBoardVersion:selectedBoard.version,expectedConfigurationVersion:selectedBoard.configurationVersion,
      serviceId:selectedService.profileId,instructorId:teacherId,locationId,roomId:null,resourceIds:[],addons:selectedAddons,date:localDate};
    slotsController.current?.abort();quoteController.current?.abort();
    const controller=new AbortController();slotsController.current=controller;slotsBusy.current=true;
    setLoadingSlots(true);setSlotSnapshot(null);setSlotChoice(null);setQuoted(null);setError(null);
    try{
      const result=await mobileApiClient.portal.appointmentSlots({...request,organizationId:tenant.id},{signal:controller.signal});
      if(controller.signal.aborted||activeScope.current!==capturedScope||selectionEpoch.current.version!==capturedEpoch||selectionEpoch.current.key!==capturedIntent)return;
      const view=readMobileAppointmentSlots(result.data,tenant.id,request,selectedBoard);
      setSlotSnapshot({intent:capturedIntent,sequence,view});
    }catch(cause){
      if(controller.signal.aborted||activeScope.current!==capturedScope||selectionEpoch.current.version!==capturedEpoch||selectionEpoch.current.key!==capturedIntent)return;
      if(cause instanceof MobileAppointmentSlotsError&&cause.reason==='STALE_BOARD'||typeof cause==='object'&&cause!==null&&'rawCode'in cause&&['APPOINTMENT_BOARD_SELECTION_STALE','APPOINTMENT_BOARD_SELECTION_UNAVAILABLE'].includes(String(cause.rawCode)))refreshBoardOptions();
      setError(cause instanceof Error?cause.message:'Chưa tải được khung giờ. Vui lòng thử lại.');
    }finally{if(slotsController.current===controller){slotsBusy.current=false;setLoadingSlots(false);}}
  }
  async function getQuote(){
    if(quoteBusy.current||slotsBusy.current||loadingSlots||pending||sending||!tenant?.id||!selectedBoard||!selectedService?.profileId||!dayReady||!slots||!selectedSlot)return;
    const capturedScope=scope,capturedIntent=quoteIntent,capturedSelection=quoteSelection,capturedEpoch=selectionEpoch.current.version;
    quoteBusy.current=true;setQuoting(true);setQuoted(null);setError(null);
    const controller=new AbortController();quoteController.current?.abort();quoteController.current=controller;
    try{
      const result=await mobileApiClient.portal.appointmentQuote({organizationId:tenant.id,boardId:selectedBoard.id,serviceId:selectedService.profileId,instructorId:teacherId,locationId,roomId:null,resourceIds:[],startAt:selectedSlot.startAt,addons:selectedAddons},{signal:controller.signal});
      if(controller.signal.aborted||activeScope.current!==capturedScope||currentQuoteSelection.current!==capturedSelection||selectionEpoch.current.version!==capturedEpoch)return;
      if(!result.data?.id||result.data.board?.boardId!==selectedBoard.id||result.data.terms.organizationId!==tenant.id)throw new Error('Phản hồi báo giá chưa hợp lệ.');
      if(result.data.board.boardVersion!==selectedBoard.version||result.data.board.configurationVersion!==selectedBoard.configurationVersion||result.data.terms.catalogRevision!==slots.view.catalogRevision){
        refreshBoardOptions();throw new Error('Cấu hình bảng lịch hoặc dịch vụ đã thay đổi. Chọn lại bảng lịch, ngày và khung giờ sau khi tải lại.');
      }
      const terms=result.data.terms;
      if(terms.serviceId!==selectedService.profileId||terms.offeringId!==serviceId||terms.instructorId!==teacherId||terms.locationId!==locationId||terms.roomId!==null||terms.resourceIds.length!==0||terms.startAt!==selectedSlot.startAt||terms.endAt!==selectedSlot.endAt||terms.durationMinutes!==slots.view.durationMinutes)throw new Error('Báo giá không khớp khung giờ đã chọn. Vui lòng tải lại.');
      setQuoted({intent:capturedIntent,quote:result.data});
    }catch(cause){if(!controller.signal.aborted&&activeScope.current===capturedScope&&currentQuoteSelection.current===capturedSelection&&selectionEpoch.current.version===capturedEpoch)setError(cause instanceof Error?cause.message:'Chưa lấy được báo giá.');}
    finally{if(quoteController.current===controller){quoteBusy.current=false;setQuoting(false);}}
  }

  const color = dark ? "#f8fafc" : "#0f172a";
  return (
    <View
      style={[
        styles.container,
        { backgroundColor: dark ? "#0f172a" : "#f8fafc" },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color }]}>Đặt lịch dịch vụ riêng</Text>
        <Pressable onPress={onClose} accessibilityRole="button">
          <Text style={styles.link}>Đóng</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <AppointmentRecoveryPanel recovery={recovery} onViewBookings={()=>{onClose();onNavigate('CustomerBookings')}} onReleased={()=>{setQuoted(null);setAddons({})}}/>
        {!pending&&<View style={{gap:10}}>
        {loading && <Text style={styles.muted}>Đang tải dịch vụ...</Text>}
        {error && <Text style={styles.error}>{error}</Text>}
        {!loading && !error && services.length === 0 && (
          <Text style={styles.muted}>Studio chưa mở dịch vụ hẹn riêng.</Text>
        )}
        <Text style={[styles.label, { color }]}>Bảng lịch *</Text>
        {currentBoards.map(board=><Pressable key={board.id} accessibilityRole="button" accessibilityState={{selected:boardId===board.id}} disabled={pending||sending} style={[styles.option,boardId===board.id&&styles.selected]} onPress={()=>{invalidateSlotSelection();setBoardId(board.id);setServiceId('');setTeacherId('');setLocationId('');setAddons({});setQuoted(null)}}><Text style={{color}}>{board.name}</Text><Text style={styles.muted}>{board.timezone} · nhịp {board.slotInterval} phút</Text></Pressable>)}
        {!loading&&!error&&currentBoards.length===0&&<Text style={styles.muted}>Studio chưa mở bảng lịch có phân công và giờ sẵn sàng cho khách đặt.</Text>}
        <Text style={[styles.label, { color }]}>Dịch vụ</Text>
        {bookingServices.map((service) => (
          <Pressable
            key={service.id}
            disabled={pending||sending||!service.bookable}
            onPress={() => {
              invalidateSlotSelection();setServiceId(service.id);setAddons({});setQuoted(null);
              setLocationId("");
            }}
            style={[styles.option, serviceId === service.id && styles.selected]}
          >
            <Text style={[styles.optionTitle, { color }]}>{service.name}</Text>
            {service.description && (
              <Text style={styles.muted}>{service.description}</Text>
            )}
            <Text style={styles.muted}>{service.priceAmount===null||!service.currency?'Chưa có giá hợp lệ':formatAppointmentMoney(service.priceAmount,service.currency)}{service.durationMinutes?` · ${service.durationMinutes} phút`:''}</Text>
          </Pressable>
        ))}
        <Text style={[styles.label, { color }]}>Huấn luyện viên</Text>
        {bookingTeachers.map((teacher) => (
          <Pressable
            key={teacher.id}
            disabled={pending||sending}
            onPress={() => {invalidateSlotSelection();setTeacherId(teacher.id)}}
            style={[styles.option, teacherId === teacher.id && styles.selected]}
          >
            <Text style={{ color }}>{teacher.fullName}</Text>
          </Pressable>
        ))}
        {!loading && teachers.length === 0 && (
          <Text style={styles.muted}>
            Studio chưa cấu hình huấn luyện viên.
          </Text>
        )}
        <Text style={[styles.label, { color }]}>Chi nhánh</Text>
        {bookingLocations
          .filter((location) => {
            const service = services.find((row) => row.id === serviceId);
            return (
              !service ||
              service.isAllLocations ||
              service.locationIds.includes(location.id)
            );
          })
          .map((location) => (
            <Pressable
              key={location.id}
              disabled={pending||sending}
              onPress={() => {invalidateSlotSelection();setLocationId(location.id)}}
              style={[
                styles.option,
                locationId === location.id && styles.selected,
              ]}
            >
              <Text style={{ color }}>{location.name}</Text>
            </Pressable>
          ))}
        {!loading && locations.length === 0 && (
          <Text style={styles.muted}>Studio chưa cấu hình chi nhánh.</Text>
        )}
        <Text style={[styles.label, { color }]}>Ngày theo múi giờ bảng lịch ({selectedBoard?.timezone ?? 'chọn bảng lịch'}) · YYYY-MM-DD</Text>
        <TextInput accessibilityLabel="Ngày theo múi giờ bảng lịch (YYYY-MM-DD)" value={localDate} editable={!pending&&!sending}
          onChangeText={value=>{invalidateSlotSelection();setLocalDate(value)}} placeholder="2026-10-20" placeholderTextColor="#94a3b8" style={[styles.input,{color}]} autoCapitalize="none" />
        {services.find(row=>row.id===serviceId)?.addons.map(addon=><View key={addon.id}><Text style={{color}}>{addon.name} · {formatAppointmentMoney(addon.amount,addon.currency)} · +{addon.durationMinutes} phút</Text><TextInput accessibilityLabel={`Số lượng ${addon.name}, tối đa ${addon.maxQuantity}`} keyboardType="number-pad" editable={!pending&&!sending} value={String(addons[addon.id]??0)} onChangeText={value=>{if(/^\d{0,2}$/.test(value)){const quantity=Number(value);if(quantity<=addon.maxQuantity){invalidateSlotSelection();setAddons(previous=>({...previous,[addon.id]:quantity}));}}}} style={[styles.input,{color}]}/></View>)}
        <Pressable accessibilityRole="button" disabled={loadingSlots||pending||sending||!dayReady} onPress={()=>void getSlots()} style={styles.option}><Text style={styles.link}>{loadingSlots?'Đang tải khung giờ…':'Tải khung giờ trống'}</Text></Pressable>
        {slots&&<View style={{gap:10}}><Text style={[styles.label,{color}]}>Chọn khung giờ · {slots.view.board.timezone}</Text>
          {slots.view.slots.length===0&&<Text style={styles.muted}>Không có khung giờ trống trong ngày đã chọn. Chọn ngày khác hoặc tải lại.</Text>}
          {slots.view.slots.map(slot=><Pressable key={slot.startAt} accessibilityRole="button" accessibilityLabel={'Chọn '+appointmentSlotLabel(slot)} accessibilityState={{selected:selectedSlot?.startAt===slot.startAt}}
            disabled={pending||sending} style={[styles.option,selectedSlot?.startAt===slot.startAt&&styles.selected]} onPress={()=>{quoteController.current?.abort();quoteBusy.current=false;setQuoting(false);setSlotChoice({sequence:slots.sequence,startAt:slot.startAt});setQuoted(null)}}><Text style={{color}}>{appointmentSlotLabel(slot)}</Text></Pressable>)}
          <Text style={styles.muted}>Khung giờ gợi ý chưa giữ chỗ. Báo giá và lúc đặt lịch sẽ kiểm tra lại.</Text></View>}
        <Pressable accessibilityRole="button" disabled={quoting||loadingSlots||pending||sending||!selectedSlot} onPress={()=>void getQuote()} style={styles.option}><Text style={styles.link}>{quoting?'Đang lấy báo giá…':'Xem giá và kiểm tra khung giờ'}</Text></Pressable>
        {quote&&<View><Text style={{color}}>{formatAppointmentMoney(quote.terms.amount,quote.terms.currency)} · {quote.terms.durationMinutes} phút</Text><Text style={styles.muted}>{quote.available?'Khung giờ đang trống. Hệ thống kiểm tra lại khi đặt lịch.':quote.conflictReason??'Khung giờ không khả dụng.'}</Text><Text style={styles.muted}>Báo giá hết hạn: {new Date(quote.expiresAt).toLocaleTimeString('vi-VN')}</Text></View>}
        <Text style={styles.muted}>
          Đây là yêu cầu đặt lịch. Studio sẽ xác nhận sau khi kiểm tra thời
          gian.
        </Text>
        </View>}
      </ScrollView>
      <Pressable
        onPress={() => void submit()}
        disabled={sending||quoting||recovery.loading||(!canRetry&&(!recovery.canCreate||loading||loadingSlots||!quote?.available||!serviceId||!teacherId||!locationId||!selectedSlot))}
        style={styles.button}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>
          {sending?"Đang gửi...":canRetry?"Thử lại cùng yêu cầu":"Gửi yêu cầu đặt lịch"}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 16,
    alignItems: "center",
  },
  title: { fontSize: 20, fontWeight: "800" },
  link: { color: "#4f46e5", fontWeight: "700" },
  content: { padding: 16, gap: 10 },
  label: { fontWeight: "700", marginTop: 8 },
  option: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  selected: { borderColor: "#4f46e5", borderWidth: 2 },
  optionTitle: { fontWeight: "700" },
  muted: { color: "#64748b", fontSize: 13 },
  error: { color: "#ef4444" },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    padding: 12,
  },
  button: {
    backgroundColor: "#4f46e5",
    padding: 16,
    alignItems: "center",
    margin: 16,
    borderRadius: 12,
  },
  buttonText: { color: "#ffffff", fontWeight: "700" },
});
