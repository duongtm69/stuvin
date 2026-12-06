# ARCHITECTURE.md — Hiến pháp kiến trúc STUVIN

> **Dán file này vào đầu mỗi phiên làm việc với AI.** Đây là nguồn sự thật duy nhất cho các quyết định kiến trúc. AI phải tuân theo toàn bộ quy tắc trong file này — không được tự thiết kế lại hay bỏ qua bất kỳ mục nào.

> **Trạng thái dự án & metrics thực tế:** Xem [`CURRENT_STATE.md`](./CURRENT_STATE.md)  
> **Cập nhật version:** Next.js **16.2.0** (không phải 15 như ghi ở section 1 — đã nâng cấp)  
> **Quality gates hiện tại (2026-08-22):** pnpm lint 0 errors ✅ | check-types 37/37 ✅ | test 0 failed ✅ | build 4/4 ✅

---

## 1. Tổng quan hệ thống

- **Loại hệ thống:** SaaS Multi-tenant (shared database, shared schema)
- **Stack chính:** Next.js 15 (App Router) · PostgreSQL · Prisma · Redis · BullMQ · Better Auth · Turborepo + pnpm
- **Tên thương hiệu:** STUVIN — mô hình trung tính (`Organization`, `Studio`), không gắn cứng tên ngành
- **Kiến trúc:** Domain-Driven Design (DDD) + Event Bus nội bộ
- **Giao tiếp giữa domain:** Chỉ qua Event Bus (`packages/events`) — **KHÔNG** import thẳng domain khác

---

## 2. Quy tắc Tenant Isolation — BẮT BUỘC, KHÔNG NGOẠI LỆ

### 2.1. Mọi bảng nghiệp vụ phải có `organizationId`

```prisma
// ✅ Đúng
model Student {
  id             String   @id @default(cuid())
  organizationId String   // BẮT BUỘC — mọi model nghiệp vụ
  deletedAt      DateTime? // BẮT BUỘC — soft delete
  deletedBy      String?
  // ...
}
```

Không có ngoại lệ, kể cả khi model "nhìn có vẻ" không cần tenant isolation.

### 2.2. Mọi query phải qua Prisma Client Extension

```typescript
// ✅ Đúng — extension tự inject organizationId
const students = await db.student.findMany()

// ❌ SAI — bypass extension, vi phạm isolation
const students = await prisma.student.findMany()
```

`db` là Prisma Client đã được wrap với Extension (tại `packages/db/src/client.ts`).
Cấm dùng `prisma` raw client trực tiếp trong domain code.

### 2.3. Extension tự động inject

Extension tại `packages/db/src/extensions/tenant.extension.ts` làm 2 việc:
1. Inject `where: { organizationId: ctx.organizationId, deletedAt: null }` vào mọi query
2. Chuyển `delete()` → `update({ deletedAt, deletedBy })` (soft delete)

---

## 3. Cấu trúc Domain Package — khuôn mẫu bắt buộc

Mỗi domain nghiệp vụ (`student`, `teacher`, `class`, `attendance`, `payroll`, `finance`, `notification`, `audit`) phải có cấu trúc **chính xác** như sau:

```
packages/<domain>/
├── src/
│   ├── <domain>.service.ts       # Business logic chính — pure functions, inject dependencies
│   ├── <domain>.repository.ts    # Data access qua packages/db — KHÔNG logic nghiệp vụ ở đây
│   ├── <domain>.validator.ts     # Zod schema cho mọi input/output
│   ├── <domain>.events.ts        # Định nghĩa & publish domain events qua Event Bus
│   ├── <domain>.policies.ts      # Business rules & permission checks đặc thù domain
│   └── <domain>.types.ts         # TypeScript types/interfaces
├── tests/
│   ├── <domain>.service.test.ts
│   └── <domain>.tenant-isolation.test.ts  # BẮT BUỘC — test không leak giữa tenant
├── package.json
└── tsconfig.json
```

**Domain mẫu tham khảo:** `packages/student/` — nhân bản theo đây cho teacher, class, attendance, v.v.

### 3.1. Service — nguyên tắc

```typescript
// ✅ Đúng
export class StudentService {
  constructor(
    private readonly repo: StudentRepository,
    private readonly eventBus: EventBus,
    private readonly permissionEngine: PermissionEngine,
  ) {}

  async enrollStudent(ctx: TenantContext, input: EnrollStudentInput) {
    // 1. Check permission
    await this.permissionEngine.require(ctx, 'student.write')
    // 2. Validate (Zod)
    const data = enrollStudentSchema.parse(input)
    // 3. Business logic
    const student = await this.repo.create(ctx, data)
    // 4. Publish domain event
    await this.eventBus.publish(new StudentEnrolledEvent({ studentId: student.id, organizationId: ctx.organizationId }))
    return student
  }
}
```

### 3.2. Repository — nguyên tắc

```typescript
// ✅ Đúng — chỉ data access, không logic
export class StudentRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  async create(ctx: TenantContext, data: CreateStudentData) {
    return this.db.student.create({ data }) // organizationId tự inject qua extension
  }
}
```

---

## 4. Giao tiếp giữa Domain — Event Bus Only

### Quy tắc vàng

```
Domain A ──KHÔNG ĐƯỢC──► import { SomeService } from '@stuvin/teacher'
Domain A ──ĐÚNG──► eventBus.publish(new AttendanceRecordedEvent(...))
Domain B ──ĐÚNG──► eventBus.subscribe(AttendanceRecordedEvent, handler)
```

**Quy tắc này được ép buộc bởi `eslint-plugin-boundaries` trong CI.** Vi phạm → CI đỏ, không merge được.

### Ví dụ flow event

```
attendance.service.ts
  └─ publish: AttendanceRecordedEvent
       ├─ payroll/: subscribe → tính lương (BullMQ)
       ├─ notification/: subscribe → nhắc phụ huynh
       └─ audit/: subscribe → ghi AuditLogBusiness
```

---

## 5. Permission Engine

### Kiểm tra permission — luôn dùng permissionKey, KHÔNG dùng role thô

```typescript
// ✅ Đúng
await permissionEngine.require(ctx, 'attendance.write')

// ❌ SAI
if (ctx.user.role === 'teacher') { ... }
```

### Danh sách Permission Keys đã định nghĩa

| Domain | Permission Keys |
|--------|----------------|
| student | `student.read`, `student.write`, `student.delete` |
| teacher | `teacher.read`, `teacher.write`, `teacher.delete` |
| class | `class.read`, `class.write`, `class.delete` |
| attendance | `attendance.read`, `attendance.write` |
| payroll | `payroll.view`, `payroll.process` |
| finance | `finance.read`, `finance.write`, `finance.refund` |
| notification | `notification.read`, `notification.send` |
| audit | `audit.read` |
| organization | `org.settings.read`, `org.settings.write`, `org.members.manage` |

**KHÔNG TỰ THÊM permission key mới** mà không cập nhật bảng này và `ARCHITECTURE.md`.

### Role → Permission mapping mặc định

| Role | Permissions |
|------|------------|
| `owner` | Tất cả |
| `admin` | Tất cả trừ `finance.refund`, `payroll.process` |
| `teacher` | `student.read`, `attendance.read`, `attendance.write`, `class.read` |
| `receptionist` | `student.read`, `student.write`, `class.read`, `class.write` |

---

## 6. Danh sách Domain Events đã định nghĩa

**KHÔNG TỰ TẠO event tên mới** khi event tương đương đã tồn tại. Cập nhật bảng này khi thêm event mới.

| Event type | Publisher | Subscribers | Ghi chú |
|-----------|-----------|-------------|----------|
| `student.enrolled` | student | notification, audit | |
| `student.deleted` | student | class, audit | |
| `teacher.created` | teacher | audit | |
| `teacher.status_changed` | teacher | payroll, class, audit | |
| `class.schedule_created` | class | notification, audit | |
| `class.schedule_status_changed` | class | notification, payroll, audit | COMPLETED/CANCELLED = terminal |
| `class.student_enrolled` | class | audit | Fires cho CẢ ACTIVE và WAITLISTED — **KHÔNG dùng để trigger Invoice** |
| `class.enrollment_cancelled` | class | audit | |
| `class.waitlist_promoted` | class | notification, audit | WAITLISTED → ACTIVE (deprecated path; dùng `enrollment_activated`) |
| `class.enrollment_activated` | class | **finance**, notification, audit | Chỉ fire khi enrollment trở thành ACTIVE (direct hoặc từ waitlist). Mang pricing snapshot. |
| `class.session_created` | class | audit | |
| `class.session_status_changed` | class | notification, payroll, audit | |
| `attendance.recorded` | attendance | payroll, notification, audit | |
| `attendance.updated` | attendance | audit | |
| `attendance.locked` | attendance | audit | |
| `payroll.period.calculated` | payroll | audit | |
| `payroll.period.locked` | payroll | attendance (lock records), **notification**, audit | |
| `finance.invoice_created` | finance | notification, audit | Sau khi Invoice PENDING được tạo |
| `finance.payment_received` | finance | class (activate enrollment?), notification, audit | Invoice → PAID |
| `finance.refund_processed` | finance | notification, audit | |

> [!IMPORTANT]
> **`class.enrollment_activated` — Pricing snapshot bắt buộc:**
> Payload phải mang immutable pricing snapshot tại thời điểm activation:
> `pricing.amount` (decimal string), `pricing.currency`, `pricing.description`,
> `pricing.pricingSourceType` (`"CLASS_SCHEDULE"`), `pricing.pricingSourceId` (classScheduleId).
>
> Giá snapshot từ `ClassSchedule.enrollmentFeeAmount` + `ClassSchedule.enrollmentFeeCurrency`.
> - `null` = chưa cấu hình giá → finance/ KHÔNG tạo Invoice (log warning)
> - `"0"` = miễn phí có chủ đích → finance/ tạo Invoice với amount=0, status=PAID ngay
>
> **finance/ KHÔNG query lại giá sau khi nhận event.** Snapshot trong event là nguồn sự thật.

> [!NOTE]
> **Transactional outbox:** Event tài chính (`class.enrollment_activated`) chưa có outbox.
> Nếu event bị mất (crash giữa chừng sau persist enrollment, trước publish event),
> `ReconciliationJob` sẽ phát hiện ACTIVE enrollment có phí nhưng chưa có Invoice.
> Xem §15 backlog.

Mỗi event có type literal + payload trong `packages/events/src/domain-events.ts`.

---

## 7. Naming Conventions — bắt buộc

### Files
- Service: `<domain>.service.ts`
- Repository: `<domain>.repository.ts`
- Validator: `<domain>.validator.ts`
- Events: `<domain>.events.ts`
- Policies: `<domain>.policies.ts`
- Types: `<domain>.types.ts`

### Database Models (Prisma)
- PascalCase, số ít: `Student`, `ClassSchedule`, `AuditLogBusiness`
- Foreign key: `organizationId` (không phải `tenantId`, `studioId`, hay `org_id`)
- Soft delete: `deletedAt DateTime?`, `deletedBy String?` (xem Ngoại lệ Tài chính bên dưới)
- Timestamps: `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt`

> [!NOTE]
> **Ngoại lệ Tài chính — PaymentTransaction Immutable Fact:**
> `PaymentTransaction` là nhật ký giao dịch ngân hàng gốc (append-only immutable provider/bank fact).
> Khác với các thực thể nghiệp vụ thông thường hỗ trợ sửa/xóa mềm (`deletedAt`), `PaymentTransaction` ghi nhận sự thật tài chính không thể thay đổi từ ngân hàng/cổng thanh toán.
> Do đó, `PaymentTransaction` cố ý KHÔNG có các trường `updatedAt` hay `deletedAt`.

### TypeScript
- Interface tên bắt đầu bằng `I` chỉ cho external contracts: `IPaymentProvider`
- Input types: `CreateStudentInput`, `UpdateStudentInput`
- Context type: `TenantContext` (chứa `organizationId`, `userId`, `role`, `permissions`)
- Event type: `StudentEnrolledEvent`, `AttendanceRecordedEvent` (PascalCase + "Event" suffix)

### API Routes (Next.js)
- `app/api/<domain>/route.ts`
- Luôn dùng `withTenantContext` wrapper để extract và validate tenant context

---

## 8. Checklist bắt buộc cho mỗi domain mới

Mỗi khi AI tạo domain mới, **phải hoàn thành 100% checklist này trước khi coi là "xong"**:

- [ ] Có đủ 6 files: service, repository, validator, events, policies, types
- [ ] Mọi method trong service có check permission (permissionKey, không phải role thô)
- [ ] Repository KHÔNG có business logic, chỉ có data access
- [ ] Mọi input/output có Zod schema trong validator
- [ ] Domain events được publish qua Event Bus (`packages/events`), không gọi service khác trực tiếp
- [ ] Test `<domain>.tenant-isolation.test.ts` tồn tại và pass (test dữ liệu tenant A không lộ sang tenant B)
- [ ] Test `<domain>.service.test.ts` tồn tại và cover happy path + permission denied case
- [ ] Không có import `from '@stuvin/<other-domain>'` trong source (chỉ được import từ `@stuvin/db`, `@stuvin/events`, `@stuvin/auth`)
- [ ] `package.json` của domain có `"name": "@stuvin/<domain>"`

---

## 9. Hạ tầng Domain (không nhân bản theo domain mẫu)

Các package sau là **hạ tầng**, không phải domain nghiệp vụ thông thường. Không dùng làm khuôn để nhân bản:

| Package | Vai trò |
|---------|---------|
| `packages/db` | Prisma schema, Client Extension (tenant isolation + soft delete) |
| `packages/auth` | Better Auth config, Permission Engine, role-permission mapping |
| `packages/events` | Event Bus, Domain Event schemas (Zod), typed EventEmitter |
| `packages/organization` | Organization/Membership/FeatureFlag — gắn chặt auth, không phải domain CRUD thông thường |
| `packages/identity` | User profile, invitation — gắn chặt auth |
| `packages/queue` | BullMQ job definitions dùng chung |
| `packages/api-client` | Type-safe API client dùng chung web & mobile |
| `packages/ui` | Design system (Shadcn UI + NativeWind) |
| `packages/config` | ESLint, tsconfig, Tailwind config dùng chung |

---

## 10. Guardrails tự động (không phụ thuộc vào trí nhớ)

| Guardrail | Công cụ | Hành động khi vi phạm |
|-----------|---------|----------------------|
| Domain boundary | `eslint-plugin-boundaries` | CI đỏ, block merge |
| TypeScript strict | `tsconfig.json` strict mode | Build fail |
| Zod validate | Mọi input qua Zod schema | Runtime throw |
| Tenant isolation | Integration test trong CI | CI đỏ, block merge |
| Permission check | Integration test trong CI | CI đỏ, block merge |

> [!WARNING]
> **Boundary check phải chạy từ root** — `pnpm lint` (root `eslint.config.js` dùng `domain.js`).
> **KHÔNG** thêm script `lint:boundaries` vào `package.json` của từng domain:
> boundary rule chỉ có ý nghĩa khi chạy toàn workspace (kiểm tra domain A có import domain B không);
> chạy riêng lẻ không đủ ngữ cảnh và gây hiểu lầm "script này hoạt động".

> [!IMPORTANT]
> **ESLint Boundary Enforcement — Incident (2026-08-06) — ĐÃ ĐÓNG → xem § 15**
>
> **Vấn đề:** Từ commit đầu `30efacb`, CI boundary check có 2 lỗ hổng đồng thời:
> 1. `eslint-plugin-only-warn` hạ toàn bộ ESLint errors → warnings. Rule thực tế không fail CI.
> 2. Thiếu resolver: rule không nhận ra `@stuvin/class` là boundary violation.
>
> **Fix triệt để:** `eslint-plugin-only-warn` đã bị **xóa hoàn toàn** khỏi codebase.
> Rules trả về đúng severity khai báo. `pnpm lint` là ground truth, không cần workaround.
>
> **Audit:** `pnpm lint` toàn workspace → 0 errors, 0 warnings ✅
> Không có vi phạm ẩn. "CI xanh" **trước** commit này = may mắn đúng. **Sau** = guardrail thật.
>
> Chi tiết đầy đủ: **§ 15 — Incident Log, INC-001**

---

## 11. Quy tắc khi thêm tính năng mới

1. **Permission check trước** — thêm `permissionKey` vào bảng mục 5 trước khi viết code
2. **Event trước action** — nếu tính năng mới phát sinh side effects ở domain khác → định nghĩa event mới ở mục 6 trước
3. **Test tenant isolation trước** — viết test isolation trước khi viết implementation
4. **Không hard-delete** — mọi xóa dữ liệu nghiệp vụ phải là soft delete

---

## 12. Business Rules — quyết định nghiệp vụ cần lưu rõ để tái sử dụng

> Khác với Architecture Rules (kiến trúc hệ thống), Business Rules là các quyết định
> nghiệp vụ có lý do rõ ràng — tự động hóa lại sẽ sai nếu không biết bối cảnh.
> Khi đổi bất kỳ rule nào, phải cập nhật đồng thời cả file này lẫn source code tương ứng.

### Teacher Status Transition (chi tiết: [`teacher.policies.ts`](./packages/teacher/src/teacher.policies.ts))

Trạng thái: `ACTIVE`, `ON_LEAVE`, `INACTIVE`

| Từ | Đến | Cho phép? | Lý do |
|-----|------|-----------|--------|
| `ACTIVE` | `ON_LEAVE` | ✅ | Đang dạy, xin nghỉ phép tạm thời |
| `ACTIVE` | `INACTIVE` | ✅ | Nghỉ việc / chấm dứt hợp tác |
| `ON_LEAVE` | `ACTIVE` | ✅ | Hết phép, quay lại dạy |
| `ON_LEAVE` | `INACTIVE` | ✅ | Đang nghỉ phép thì nghỉ việc luôn |
| `INACTIVE` | `ACTIVE` | ✅ | Thuê lại (rehire), coi như quay lại chính thức |
| `INACTIVE` | `ON_LEAVE` | ❌ | “Nghỉ phép” chỉ có nghĩa khi đang là nhân viên hoạt động. Nếu cần sửa lỗi đánh dấu nhầm `INACTIVE`, chuyển thẳng về `ACTIVE` (rehire) — không đi qua `ON_LEAVE`. |

**Domain khác muốn biết “giáo viên có khả dụng để xếp lớp không”** (VD: `class/`):
coi `ACTIVE` là điều kiện duy nhất — không tự suy diễn từ `ON_LEAVE` hay `INACTIVE`.

Khi status thay đổi, `TeacherStatusChangedEvent` được bắn **ngay lập tức** sau khi DB update.
Subscriber không được dựa vào TTL — phải invalidate cache và cập nhật trạng thái ngay.

_Quyết định nghiệp vụ xác nhận bởi founder ngày 2026-08-06._

---

### ClassSchedule Status Transition (chi tiết: [`class.policies.ts`](./packages/class/src/class.policies.ts))

Trạng thái: `SCHEDULED`, `ONGOING`, `COMPLETED`, `CANCELLED`

| Từ | Đến | Cho phép? | Lý do |
|-----|------|-----------|--------|
| `SCHEDULED` | `ONGOING` | ✅ | Lớp đã bắt đầu |
| `SCHEDULED` | `CANCELLED` | ✅ | Hủy trước khi bắt đầu |
| `ONGOING` | `COMPLETED` | ✅ | Kết thúc bình thường |
| `ONGOING` | `CANCELLED` | ✅ | Hủy khẩn cấp khi đang diễn ra |
| `COMPLETED` | bất kỳ | ❌ | Terminal — không thể hoàn tác sau khi phát sinh payroll/certificate |
| `CANCELLED` | bất kỳ | ❌ | Terminal — tạo lớp mới thay vì phục hồi |

Khi hủy (`CANCELLED`), `ClassScheduleStatusChangedEvent` bắn ngay để notification/ báo học viên.

_Quyết định nghiệp vụ xác nhận bởi founder ngày 2026-08-06._

---

### Enrollment Status Transition (chi tiết: [`class.policies.ts`](./packages/class/src/class.policies.ts))

Trạng thái: `ACTIVE`, `WAITLISTED`, `CANCELLED`, `COMPLETED`

| Từ | Đến | Cho phép? | Lý do |
|-----|------|-----------|--------|
| `ACTIVE` | `CANCELLED` | ✅ | Học viên/admin hủy |
| `ACTIVE` | `COMPLETED` | ✅ | Kết thúc khóa học (thường set tự động khi lớp COMPLETED) |
| `ACTIVE` | `WAITLISTED` | ❌ | Không có path downgrade — nếu lớp đầy, enrollment đã WAITLISTED ngay từ đầu |
| `WAITLISTED` | `ACTIVE` | ✅ | WaitlistPromoted — có chỗ trống |
| `WAITLISTED` | `CANCELLED` | ✅ | Học viên hủy trong khi chờ |
| `WAITLISTED` | `COMPLETED` | ❌ | Không thể hoàn thành khi chưa được xếp vào lớp |
| `CANCELLED` | bất kỳ | ❌ | Terminal — bản ghi kế toán (cancelledAt, cancelledBy). Muốn học lại → tạo Enrollment mới |
| `COMPLETED` | bất kỳ | ❌ | Terminal — bằng chứng tài chính, ảnh hưởng payroll giáo viên và certificate |

_Quyết định nghiệp vụ xác nhận bởi founder ngày 2026-08-06._


### Nguyên tắc Permission qua domain boundary *(áp dụng cho mọi domain)*

> Khi domain A gọi public API của domain B (đồng bộ, không qua Event Bus),
> permission check **luôn nằm ở domain A (caller)**, không nằm trong hàm public của domain B.
> Domain B's public functions là internal contract, không phải API endpoint —
> không tự ý thêm permission gate vào đó.

**Lý do:**
- Domain B không biết context của caller — không biết permission nào đã được check ở tầng trên
- Nếu domain B tự check permission, mỗi domain gọi vào sẽ phải tự hỏi "domain kia đã check chưa hay mình phải check lại" → hoặc check trùng lặp, hoặc lỗ hổng khi ai đó quên
- Domain B's public function được gọi với context của domain A — check `teacher.read` trong `isTeacherAssignable()` sẽ fail vì caller là `class/` không có permission đó

**Ví dụ đúng:**
```ts
// class.service.ts — permission check ở caller (domain A)
await this.policies.requireWrite(ctx)
const result = await this.teacherService.isTeacherAssignable(ctx, teacherId)  // không check thêm
```

**Ví dụ sai:**
```ts
// teacher.service.ts — ĐỪNG thêm vào đây
async isTeacherAssignable(ctx, teacherId) {
  await this.policies.requireRead(ctx)  // SAI — đây là `isSessionValid()` chỉ kiểm tra loại #1. Loại #2 là nội bộ `attendance/`, không expose ra ngoài.

---

### § 13 — Service-to-System Context (System Call Pattern)

**Vấn đề:** `lockSessionAttendance()` được gọi bởi 2 loại caller:
1. **User-initiated**: Admin/Owner bấm nút "Khóa điểm danh" → có `userId` thật + role DB
2. **System-initiated**: BullMQ worker tự động cuối tháng → không có user session

Nguyên tắc § 12 ("permission check tại caller") áp dụng đúng cho case 1. Case 2 cần **SystemContext pattern**.

**Thiết kế chốt — `createSystemContext()`:**

```typescript
// packages/auth/src/system-context.ts
export interface SystemContext extends TenantContext {
  readonly role: 'SYSTEM'
  readonly systemProcess: string  // 'payroll-worker' | 'rrule-materializer' | ...
}

export function createSystemContext(
  organizationId: string,
  systemProcess: string,
  requiredPermissions: string[],  // caller khai báo rõ permission nào cần
): SystemContext {
  return {
    organizationId,
    userId: `system:${systemProcess}`,  // audit trail biết "ai" ghi
    role: 'SYSTEM',
    systemProcess,
    permissions: requiredPermissions,
  }
}
```

**Quy tắc sử dụng:**

| | User context | System context |
|---|---|---|
| Nguồn gốc | `getUserPermissions(userId, orgId)` từ DB | `createSystemContext(orgId, processName, [...])` hardcoded |
| `userId` | Thật (UUID) | `system:payroll-worker` (nhận dạng được) |
| `organizationId` | Từ subdomain middleware | Từ event payload — **bắt buộc per-call, không dùng hardcoded** |
| Audit log | Ghi đúng người dùng | Ghi đúng process name — KHÔNG bị mất dấu vết |
| Permission check | RolePermission table | Caller khai báo rõ permission cần (`attendance.lock`) |

**Thứ tự bắt buộc: LOCK TRƯỚC, tính lương SAU**

Race condition thật nếu làm ngược: giữa lúc đọc data và lúc lock xong, lễ tân vẫn có thể sửa bản ghi chưa bị lock → lương tính từ data không còn là data cuối cùng.

```
❌ SAI — race condition âm thầm:
   đọc attendance data → tính lương → lock
   (lễ tân có thể sửa bản ghi trong window "đọc → lock")

✅ ĐÚNG — frozen snapshot:
   [1] LOCK tất cả sessions của kỳ lương   ← từ đây attendance bất biến
   [2] đọc attendance data (đã đóng băng)
   [3] tính lương từ data đóng băng
   [4] ghi PayrollRecord vào DB
   [5] publish PayrollPeriodProcessedEvent
```

**Ví dụ payroll worker đúng thứ tự (Phase 3):**
```typescript
// services/worker/src/handlers/payroll-period.handler.ts
// event.organizationId từ event payload — bắt buộc, không hardcoded
const systemCtx = createSystemContext(
  event.organizationId,   // per-call — không phải giá trị cố định toàn cục
  'payroll-worker',
  ['attendance.lock', 'payroll.write'],
)

// [1] LOCK TRƯỚC — attendance bất biến từ đây
for (const sessionId of event.classSessionIds) {
  await attendanceService.lockSessionAttendance(systemCtx, {
    classSessionId: sessionId,
    lockedBy: systemCtx.userId,
  })
}

// [2] Đọc data đã đóng băng → [3] Tính lương → [4] Ghi kết quả
const attendance = await attendanceService.getSessionAttendance(systemCtx, sessionId)
// ... tính lương ...
```

**Idempotency payroll — trách nhiệm của payroll/ tự quản lý:**

`WHERE lockedAt IS NULL` làm bước lock idempotent, nhưng KHÔNG bảo vệ được việc tính lương trùng khi worker retry toàn bộ flow. payroll/ phải tự implement idempotency riêng cho bước tính lương:

```
// Ví dụ pattern idempotency cho payroll/:
const existing = await payrollRepo.findByPeriod(ctx, { month, year, teacherId })
if (existing) {
  logger.info('PayrollRecord already exists for this period, skipping')
  return  // idempotent — không tính lại
}
await payrollRepo.create(ctx, { ... })
```

Nếu thiếu idempotency này: retry worker = tính lương 2 lần cho cùng 1 kỳ = lỗi tài chính thật dù `lockedAt` đã đúng.

`payroll/` **không** import `attendance/` trực tiếp — worker handler (`services/worker/`) là điểm kết nối.
Không cần boundary exception `payroll → attendance` trong eslint-config.

---

### § 14 — payroll/ Domain: Các quyết định kiến trúc Phase 1

#### 14.1 — Rate Snapshot: dùng `period_start`, không phải `NOW()`

**Quyết định chốt:** `findRateForPeriod(configs, periodStart)` — lấy rate hiệu lực tại ngày **đầu kỳ** (VD: 2026-08-01), không phải thời điểm admin bấm "Tính lương".

```typescript
// periodStart = new Date('2026-08-01T00:00:00Z') — hằng số của kỳ
const rateSnapshot = findRateForPeriod(configs, periodStart)  // ✓ deterministic
// KHÔNG dùng: findRateForPeriod(configs, new Date())         // ✗ non-deterministic
```

**Lý do chọn `period_start` thay vì thời điểm tính (`NOW()`):**

| | `period_start` | `NOW()` (thời điểm tính) |
|---|---|---|
| Chạy lại cùng kỳ | Luôn ra cùng kết quả | Có thể khác nếu rate đổi giữa chừng |
| Rate đổi giữa kỳ (VD: tăng 16/8, tính cuối tháng) | Dùng rate cũ (hiệu lực 1/8) — **bảo vệ giáo viên** | Dùng rate mới — áp dụng hồi tố |
| Debug/audit | Dễ: biết chính xác rate nào được dùng | Phụ thuộc lúc nào bấm tính |
| Worker retry | Safe — idempotent | Có thể ra số khác nếu retry vào ngày khác |

> **Nguyên tắc:** Rate config dùng `effectiveFrom/effectiveTo` (versioned). Snapshot tại `period_start` đảm bảo tính lương trong kỳ không bị ảnh hưởng bởi các thay đổi config sau ngày đầu kỳ — kể cả admin nhầm tay cập nhật rate giữa tháng.

---

#### 14.2 — Cross-domain DB Access: "Read-Only Shared Schema" vs Option C'

Codebase có **2 pattern** cho cross-domain data, dùng đúng hoàn cảnh:

**Pattern A — Option C' (synchronous public API call):**
Dùng khi cần **validation logic** từ domain khác trước khi ghi dữ liệu.

```
class/ → import isTeacherAssignable() từ @stuvin/teacher
attendance/ → import isSessionValid(), isStudentEnrolled() từ @stuvin/class
```

- Gọi qua entry point của package (`index.ts` exports) — không import file nội bộ
- Domain nguồn bị phụ thuộc vào domain đích: nếu đích lỗi → nguồn không ghi được
- ESLint: được khai báo rõ exception (`class-domain`, `attendance-domain`)
- Dùng khi: cần business rule, state validation, không chỉ đọc data thô

**Pattern B — Read-Only Cross-Domain DB Query (§14 pattern):**
Dùng khi cần **đọc data thô** từ domain khác cho mục đích analytical (tính toán, reporting).

```typescript
// packages/payroll/src/payroll.repository.ts — SessionRepository
// Query classSession table trực tiếp qua Prisma shared DB
// KHÔNG import @stuvin/class
this.db.classSession.findMany({ where: { organizationId, status: 'COMPLETED', ... } })
```

- Import `@stuvin/db` (infrastructure) — không import domain khác → ESLint không bị chặn
- Domain nguồn KHÔNG phụ thuộc vào domain đích: class/ có thể refactor mà payroll/ không crash
- **Bắt buộc:** luôn filter `organizationId` — xem test `payroll.tenant-isolation.test.ts`
- **Bắt buộc:** chỉ được READ — không bao giờ ghi vào table của domain khác qua pattern này
- Dùng khi: cần data thô để tính toán, không cần business logic từ domain đích

**Khi nào chọn pattern nào:**

| Tình huống | Pattern |
|------------|---------|
| "Giáo viên này có thể dạy lớp này không?" | **A** — cần business rule |
| "Học viên có enrolled chưa?" | **A** — cần state check |
| "Tháng này có bao nhiêu buổi COMPLETED?" | **B** — đọc data thô |
| finance/ cần đọc enrollment count của student/ | **B** — analytical read |
| finance/ muốn check subscription đang active không | **A** — cần business rule từ billing/ |

---

#### 14.3 — Phase 1 KHÔNG gọi `lockSessionAttendance()`

**Câu hỏi:** Tại sao payroll/ Phase 1 không gọi `lockSessionAttendance()` dù đã xây công phu trong attendance/?

**Trả lời:** Hệ quả đúng đắn của quyết định dùng `ClassSession.status = COMPLETED` thay vì `AttendanceRecord`.

Phase 1 tính lương giáo viên theo 2 component:
- `BASE_SALARY` — không phụ thuộc attendance
- `PER_SESSION` — đếm số buổi `ClassSession.status = COMPLETED`

Không component nào đọc `AttendanceRecord` → không cần lock AttendanceRecord → không cần `lockSessionAttendance()`.

```
Phase 1 flow:
  PayrollPeriod.PROCESSED
      ↓ (không có bước lock)
  query ClassSession.COMPLETED
      ↓
  tính BASE_SALARY + PER_SESSION
```

**`lockSessionAttendance()` sẽ được kích hoạt khi nào:**

Phase 2 — COMMISSION component (tính hoa hồng theo số học viên PRESENT trong buổi):

```
Phase 2 flow (dự kiến):
  PayrollPeriod start
      ↓
  [4b] lockSessionAttendance() — AttendanceRecord bất biến từ đây
      ↓
  query AttendanceRecord với status = PRESENT per session
      ↓
  tính COMMISSION = f(số_học_viên_present, commission_rate)
```

Lý do cần lock ở Phase 2: COMMISSION đọc `AttendanceRecord.status` — nếu không lock, lễ tân có thể sửa PRESENT → ABSENT sau khi đã tính → số hoa hồng sai.

> **Kết luận:** `attendanceService.lockSessionAttendance()` + `SystemContext` đã sẵn sàng (Phase 2). Không gọi ở Phase 1 là chủ đích — không phải bị bỏ sót.

---

#### 14.4 — Known Limitation: ClassSession.status có thể thay đổi sau khi đã tính lương

**Tình huống:** Admin tính lương tháng 8 (kỳ = PROCESSED). Sau đó phát hiện 1 buổi nhập nhầm status = COMPLETED, thực ra đã hủy. Admin đổi ClassSession.status về CANCELLED trong class/.

**Hệ quả:**
- `PayrollComponent` snapshot đã ghi `amount` cho buổi đó — **bất biến, không tự cập nhật**
- `PayrollRecord.totalAmount` vẫn bao gồm tiền buổi đó
- class/ không biết gì về payroll — đây là đúng boundary, không phải lỗi
- Nhưng dữ liệu bị lệch: hệ thống coi buổi "chưa từng diễn ra", tiền đã tính

**Tại sao chấp nhận ở Phase 1:**
- Tình huống "sửa nhầm session lịch sử sau khi đã tính lương" là hiếm trong thực tế
- PayrollComponent snapshot (bất biến) bảo vệ được audit trail — rõ ràng "buổi nào tính, rate nào"
- Xử lý thủ công: admin tạo ALLOWANCE âm (đính chính) qua `addAllowance(amount = -150_000)`

**Phase 2 — cơ chế tự động phát hiện:**

Khi Phase 2 implement, có thể thêm:
- Event listener: `ClassSessionStatusChangedEvent` (COMPLETED → CANCELLED)
- Nếu `PayrollPeriod` tương ứng đã PROCESSED → emit `PayrollDiscrepancyDetectedEvent`
- notification/ subscriber báo admin xem xét đính chính

> **Known limitation Phase 1:** Thay đổi `ClassSession.status` sau khi kỳ lương đã PROCESSED không tự động cập nhật lại `PayrollRecord`. Đính chính thủ công qua `addAllowance()`. Cơ chế phát hiện tự động (dựa trên `ClassSessionStatusChangedEvent`) để lại Phase 2.

---

### Backlog — nghiệp vụ chưa implement (Phase 3+)

| Mục | Phụ thuộc vào | Ghi chú |
|-----|--------------|---------| 
| **Waitlist promotion logic** | notification/ phải subscribe `WaitlistPromotedEvent` | Event đã define, field `waitlistPosition` đã sẵn sàng. Implement khi notification/ xong |
| **RRULE auto-materialize job** | BullMQ worker + `rrule` npm library | `ClassSession` model đã sẵn sàng (Phase 2). Phase 3: cron job generate sessions 12 tuần tới; soft-cutoff khi recurringRule thay đổi (giữ sessions có attendance, rebuild future sessions) |
| **Attendance lock workflow (COMMISSION)** | payroll/ Phase 2 (COMMISSION component) | `lockSessionAttendance()` + SystemContext đã sẵn sàng. Kích hoạt khi COMMISSION cần đọc AttendanceRecord.PRESENT. Xem §14.3. |
| **payroll/ COMMISSION component** | attendance/ Phase 2 (done) + lockSessionAttendance() | Phase 2: thêm COMMISSION vào PayrollComponent, gọi lockSessionAttendance() trước khi đọc attendance |
| **ClassSession post-payroll discrepancy detection** | payroll/ Phase 2 | Subscribe `ClassSessionStatusChangedEvent`, detect lệch với PROCESSED PayrollRecord. Xem §14.4 |
| **Phase 3.0: Offering Catalog & Pricing** | _(IN PROGRESS)_ | Xây dựng core offering, effective-dated pricing, kết nối với ClassSchedule |

*Cập nhật lần cuối: 2026-08-06 | Phiên bản: 1.8*
*File này phải được cập nhật bất cứ khi nào có quyết định kiến trúc mới.*


---

## § 15 — Incident Log: Nhật ký sự cố kiến trúc

> Mục này là **nhật ký sự cố** — khác với phần thiết kế ở các mục trước.
> Ghi lại các lần guardrail hoặc giả định kiến trúc bị phát hiện là sai, cùng cách xử lý.
> **Không xóa entry cũ.** Thêm entry mới ở cuối.

---

### INC-001 — ESLint Boundary Enforcement không hoạt động (Phase 0 → payroll/ Phase 1)

**Ngày phát hiện:** 2026-08-06  
**Severity:** Cao — ảnh hưởng tới toàn bộ quy trình verify từ commit đầu tiên  
**Phát hiện bởi:** Verify thực nghiệm (cố tình thêm forbidden import, kiểm tra CI có fail không)

#### Vấn đề

Từ commit đầu tiên `30efacb` (Phase 0), CI boundary check có **2 lỗ hổng đồng thời**:

**Lỗ hổng 1 — eslint-plugin-only-warn:**
Plugin chuyển toàn bộ ESLint error thành warning trên toàn workspace. Rule boundaries/element-types thực tế không fail CI. pnpm lint vẫn exit 0 dù có vi phạm. Không ai phát hiện vì không ai thử cố tình vi phạm để xem CI có đỏ không.

**Lỗ hổng 2 — Thiếu eslint-import-resolver-typescript:**
Rule dùng pattern theo file path (packages/class/**), nhưng import dùng package name (@stuvin/class). Không có resolver nên rule không nhận ra đây là cross-domain import — không phát ra error lẫn warning. Cả 2 lỗ hổng cộng hưởng: violation không được detect, và dù detect cũng không fail build.

#### Cách phát hiện

Review payroll/ Phase 1 yêu cầu verify thực nghiệm thay vì tin cấu hình: thêm tạm forbidden import vào payroll repository, chạy pnpm lint — kỳ vọng CI đỏ nhưng thực tế exit 0, 0 errors. Lỗ hổng được phát hiện.

#### Fix

| Bước | Commit | Thay đổi |
|------|--------|----------|
| Fix lỗ hổng 2 (resolver) | e53055b | Thêm eslint-import-resolver-typescript + import/resolver settings |
| Workaround lỗ hổng 1 | e53055b | CI: pnpm lint --max-warnings 0 |
| Fix triệt để lỗ hổng 1 | commit hiện tại | Xóa hoàn toàn eslint-plugin-only-warn |
| Cleanup workaround | commit hiện tại | CI: pnpm lint (không cần --max-warnings 0 nữa) |

#### Audit sau fix

pnpm lint toàn workspace sau khi fix: 0 errors, 0 warnings, exit 0. Không có violation ẩn nào trong teacher/, class/, attendance/, payroll/.

#### Guardrail audit tại thời điểm phát hiện

| Guardrail | Verify thực nghiệm? | Kết quả |
|-----------|--------------------|---------| 
| Tenant isolation (Prisma Extension) | ✅ Layer 2 test thật | Hoạt động đúng |
| Header spoofing | ✅ Test tấn công mô phỏng | Đã phát hiện và sửa lỗi thật |
| Permission cache invalidation | ✅ Test race condition | Đã phát hiện và sửa lỗi thật |
| Deep-import chặn (exports field) | ✅ TS2307 thật | Hoạt động đúng |
| ESLint boundary rule | ❌ Chưa từng verify | 2 lỗ hổng tìm ra → đã fix |

#### Bài học tổng quát

"CI xanh" chỉ đáng tin khi từng loại check đã được verify bằng thực nghiệm ít nhất 1 lần. Xem tên rule đúng trong file config không đủ để kết luận rule đang hoạt động.

Cách verify chuẩn: cố tình vi phạm (thêm forbidden import, dùng wrong tenant, spoofed header...) rồi xác nhận CI/test có fail không. Nếu không fail thì guardrail không hoạt động — không phải không có vi phạm.

Quy tắc mới cho mọi guardrail: bất cứ khi nào thêm rule/check mới vào CI, phải verify thực nghiệm 1 lần và ghi kết quả vào commit message.

---

### § 15 — finance/ Domain: Các quyết định kiến trúc Phase 1 (Migrations 0008 & 0009)

**Trạng thái Phase 1:** **DONE** (Commits `7786ada`, `90d1147`, Migrations `20260806175034_0008_finance_domain` & `20260806180721_0009_enrollment_pricing_snapshot_and_constraint_cleanup`).

#### 15.1 — Event Durability & Reconciliation Job (Policy B)
- **Event Bus fallback**: Con đường chính sinh Invoice là async handler nghe `class.enrollment_activated`. Để phòng trường hợp event bị miss (crash giữa chừng), `ReconciliationJob` (`packages/finance/src/reconciliation.job.ts`) được đăng ký chạy tự động bởi `BullMQ` worker mỗi 5 phút (cron: `*/5 * * * *`, stable jobId: `finance-reconciliation-cron`).
- **Policy B (Legacy Enrollment)**: Nếu `Enrollment` được tạo trước migration 0009 có `enrollmentFeeAmountSnapshot = null`, `ReconciliationJob` tuyệt đối **không** dùng giá hiện tại của `ClassSchedule` (tránh tính nhầm giá do đổi giá sau này). Job sẽ ghi log `REVIEW_REQUIRED` và bỏ qua (skip) để admin kiểm tra thủ công.
- **Strict Tenant Batch Isolation**: Khi worker chạy batch toàn hệ thống, job gọi `runSystemWide` tự động quét danh sách `organizationId` active, với mỗi tenant tạo một instance `InvoiceRepository(createTenantDb(orgId))` riêng biệt. Không dùng context toàn cục hoặc optional `organizationId`.

#### 15.2 — Direct Idempotency & Unique Constraints (Migration 0009 Cleanup)
- `Invoice.sourceKey`: Global `@unique` format `"enrollment:{enrollmentId}:activation"`. Đảm bảo 1 enrollment chỉ sinh đúng 1 Invoice kể cả khi event bus và reconciliation worker chạy trùng lặp.
- `Invoice.paymentCode`: Global `@unique` format `"STV" + 10 chars` (alphabet `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`). Lookup webhook SePay bằng `paymentCode` diễn ra ở cấp toàn cục trước khi resolve `organizationId`.
- `Payment.externalTransactionId`: Global `@@unique([provider, externalTransactionId])`. Giao dịch từ SePay có ID toàn cục duy nhất, bảo vệ khỏi webhook replay attack.
- Bảng `outbox_events` đã sẵn sàng trong Schema (migration 0008) cho việc nâng cấp sang Transactional Outbox ở Phase 2.

#### 15.3 — Phân định ranh giới Phase 1 & Trì hoãn Phase 2/3
- **Phase 1 bao gồm**: `Invoice` (PENDING/PAID), `Payment` (SEPAY/MANUAL), `PaymentProviderAccount` (Sepay per-org, mã hóa AES-256-GCM + AAD), `SepayAdapter` (HMAC-SHA256, constant-time compare, timestamp replay ±300s), `ReconciliationJob` & Worker Cron (`*/5 * * * *`, stable jobId: `finance-reconciliation-cron`).
- **Standardized Refund Design (Phase 2 Backlog)**:
  - Khi triển khai refund UI ở Phase 2, **không** tạo `Payment` với `amount` âm.
  - Sẽ tạo model riêng `RefundTransaction` hoặc `AdjustmentLine` độc lập với schema: `amount` dương, `reason`, `actor` (người thực hiện), `sourcePaymentId` / `sourceInvoiceId`, `externalReference`, `createdAt`.
- **Phạm vi trì hoãn (Phase 2/3)**:
  - Partial payment (thanh toán nhiều lần cho 1 Invoice)
  - Cổng thanh toán quốc tế Stripe / VNPay / VietQR tự động callback
  - Automated refund provider API

---

### § 16 — notification/ Domain: Các quyết định kiến trúc Phase 1 (Migrations 0010 & 0011)

**Trạng thái Phase 1:** **DONE** (Commit `56e75e7`, Tag `notification-phase1-complete`, Migrations `20260807041718_0010_notification_domain` & `20260807043000_0011_notification_idempotency_key`).

#### 16.1 — Persist → Queue Durability (Option B: RecoveryJob)

- **Vấn đề:** Sau khi `Notification` + `NotificationDelivery` (status=`PENDING`) được commit vào DB, nếu `queue.add()` thất bại hoặc process crash trước khi BullMQ nhận job, delivery sẽ nằm `PENDING` vĩnh viễn mà không có cơ chế tự phục hồi.
- **Policy B — NotificationRecoveryJob:** `packages/notification/src/notification-recovery.job.ts` chạy định kỳ, quét tất cả `NotificationDelivery` có `status = PENDING` và `createdAt <= now - 2 phút`. Với mỗi delivery, gọi `enqueueFn(organizationId, deliveryId)` để re-enqueue vào BullMQ queue `notification-delivery` dùng stable `jobId = delivery.id`. BullMQ tự deduplicate nếu job đã tồn tại trong queue.
- **Tenant isolation:** `runSystemWide()` không dùng context toàn cục. Worker tạo tenant-scoped DB client riêng cho từng `organizationId` (`createTenantDb(orgId)`).
- **Recovery regression test:** `packages/notification/tests/notification.service.test.ts` test case 7 — mock DB trả stale PENDING delivery, xác nhận `enqueueFn` được gọi đúng `(organizationId, deliveryId)`.

#### 16.2 — BullMQ Worker — Atomic Claim & Idempotency

- **Stable jobId:** BullMQ job `jobId = delivery.id`. Enqueue lại cùng delivery sẽ bị deduplicate nếu job vẫn đang queued/active.
- **Atomic claim:** Worker thực hiện `UPDATE notification_deliveries SET status = 'PROCESSING' WHERE id = :id AND status IN ('PENDING', 'FAILED')`. Nếu `rowCount == 0`, có worker khác đã claim — job hiện tại thoát ngay (không gọi adapter).
- **Retry không tạo record mới:** Mỗi lần retry cập nhật cùng `NotificationDelivery` record (`attemptCount++`, `lastError`, `status`). Không bao giờ tạo delivery record mới khi retry.
- **SENT delivery không gửi lại:** Worker check `status == PROCESSING` sau atomic claim. Delivery đã `SENT` không bao giờ bị claim lại.

#### 16.3 — DB-Level Domain Event Idempotency

- `Notification.idempotencyKey` (`String? @unique`) được set khi `sourceEventId` có mặt.
- Format Phase 1: `"notif:{organizationId}:{sourceEventId}:{type}:{recipientUserId|recipientStudentId}"`.
- Nếu cùng domain event được deliver 2 lần (at-least-once bus), DB constraint `P2002` bảo vệ: `NotificationService` bắt `PrismaClientKnownRequestError` code `P2002`, fetch bản ghi hiện tại, trả về idempotently mà không throw error và không tạo duplicate.
- **P1 Hardening Backlog — Migration 0012 (chưa apply):** Khi cần migration tiếp theo, thay đổi format key thành:
  `"notif:{organizationId}:{sourceEventId}:{type}:{recipientKind}:{recipientId}"`
  với `recipientKind = USER | STUDENT`. Không sửa migration `0011` đã apply. Tạo migration mới `0012`.

#### 16.4 — Tenant Template Override Rule

- **System templates:** Hardcoded trong source code tại `packages/notification/src/templates/defaults.ts`. Không lưu vào DB.
- **DB `NotificationTemplate`:** Chỉ lưu tenant override. `organizationId` bắt buộc — **KHÔNG** dùng `organizationId = null` trong DB.
- **Lookup order:** DB tenant override (key + channel + locale + organizationId) → fallback system template trong code. Nếu cả hai đều thiếu → throw `TemplateNotFoundError`.
- **DB constraint:** `@@unique([organizationId, key, channel, locale])` — một tổ chức chỉ có tối đa 1 override per (key, channel, locale).

#### 16.5 — Recipient Resolution & XOR Constraint

- `Notification` lưu `recipientUserId` XOR `recipientStudentId` — enforce bởi Zod schema `RecipientXorSchema` tại tầng service trước khi persist.
- `RecipientResolver` port: domain code không trực tiếp query `User`/`Student` table. Resolver được inject qua constructor.
- Nếu resolver không tìm được email/destination: tạo `NotificationDelivery` với `status = SKIPPED`, `lastError = 'UNRESOLVABLE_DESTINATION'`. **Không throw unhandled exception** — event vẫn được xử lý hoàn chỉnh.

#### 16.6 — Email Provider Guardrails

- **Production guard:** `createEmailAdapter()` kiểm tra `NODE_ENV === 'production'`. Nếu `EMAIL_PROVIDER=console` trong production → throw `ProductionProviderError` (startup fail). Nếu `EMAIL_PROVIDER=resend` nhưng thiếu `RESEND_API_KEY` → throw `ProductionProviderError`.
- **ResendEmailAdapter Idempotency:** HTTP header `Idempotency-Key: payload.idempotencyKey ?? delivery.id` được pass vào mọi call Resend API. Ngăn Resend gửi email trùng khi client retry do network timeout.
- **Development default:** `EMAIL_PROVIDER=console` (log ra stdout). Không cần cấu hình provider thật khi dev.

#### 16.7 — Phase 1 Subscribed Events (6 events)

| Event | Publisher | Mô tả trigger |
|-------|-----------|---------------|
| `class.schedule_status_changed` | class | Lịch học thay đổi trạng thái (hoãn, hủy...) |
| `class.enrollment_activated` | class | Enrollment chuyển sang ACTIVE |
| `class.waitlist_promoted` | class | Học sinh được nâng từ waitlist lên |
| `finance.invoice_created` | finance | Invoice PENDING được tạo |
| `finance.payment_received` | finance | Invoice → PAID |
| `payroll.period.locked` | payroll | Kỳ lương chốt (notify staff liên quan) |

Tất cả subscriber được đăng ký tại `packages/notification/src/notification.events.ts`.

#### 16.8 — Phân định ranh giới Phase 1 & Trì hoãn Phase 2+

- **Phase 1 bao gồm:** In-App notification, Email delivery (Console + Resend), Mustache template engine (variable interpolation only), Preference per org/user, BullMQ async processing, Retry + idempotency, Recovery job (Option B), 6 domain event subscribers.
- **Phase 2+ backlog (không mở rộng Phase 1):**
  - Zalo production integration (ZaloAdapter stub đã có contract, chưa implement)
  - SMS
  - Push notification (FCM/APNs)
  - Advanced template logic (conditional, loop)
  - Notification campaigns / broadcast
  - Digest / batching

#### 16.9 — Quy tắc Bug Fix sau Freeze

- Mọi bug fix trong `notification/` phải có **regression test** bổ sung.
- **Không sửa** migration `0010` và `0011` đã apply. Mọi schema change phải tạo migration mới.
- Nếu phải đổi business rule đã ghi trong §16, **cập nhật ARCHITECTURE.md trước khi sửa code**.

---

*Incident Log & Architecture Doc cập nhật lần cuối: 2026-08-14 (Phase 3.0 Kickoff)*  

---

## § 17 — offering/ Domain: Các quyết định kiến trúc Phase 3.0

**Trạng thái Phase 3.0:** **IN PROGRESS**

#### 17.1 — Effective-Dated Pricing
- **Mô hình giá:** Dùng khoảng thời gian hiệu lực `[effectiveFrom, effectiveTo)` thay cho việc cập nhật trực tiếp `amount`.
- **Ngăn overlap:** Không được có 2 khoảng thời gian hiệu lực (cho cùng 1 `offeringId` ở cùng 1 `organizationId`) cắt nhau. Logic ngăn chặn thực hiện bằng Application-level transactional validation (trong Prisma `$transaction`) thay cho DB raw GiST `EXCLUDE`.
- **Cập nhật giá:** Khi đổi giá, giá cũ bị đóng (`effectiveTo = now`) và giá mới được tạo (`effectiveFrom = now`) trong cùng 1 transaction.

#### 17.2 — Lifecycle & Compatibility
- **Không hard delete:** Chỉ dùng `status = ARCHIVED` và soft delete (`deletedAt`).
- **Tương thích ClassSchedule:** `ClassSchedule` nhận thêm field nullable `offeringId` và `offeringPriceId` để dần thay thế `enrollmentFeeAmount`. Cũ (Phase 1, 2) vẫn giữ nguyên logic historical snapshot.
- **Không backfill tự động:** Cấm tự tạo/merge Offering dựa trên tên lớp học cũ để bảo đảm sự trong sạch của dữ liệu.
