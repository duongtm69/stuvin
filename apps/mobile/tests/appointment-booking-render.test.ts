import { createElement } from "react";
import {
  act,
  create,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";
import { Pressable, TextInput } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authService } from "../src/services/auth";
import { tenantService } from "../src/services/tenant";
import { AppointmentBookingModal } from "../src/screens/AppointmentBookingModal";
import { clearSecureStoreForTest } from './mocks/expo-secure-store';
import type { AppointmentQuoteView, AppointmentSlotsView, AppointmentSlotsRequest } from '@stuvin/api-client';

const { alert } = vi.hoisted(() => ({ alert: vi.fn() }));
vi.mock("react-native", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  Alert: { alert },
}));
const catalog = {
  success: true,
  studios: [
    {
      id: "org-a",
      name: "STUVIN Studio",
      timezone: "Asia/Ho_Chi_Minh",
      currency: "AUD",
    },
  ],
  boards: [{id:'board-a',organizationId:'org-a',name:'STUVIN Appointment Board',version:1,configurationVersion:1,timezone:'Australia/Sydney',slotInterval:30,serviceIds:['service-a'],instructorIds:['teacher-a'],locationIds:['location-a']}],
  services: [
    {
      id: "service-a",
      organizationId: "org-a",
      name: "STUVIN Service",
      description: null,
      priceAmount: '125.0000',
      profileId: 'profile-a',
      durationMinutes: 60,
      addons: [],
      currency: "AUD",
      bookable: true,
      timezone: "Asia/Ho_Chi_Minh",
      isAllLocations: true,
      locationIds: [],
    },
  ],
  teachers: [
    { id: "teacher-a", organizationId: "org-a", fullName: "STUVIN Instructor" },
  ],
  locations: [
    { id: "location-a", organizationId: "org-a", name: "STUVIN Location" },
  ],
};
// Declared HTTP protocol fixtures, including quote and durable receipt; no runtime service replacement.
const quote: AppointmentQuoteView = { board:{boardId:'board-a',boardVersion:1,configurationVersion:1},id: 'quote-a', hash: 'a'.repeat(64), expiresAt: '2026-10-19T01:00:00.000Z', available: true, conflictReason: null,
  terms: { schemaVersion: 1, organizationId: 'org-a', actorUserId: 'member-a', actorKind: 'PORTAL', catalogRevision: 1, offeringId: 'service-a', offeringVersion: 1,
    serviceId: 'profile-a', serviceVersion: 1, name: 'STUVIN Service', description: null, basePriceId: 'price-a', categoryId: null, categoryName: null,
    instructorId: 'teacher-a', instructorName: 'STUVIN Instructor', locationId: 'location-a', roomId: null, resourceIds: [], startAt: '2026-10-20T03:00:00.000Z', endAt: '2026-10-20T04:00:00.000Z',
    baseDurationMinutes: 60, durationMinutes: 60, baseAmount: '125.0000', amount: '125.0000', currency: 'AUD', priceSource: { kind: 'BASE', id: 'price-a', version: 1, levelId: null, levelName: null }, addons: [] } }
const recovery = (recorded = false) => ({ data: { organizationId: 'org-a', quoteId: quote.id, quoteHash: quote.hash,
  ...(recorded ? { state: 'RECORDED', appointmentId: 'actual-booking', status: 'REQUESTED', removed: false, matchesCommand: true, matchesIntent: true }
    : { state: 'UNBOUND_ACTIVE', sameSession: true, bookingEnabled: true, expiresAt: quote.expiresAt }) } });
let tree: ReactTestRenderer | undefined;
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });
type SlotInput = AppointmentSlotsRequest & {organizationId:string}
function slotsFor(input:SlotInput):AppointmentSlotsView {
  const alternate=input.boardId==='board-b',updated=input.expectedBoardVersion===2||input.expectedConfigurationVersion===2;
  const timezone=alternate||updated?'Asia/Ho_Chi_Minh':'Australia/Sydney',localStart=alternate?'15:30':'14:00',offset=timezone==='Australia/Sydney'?660:420;
  const startAt=input.date+(alternate?'T08:30:00.000Z':updated?'T07:00:00.000Z':'T03:00:00.000Z');
  return{organizationId:input.organizationId,date:input.date,board:{id:input.boardId,version:input.expectedBoardVersion,configurationVersion:input.expectedConfigurationVersion,timezone,slotInterval:30},
    selection:{serviceId:input.serviceId,instructorId:input.instructorId,locationId:input.locationId,roomId:input.roomId,resourceIds:input.resourceIds,addons:input.addons},
    catalogRevision:1,durationMinutes:60,generatedAt:'2026-10-19T00:00:00.000Z',slots:[{startAt,endAt:new Date(Date.parse(startAt)+3600000).toISOString(),localStart,utcOffsetMinutes:offset}]};
}
// Explicit HTTP slot DTO doubles, routed through the real SDK method rather than replacing it.
function stubHttpFixture(handler:(url:string,options:RequestInit)=>Promise<Response>,slotHandler?:(input:SlotInput,options:RequestInit)=>Promise<Response>){
  vi.stubGlobal('fetch',vi.fn(async(url:string,options:RequestInit)=>new URL(url).pathname.endsWith('/appointment-slots')
    ?slotHandler?slotHandler(JSON.parse(options.body as string),options):json({data:slotsFor(JSON.parse(options.body as string))})
    :handler(url,options)));
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const nodeText = (node: ReactTestInstance): string =>
  node.children
    .map((child) => (typeof child === "string" ? child : nodeText(child)))
    .join("");
const button = (name: string) =>
  tree!.root.findAll(
    (node) => node.type === Pressable && nodeText(node).includes(name),
  )[0]!;
async function mount() {
  await act(async () => {
    tree = create(
      createElement(AppointmentBookingModal, {
        onNavigate: vi.fn(),
        onClose: vi.fn(),
      }),
    );
  });
}
async function chooseSlot(label='14:00'){await act(async()=>{button('Tải khung giờ trống').props.onPress()});await act(async()=>{button(label).props.onPress()});}
async function selectDay(date='2026-10-20'){
  await act(async()=>{button('STUVIN Appointment Board').props.onPress()});
  await act(async()=>{button('STUVIN Service').props.onPress();button('STUVIN Instructor').props.onPress()});
  await act(async()=>{button('STUVIN Location').props.onPress();tree!.root.findByType(TextInput).props.onChangeText(date)});
}
async function fill() {
  await act(async()=>{button('STUVIN Appointment Board').props.onPress()});
  await act(async () => {
    button("STUVIN Service").props.onPress();
    button("STUVIN Instructor").props.onPress();
  });
  await act(async () => {
    button("STUVIN Location").props.onPress();
    tree!.root.findByType(TextInput).props.onChangeText("2026-10-20");
  });
  await chooseSlot();
  await act(async () => { button('Xem giá và kiểm tra khung giờ').props.onPress() });
  expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(false);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T00:00:00Z"));
  alert.mockReset();
  clearSecureStoreForTest();
  authService.incrementGeneration();
  authService.setSessionForTest(
    {
      id: "member-a",
      name: "STUVIN Member",
      email: "member@example.invalid",
      role: "MEMBER",
      permissions: [],
    },
    [
      {
        id: "org-a",
        name: "STUVIN Studio A",
        slug: "studio-a",
        role: "MEMBER",
      },
      {
        id: "org-b",
        name: "STUVIN Studio B",
        slug: "studio-b",
        role: "MEMBER",
      },
    ],
  );
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    tree = undefined;
    authService.setSessionForTest(null);
  });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Native Appointment rendered through the SDK using explicit HTTP response doubles", () => {
  it('preserves a newly entered Board-local date when an older quote returns a different Board revision', async () => {
    const pendingQuote = deferred<Response>();
    let catalogReads = 0, writes = 0;
    stubHttpFixture( vi.fn(async (url: string, options: RequestInit) => {
      if (new URL(url).pathname.endsWith('/appointment-quotes')) return pendingQuote.promise;
      if (options.method === 'POST') { writes++; return json({ success: true }); }
      catalogReads++; return json(catalog);
    }));
    await mount();
    await act(async () => { button('STUVIN Appointment Board').props.onPress(); });
    await act(async () => { button('STUVIN Service').props.onPress(); button('STUVIN Instructor').props.onPress(); });
    await act(async () => { button('STUVIN Location').props.onPress(); tree!.root.findByType(TextInput).props.onChangeText('2026-10-20'); });
    await chooseSlot();
      await act(async () => { button('Xem giá và kiểm tra khung giờ').props.onPress(); });
    await act(async () => { tree!.root.findByType(TextInput).props.onChangeText('2026-10-21'); });
    await act(async () => { pendingQuote.resolve(json({ data: { ...quote, board: { ...quote.board!, configurationVersion: 2 } } })); await pendingQuote.promise; });
    expect(tree!.root.findByType(TextInput).props.value).toBe('2026-10-21');
    expect(catalogReads).toBe(1);
    expect(nodeText(tree!.root)).not.toContain('Cấu hình bảng lịch đã thay đổi');
    expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
    expect(writes).toBe(0);
    expect(alert).not.toHaveBeenCalled();
  });

  for (const lateResponse of ['revision', 'error'] as const) {
    it(`preserves the newly selected Board and suppresses an old ${lateResponse} quote response`, async () => {
      const pendingQuote = deferred<Response>(), requests: Array<{ boardId: string; startAt: string }> = [];
      const alternateBoard = { ...catalog.boards[0]!, id: 'board-b', name: 'STUVIN Alternate Board', timezone: 'Asia/Ho_Chi_Minh' };
      const nextQuote: AppointmentQuoteView = { ...quote, id: 'quote-b', hash: 'b'.repeat(64), board: { boardId: alternateBoard.id, boardVersion: 1, configurationVersion: 1 }, terms: { ...quote.terms, startAt: '2026-10-20T08:30:00.000Z', endAt: '2026-10-20T09:30:00.000Z' } };
      let catalogReads = 0, writes = 0;
      stubHttpFixture( vi.fn(async (url: string, options: RequestInit) => {
        const path = new URL(url).pathname;
        if (path.endsWith('/appointment-quotes')) {
          requests.push(JSON.parse(options.body as string));
          return requests.length === 1 ? pendingQuote.promise : json({ data: nextQuote });
        }
        if (options.method === 'POST') { writes++; return json({ success: true }); }
        catalogReads++; return json({ ...catalog, boards: [...catalog.boards, alternateBoard] });
      }));
      await mount();
      await act(async () => { button('STUVIN Appointment Board').props.onPress(); });
      await act(async () => { button('STUVIN Service').props.onPress(); button('STUVIN Instructor').props.onPress(); });
      await act(async () => { button('STUVIN Location').props.onPress(); tree!.root.findByType(TextInput).props.onChangeText('2026-10-20'); });
      await chooseSlot();
      await act(async () => { button('Xem giá và kiểm tra khung giờ').props.onPress(); });
      await act(async () => { button('STUVIN Alternate Board').props.onPress(); });
      await act(async () => { button('STUVIN Service').props.onPress(); button('STUVIN Instructor').props.onPress(); });
      await act(async () => { button('STUVIN Location').props.onPress(); tree!.root.findByType(TextInput).props.onChangeText('2026-10-20'); });
      await act(async () => {
        pendingQuote.resolve(lateResponse === 'revision'
          ? json({ data: { ...quote, board: { ...quote.board!, boardVersion: 2 } } })
          : new Response(JSON.stringify({ error: 'STUVIN old quote error' }), { status: 409, headers: { 'Content-Type': 'application/json' } }));
        await pendingQuote.promise;
      });
      expect(button('STUVIN Alternate Board').props.accessibilityState.selected).toBe(true);
      expect(tree!.root.findByType(TextInput).props.value).toBe('2026-10-20');
      expect(catalogReads).toBe(1);
      expect(nodeText(tree!.root)).not.toContain('STUVIN old quote error');
      expect(nodeText(tree!.root)).not.toContain('Cấu hình bảng lịch đã thay đổi');
      expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
      expect(writes).toBe(0);
      await chooseSlot('15:30');
      await act(async () => { button('Xem giá và kiểm tra khung giờ').props.onPress(); });
      expect(requests[1]).toMatchObject({ boardId: alternateBoard.id, startAt: nextQuote.terms.startAt });
      expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(false);
      expect(writes).toBe(0);
      expect(alert).not.toHaveBeenCalled();
    });
  }

  for (const revision of ['boardVersion', 'configurationVersion'] as const) {
    it(`refreshes Board options and requires a new date/slot/quote when ${revision} changes during the quote request`, async () => {
      const pendingQuote = deferred<Response>(), writes: RequestInit[] = [], requests: Array<{ startAt: string; boardId: string }> = [];
      const updatedBoard = { ...catalog.boards[0]!, timezone: 'Asia/Ho_Chi_Minh', ...(revision === 'boardVersion' ? { version: 2 } : { configurationVersion: 2 }) };
      const freshQuote: AppointmentQuoteView = { ...quote, id: 'quote-fresh', hash: 'b'.repeat(64), board: { boardId: updatedBoard.id, boardVersion: updatedBoard.version, configurationVersion: updatedBoard.configurationVersion }, terms: { ...quote.terms, startAt: '2026-10-20T07:00:00.000Z', endAt: '2026-10-20T08:00:00.000Z' } };
      let catalogReads = 0;
      stubHttpFixture( vi.fn(async (url: string, options: RequestInit) => {
        const path = new URL(url).pathname;
        if (path.endsWith('/appointment-quotes')) {
          requests.push(JSON.parse(options.body as string));
          return requests.length === 1 ? pendingQuote.promise : json({ data: freshQuote });
        }
        if (path.endsWith('/appointment-recovery')) return json(recovery(writes.length > 0));
        if (options.method === 'POST') {
          writes.push(options);
          return json({ success: true, bookingId: 'actual-booking', status: 'REQUESTED' });
        }
        catalogReads++;
        return json(catalogReads === 1 ? catalog : { ...catalog, boards: [updatedBoard] });
      }));
      await mount();
      await act(async () => { button('STUVIN Appointment Board').props.onPress(); });
      await act(async () => { button('STUVIN Service').props.onPress(); button('STUVIN Instructor').props.onPress(); });
      await act(async () => { button('STUVIN Location').props.onPress(); tree!.root.findByType(TextInput).props.onChangeText('2026-10-20'); });
      await chooseSlot();
      await act(async () => { button('Xem giá và kiểm tra khung giờ').props.onPress(); });
      expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
      expect(requests).toEqual([expect.objectContaining({ boardId: 'board-a', startAt: '2026-10-20T03:00:00.000Z' })]);
      await act(async () => { pendingQuote.resolve(json({ data: { ...quote, board: freshQuote.board } })); await pendingQuote.promise; });
      expect(catalogReads).toBe(2);
      expect(tree!.root.findByType(TextInput).props.value).toBe('');
      expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
      expect(writes).toHaveLength(0);
      // Reload slots for the refreshed Board and choose its exact UTC before requesting a new quote.
      await fill();
      expect(requests).toHaveLength(2);
      expect(requests[1]).toMatchObject({ boardId: 'board-a', startAt: '2026-10-20T07:00:00.000Z' });
      await act(async () => { button('Gửi yêu cầu đặt lịch').props.onPress(); });
      expect(writes).toHaveLength(1);
      expect(JSON.parse(writes[0]!.body as string)).toMatchObject({ startAt: freshQuote.terms.startAt, catalogQuoteId: freshQuote.id, catalogQuoteHash: freshQuote.hash });
    });
  }

  it("uses exact server slot UTC and retains one intent key after a lost response while blocking double taps", async () => {
    const first = deferred<Response>(),
      writes: RequestInit[] = [], quoteRequests: unknown[] = [];
    stubHttpFixture(
      vi.fn(async (_url: string, options: RequestInit) => {
        if (new URL(_url).pathname.endsWith('/appointment-quotes')) {quoteRequests.push(JSON.parse(options.body as string));return json({data:quote})}
        if (new URL(_url).pathname.endsWith('/appointment-recovery')) return json(recovery(writes.length === 2));
        if (options.method === "POST") {
          writes.push(options);
          return writes.length === 1
            ? first.promise
            : json({
                success: true,
                bookingId: "actual-booking",
                status: "REQUESTED",
              });
        }
        return json(catalog);
      }),
    );
    await mount();
    await fill();
    expect(nodeText(tree!.root)).toContain("Australia/Sydney");
    expect(quoteRequests).toEqual([expect.objectContaining({organizationId:'org-a',boardId:'board-a',serviceId:'profile-a',instructorId:'teacher-a',locationId:'location-a',startAt:'2026-10-20T03:00:00.000Z'})]);
    const submit = button("Gửi yêu cầu đặt lịch");
    await act(async () => {
      submit.props.onPress();
      submit.props.onPress();
    });
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]!.body as string)).toMatchObject({
      startAt: "2026-10-20T03:00:00.000Z",
      organizationId: "org-a",
      teacherId: "teacher-a",
      locationId: "location-a",
      durationMinutes: 60,
      catalogQuoteId: quote.id,
      catalogQuoteHash: quote.hash,
    });
    await act(async () => {
      first.reject(new Error("Connection lost"));
      await first.promise.catch(() => {});
    });
    expect(alert).toHaveBeenCalledWith("Chưa xác nhận kết quả", "Connection lost Hãy kiểm tra hoặc gửi lại cùng yêu cầu trước khi tạo lịch khác.");
    await act(async () => {
      button("Thử lại cùng yêu cầu").props.onPress();
    });
    expect(writes).toHaveLength(2);
    expect(new Headers(writes[0]!.headers).get("Idempotency-Key")).toBe(
      new Headers(writes[1]!.headers).get("Idempotency-Key"),
    );
    expect(new Headers(writes[0]!.headers).get("Idempotency-Key")).toBeTruthy();
    expect(alert).toHaveBeenCalledWith(
      "Đã gửi yêu cầu đặt lịch",
      expect.any(String),
      expect.any(Array),
    );
  });
  it("aborts an in-flight mutation and suppresses its late success alert after a tenant switch", async () => {
    const pending = deferred<Response>();
    let signal: AbortSignal | undefined;
    stubHttpFixture(
      vi.fn(async (_url: string, options: RequestInit) => {
        if (new URL(_url).pathname.endsWith('/appointment-quotes')) return json({data:quote});
        if (new URL(_url).pathname.endsWith('/appointment-recovery')) return json(recovery());
        if (options.method === "POST") {
          signal = options.signal ?? undefined;
          return pending.promise;
        }
        return json(catalog);
      }),
    );
    await mount();
    await fill();
    await act(async () => {
      button("Gửi yêu cầu đặt lịch").props.onPress();
    });
    await act(async () => {
      await tenantService.switchTenant("org-b");
    });
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(json({ success: true, bookingId: "old-studio-booking" }));
      await pending.promise;
    });
    expect(alert).not.toHaveBeenCalled();
  });
  it("does not reveal the old catalog after the selected studio changes", async () => {
    const old = deferred<Response>();
    const send = vi.fn(async (url: string) =>
      new URL(url).searchParams.get("organizationId") === "org-a"
        ? old.promise
        : json({ ...catalog, boards: [],services: [], teachers: [], locations: [] }),
    );
    stubHttpFixture( send);
    await mount();
    await act(async () => {
      await tenantService.switchTenant("org-b");
    });
    await act(async () => {
      old.resolve(json(catalog));
      await old.promise;
    });
    expect(nodeText(tree!.root)).not.toContain("STUVIN Service");
    expect(nodeText(tree!.root)).not.toContain("STUVIN Appointment Board");
  });
  it("does not allow selecting a service without an effective price", async () => {
    const send = vi.fn(async () =>
      json({
        ...catalog,
        services: [
          { ...catalog.services[0], priceAmount: null, bookable: false },
        ],
      }),
    );
    stubHttpFixture( send);
    await mount();
    await act(async()=>{button('STUVIN Appointment Board').props.onPress()});
    expect(nodeText(tree!.root)).toContain("Chưa có giá hợp lệ");
    expect(button("STUVIN Service").props.disabled).toBe(true);
    expect(button("Gửi yêu cầu đặt lịch").props.disabled).toBe(true);
  });
  it('loads a Board-local date without automatically choosing a time, and rejects invalid calendar dates before HTTP',async()=>{
    const requests:SlotInput[]=[],quotes:unknown[]=[];
    stubHttpFixture(async(url,options)=>{if(new URL(url).pathname.endsWith('/appointment-quotes')){quotes.push(JSON.parse(options.body as string));return json({data:quote})}return json(catalog)},async input=>{requests.push(input);return json({data:slotsFor(input)})});
    await mount();await selectDay('2026-02-30');
    expect(button('Tải khung giờ trống').props.disabled).toBe(true);
    await act(async()=>{button('Tải khung giờ trống').props.onPress()});expect(requests).toHaveLength(0);
    await act(async()=>{tree!.root.findByType(TextInput).props.onChangeText('2026-10-20')});
    await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    expect(requests).toEqual([expect.objectContaining({organizationId:'org-a',date:'2026-10-20',boardId:'board-a',expectedBoardVersion:1,expectedConfigurationVersion:1,serviceId:'profile-a',instructorId:'teacher-a',locationId:'location-a',roomId:null,resourceIds:[],addons:[]})]);
    expect(button('14:00').props.accessibilityState.selected).toBe(false);
    expect(button('Xem giá và kiểm tra khung giờ').props.disabled).toBe(true);expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);expect(quotes).toHaveLength(0);
  });
  it('shows a truthful empty day and never enables quote or booking without a server slot',async()=>{
    let quotes=0;
    stubHttpFixture(async url=>{if(new URL(url).pathname.endsWith('/appointment-quotes'))quotes++;return json(catalog)},async input=>json({data:{...slotsFor(input),slots:[]}}));
    await mount();await selectDay();await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    expect(nodeText(tree!.root)).toContain('Không có khung giờ trống trong ngày đã chọn');expect(button('Xem giá và kiểm tra khung giờ').props.disabled).toBe(true);expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);expect(quotes).toBe(0);
  });
  it('keeps both DST-fold UTC choices distinct and sends the chosen exact UTC through quote and booking',async()=>{
    vi.setSystemTime(new Date('2026-10-31T00:00:00.000Z'));
    const board={...catalog.boards[0]!,timezone:'America/New_York'},quoteRequests:Array<{startAt:string}>=[],writes:RequestInit[]=[];
    const foldSlots=[{startAt:'2026-11-01T05:30:00.000Z',endAt:'2026-11-01T06:30:00.000Z',localStart:'01:30',utcOffsetMinutes:-240},{startAt:'2026-11-01T06:30:00.000Z',endAt:'2026-11-01T07:30:00.000Z',localStart:'01:30',utcOffsetMinutes:-300}];
    let lastQuote=quote;
    stubHttpFixture(async(url,options)=>{
      const path=new URL(url).pathname;
      if(path.endsWith('/appointment-quotes')){const request=JSON.parse(options.body as string);quoteRequests.push(request);const slot=foldSlots.find(row=>row.startAt===request.startAt)!;lastQuote={...quote,id:'fold-'+quoteRequests.length,hash:(quoteRequests.length===1?'c':'d').repeat(64),expiresAt:'2026-10-31T01:00:00.000Z',terms:{...quote.terms,startAt:slot.startAt,endAt:slot.endAt}};return json({data:lastQuote})}
      if(path.endsWith('/appointment-recovery'))return json({data:{...recovery(writes.length>0).data,quoteId:lastQuote.id,quoteHash:lastQuote.hash,expiresAt:lastQuote.expiresAt}});
      if(options.method==='POST'){writes.push(options);return json({success:true,bookingId:'actual-booking',status:'REQUESTED'})}
      return json({...catalog,boards:[board]});
    },async input=>json({data:{...slotsFor(input),board:{id:board.id,version:1,configurationVersion:1,timezone:board.timezone,slotInterval:30},generatedAt:'2026-10-31T00:00:00.000Z',slots:foldSlots}}));
    await mount();await selectDay('2026-11-01');await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    expect(nodeText(tree!.root)).toContain('01:30 · UTC-04:00');expect(nodeText(tree!.root)).toContain('01:30 · UTC-05:00');
    await act(async()=>{button('01:30 · UTC-04:00').props.onPress()});await act(async()=>{button('Xem giá và kiểm tra khung giờ').props.onPress()});
    await act(async()=>{button('01:30 · UTC-05:00').props.onPress()});expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
    await act(async()=>{button('Xem giá và kiểm tra khung giờ').props.onPress()});
    expect(quoteRequests.map(row=>row.startAt)).toEqual(foldSlots.map(row=>row.startAt));
    await act(async()=>{button('Gửi yêu cầu đặt lịch').props.onPress()});
    expect(writes).toHaveLength(1);expect(JSON.parse(writes[0]!.body as string)).toMatchObject({startAt:foldSlots[1]!.startAt,catalogQuoteId:lastQuote.id,catalogQuoteHash:lastQuote.hash});expect(alert).toHaveBeenCalledWith('Đã gửi yêu cầu đặt lịch',expect.any(String),expect.any(Array));
  });
  it('aborts a stale slots request and preserves the newly entered day when its old revision returns',async()=>{
    const old=deferred<Response>(),requests:SlotInput[]=[];let signal:AbortSignal|undefined,catalogReads=0;
    stubHttpFixture(async()=>{catalogReads++;return json(catalog)},async(input,options)=>{requests.push(input);if(requests.length===1){signal=options.signal??undefined;return old.promise}return json({data:slotsFor(input)})});
    await mount();await selectDay();await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    await act(async()=>{tree!.root.findByType(TextInput).props.onChangeText('2026-10-21')});expect(signal?.aborted).toBe(true);
    await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    await act(async()=>{old.resolve(json({data:{...slotsFor(requests[0]!),board:{...slotsFor(requests[0]!).board,version:2}}}));await old.promise});
    expect(tree!.root.findByType(TextInput).props.value).toBe('2026-10-21');expect(nodeText(tree!.root)).toContain('14:00 · UTC+11:00');expect(catalogReads).toBe(1);expect(requests.map(row=>row.date)).toEqual(['2026-10-20','2026-10-21']);expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
  });
  it('refreshes Board options after a current slots revision conflict and requires a fresh day and slot',async()=>{
    let reads=0,quotes=0;
    stubHttpFixture(async url=>{if(new URL(url).pathname.endsWith('/appointment-quotes'))quotes++;reads++;return json(catalog)},async()=>new Response(JSON.stringify({error:'STUVIN updated Board slot settings',code:'APPOINTMENT_BOARD_SELECTION_STALE'}),{status:409,headers:{'Content-Type':'application/json'}}));
    await mount();await selectDay();await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    expect(reads).toBe(2);expect(tree!.root.findByType(TextInput).props.value).toBe('');expect(button('Xem giá và kiểm tra khung giờ').props.disabled).toBe(true);expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);expect(quotes).toBe(0);
  });
  it('rejects a mismatched quote UTC instead of replacing the server-selected slot with a converted wall time',async()=>{
    stubHttpFixture(async url=>new URL(url).pathname.endsWith('/appointment-quotes')?json({data:{...quote,terms:{...quote.terms,startAt:'2026-10-20T07:00:00.000Z',endAt:'2026-10-20T08:00:00.000Z'}}}):json(catalog));
    await mount();await selectDay();await chooseSlot();await act(async()=>{button('Xem giá và kiểm tra khung giờ').props.onPress()});
    expect(nodeText(tree!.root)).toContain('Báo giá không khớp khung giờ đã chọn');expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
  });

  it('aborts an in-flight slots request and hides its old studio data after a tenant switch',async()=>{
    const pending=deferred<Response>();let input:SlotInput|undefined,signal:AbortSignal|undefined;
    stubHttpFixture(async url=>new URL(url).searchParams.get('organizationId')==='org-a'?json(catalog):json({...catalog,boards:[],services:[],teachers:[],locations:[]}),async(request,options)=>{input=request;signal=options.signal??undefined;return pending.promise});
    await mount();await selectDay();await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    await act(async()=>{await tenantService.switchTenant('org-b')});expect(signal?.aborted).toBe(true);
    await act(async()=>{pending.resolve(json({data:slotsFor(input!)}));await pending.promise});
    expect(nodeText(tree!.root)).not.toContain('STUVIN Appointment Board');expect(nodeText(tree!.root)).not.toContain('STUVIN Service');expect(nodeText(tree!.root)).not.toContain('14:00 · UTC+11:00');expect(alert).not.toHaveBeenCalled();
  });
  it('rejects inconsistent server UTC/offset labels instead of offering an unproven time',async()=>{
    let quotes=0;
    stubHttpFixture(async url=>{if(new URL(url).pathname.endsWith('/appointment-quotes'))quotes++;return json(catalog)},async input=>{const view=slotsFor(input);return json({data:{...view,slots:[{...view.slots[0],utcOffsetMinutes:420}]}})});
    await mount();await selectDay();await act(async()=>{button('Tải khung giờ trống').props.onPress()});
    expect(nodeText(tree!.root)).toContain('Phản hồi khung giờ chưa hợp lệ');expect(nodeText(tree!.root)).not.toContain('14:00 · UTC');expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);expect(quotes).toBe(0);
  });

  it('hides a quoted time during slots refresh and blocks a same-tick stale submit when that time is removed',async()=>{
    const pending=deferred<Response>();let reads=0,writes=0;
    stubHttpFixture(async(url,options)=>{const path=new URL(url).pathname;if(path.endsWith('/appointment-quotes'))return json({data:quote});if(options.method==='POST'){writes++;return json({success:true,bookingId:'must-not-create'})}return json(catalog)},async input=>++reads===1?json({data:slotsFor(input)}):pending.promise);
    await mount();await fill();const staleSubmit=button('Gửi yêu cầu đặt lịch').props.onPress;
    expect(nodeText(tree!.root)).toContain('Báo giá hết hạn:');
    await act(async()=>{button('Tải khung giờ trống').props.onPress();staleSubmit()});
    expect(writes).toBe(0);expect(nodeText(tree!.root)).not.toContain('Báo giá hết hạn:');expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);
    await act(async()=>{pending.resolve(json({data:{...slotsFor({organizationId:'org-a',boardId:'board-a',expectedBoardVersion:1,expectedConfigurationVersion:1,serviceId:'profile-a',instructorId:'teacher-a',locationId:'location-a',roomId:null,resourceIds:[],addons:[],date:'2026-10-20'}),slots:[]}}));await pending.promise});
    expect(nodeText(tree!.root)).toContain('Không có khung giờ trống');expect(nodeText(tree!.root)).not.toContain('Báo giá hết hạn:');expect(button('Gửi yêu cầu đặt lịch').props.disabled).toBe(true);expect(writes).toBe(0);
  });

});
