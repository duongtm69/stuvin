import { Prisma, platformPrisma, withTenantContext } from "@stuvin/db";
import type { CustomerBooking, CustomerBookingsPage } from "@stuvin/api-client";
import type { NextRequest } from "next/server";
import { CustomerCatalogError } from "./customer-class-catalog";
import { readAppointmentBoardTimezones } from "@stuvin/location/appointment-board-timezone";

type Kind = "CLASS" | "APPOINTMENT";
interface Cursor {
  anchor: string;
  scope: string;
  filter: string;
  bucket: number;
  sortKey: number;
  kind: Kind;
  id: string;
  organizationId: string;
}
interface Reference {
  id: string;
  kind: Kind;
  bucket: number;
  sortKey: bigint;
  organizationId: string;
}
export function bookingsSelection(request: NextRequest) {
  const selectors = [
    ...request.nextUrl.searchParams.getAll("organizationId"),
    ...["x-org-id", "x-tenant-id", "x-organization-id"]
      .map((name) => request.headers.get(name))
      .filter((value): value is string => value !== null),
  ];
  if (
    selectors.some((value) => !value.trim() || value.length > 200) ||
    new Set(selectors).size > 1
  )
    throw new CustomerCatalogError(
      "Invalid studio selection",
      400,
      "INVALID_SELECTION",
    );
  for (const name of ["limit", "cursor", "type"])
    if (request.nextUrl.searchParams.getAll(name).length > 1)
      throw new CustomerCatalogError(
        "Invalid booking pagination",
        400,
        "INVALID_PAGE",
      );
  const limit = request.nextUrl.searchParams.get("limit") ?? "50",
    kind = request.nextUrl.searchParams.get("type");
  if (
    !/^\d+$/.test(limit) ||
    Number(limit) < 1 ||
    Number(limit) > 100 ||
    (kind !== null && kind !== "CLASS" && kind !== "APPOINTMENT")
  )
    throw new CustomerCatalogError(
      "Invalid booking pagination",
      400,
      "INVALID_PAGE",
    );
  const encoded = request.nextUrl.searchParams.get("cursor"),
    organizationId = selectors[0];
  let cursor: Cursor | undefined;
  if (encoded !== null) {
    try {
      if (encoded.length > 2500 || !/^[a-zA-Z0-9_-]+$/.test(encoded))
        throw new Error();
      const value: unknown = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8"),
      );
      if (!value || typeof value !== "object") throw new Error();
      const item = value as Record<string, unknown>;
      if (
        typeof item.anchor !== "string" ||
        !Number.isFinite(new Date(item.anchor).getTime()) ||
        new Date(item.anchor).toISOString() !== item.anchor ||
        typeof item.sortKey !== "number" ||
        !Number.isSafeInteger(item.sortKey) ||
        typeof item.bucket !== "number" ||
        ![0, 1].includes(item.bucket) ||
        (item.kind !== "CLASS" && item.kind !== "APPOINTMENT") ||
        ["id", "organizationId"].some(
          (key) =>
            typeof item[key] !== "string" ||
            !(item[key] as string).length ||
            (item[key] as string).length > 200,
        ) ||
        item.scope !== (organizationId ?? "*") ||
        item.filter !== (kind ?? "*")
      )
        throw new Error();
      cursor = item as unknown as Cursor;
    } catch {
      throw new CustomerCatalogError(
        "Invalid booking cursor",
        400,
        "INVALID_PAGE",
      );
    }
  }
  return {
    organizationId,
    limit: Number(limit),
    kind: kind as Kind | null,
    cursor,
    anchor: cursor ? new Date(cursor.anchor) : new Date(),
  };
}
type Selection = ReturnType<typeof bookingsSelection>;
const compareText = (a: string, b: string) =>
  Buffer.compare(Buffer.from(a), Buffer.from(b));
const compare = (a: Reference, b: Reference) =>
  a.bucket - b.bucket ||
  (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0) ||
  compareText(a.kind, b.kind) ||
  compareText(a.id, b.id) ||
  compareText(a.organizationId, b.organizationId);

async function studioBookings(
  userId: string,
  organizationId: string,
  selection: Selection,
) {
  return withTenantContext(organizationId, async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM customer_portal_accesses WHERE "organizationId"=${organizationId} AND "userId"=${userId} ORDER BY id FOR SHARE`;
    const [user, studio, accesses] = await Promise.all([
      tx.user.findFirst({
        where: { id: userId, disabledAt: null },
        select: { id: true },
      }),
      tx.organization.findFirst({
        where: { id: organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          logo: true,
          currency: true,
          timezone: true,
        },
      }),
      tx.customerPortalAccess.findMany({
        where: {
          organizationId,
          userId,
          status: "ACTIVE",
          deletedAt: null,
          customerProfile: {
            organizationId,
            status: "ACTIVE",
            deletedAt: null,
          },
        },
        select: { customerProfileId: true },
      }),
    ]);
    if (!user)
      throw new CustomerCatalogError("Unauthorized", 401, "UNAUTHORIZED");
    if (!studio || !accesses.length)
      throw new CustomerCatalogError(
        "Customer portal access is not active",
        403,
        "STUDIO_ACCESS_DENIED",
      );
    if (
      await tx.featureFlag.findFirst({
        where: {
          organizationId,
          key: "feature_customer_portal_enabled",
          enabled: false,
        },
        select: { id: true },
      })
    )
      throw new CustomerCatalogError(
        "Customer portal is disabled",
        403,
        "FEATURE_DISABLED",
      );
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: studio.timezone }).format(
        new Date(),
      );
    } catch {
      throw new CustomerCatalogError(
        "Studio time settings are unavailable",
        500,
        "STUDIO_TIMEZONE_INVALID",
      );
    }
    const baseIds = [...new Set(accesses.map((row) => row.customerProfileId))];
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM customer_profiles WHERE "organizationId"=${organizationId} AND id IN (${Prisma.join(baseIds)}) ORDER BY id FOR SHARE`,
    );
    const now = new Date();
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM customer_relationships WHERE "organizationId"=${organizationId} AND "customerId" IN (${Prisma.join(baseIds)}) ORDER BY id FOR SHARE`,
    );
    const relationships = await tx.customerRelationship.findMany({
      where: {
        organizationId,
        customerId: { in: baseIds },
        relationshipType: { in: ["PARENT", "GUARDIAN"] },
        status: "ACTIVE",
        deletedAt: null,
        effectiveDate: { lte: now },
        OR: [{ endDate: null }, { endDate: { gt: now } }],
        relatedCustomer: { organizationId, status: "ACTIVE", deletedAt: null },
      },
      select: { relatedCustomerId: true },
    });
    const participantIds = [
      ...new Set([
        ...baseIds,
        ...relationships.map((row) => row.relatedCustomerId),
      ]),
    ];
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM customer_profiles WHERE "organizationId"=${organizationId} AND id IN (${Prisma.join(participantIds)}) ORDER BY id FOR SHARE`,
    );
    const activeProfiles = await tx.customerProfile.findMany({
      where: {
        organizationId,
        id: { in: participantIds },
        status: "ACTIVE",
        deletedAt: null,
      },
      select: { id: true },
    });
    const allowed = activeProfiles.map((row) => row.id),
      base = baseIds.filter((id) => allowed.includes(id));
    if (!base.length)
      throw new CustomerCatalogError(
        "Customer portal access is not active",
        403,
        "STUDIO_ACCESS_DENIED",
      );
    const cursor = selection.cursor;
    const after = cursor
      ? Prisma.sql`WHERE (bucket, "sortKey", kind COLLATE "C", id COLLATE "C", "organizationId" COLLATE "C") > (${cursor.bucket}, ${BigInt(cursor.sortKey)}, ${cursor.kind}, ${cursor.id}, ${cursor.organizationId})`
      : Prisma.empty;
    const references = await tx.$queryRaw<Reference[]>(Prisma.sql`
      WITH candidates AS (
        SELECT a.id, 'APPOINTMENT'::text AS kind, a."organizationId", a."startAt" AS "startsAt",
          CASE WHEN a."startAt">=${selection.anchor} AND (a.status IN ('REQUESTED','CONFIRMED') OR (a.status='HELD' AND a."holdExpiresAt">${selection.anchor})) THEN 0 ELSE 1 END AS bucket
        FROM appointments a
        JOIN offerings o ON o.id=a."offeringId" AND o."organizationId"=a."organizationId"
        WHERE a."organizationId"=${organizationId} AND a."deletedAt" IS NULL AND ${selection.kind !== "CLASS"}
          AND (a."customerProfileId" IN (${Prisma.join(allowed)}) OR (a."customerProfileId" IS NULL AND a."customerId" IN (${Prisma.join(base)})))
        UNION ALL
        SELECT e.id, 'CLASS'::text AS kind, e."organizationId", COALESCE(s."startsAt",c."startAt") AS "startsAt",
          CASE WHEN COALESCE(s."startsAt",c."startAt")>=${selection.anchor} AND e.status IN ('BOOKED','ACTIVE','WAITLISTED') AND c.status IN ('SCHEDULED','ONGOING') AND (s.id IS NULL OR s.status IN ('SCHEDULED','ONGOING')) THEN 0 ELSE 1 END AS bucket
        FROM enrollments e
        JOIN class_schedules c ON c.id=e."classScheduleId" AND c."organizationId"=e."organizationId" AND c."deletedAt" IS NULL
        LEFT JOIN class_sessions s ON s.id=e."classSessionId" AND s."organizationId"=e."organizationId" AND s."classScheduleId"=c.id AND s."deletedAt" IS NULL
        WHERE e."organizationId"=${organizationId} AND e."deletedAt" IS NULL AND e."customerProfileId" IN (${Prisma.join(allowed)}) AND ${selection.kind !== "APPOINTMENT"}
          AND (e."classSessionId" IS NULL OR s.id IS NOT NULL)
      ), ranked AS (
        SELECT id,kind,"organizationId",bucket, ((CASE WHEN bucket=0 THEN 1 ELSE -1 END)*EXTRACT(EPOCH FROM "startsAt")*1000)::bigint AS "sortKey" FROM candidates
      ) SELECT * FROM ranked ${after}
      ORDER BY bucket,"sortKey",kind COLLATE "C",id COLLATE "C","organizationId" COLLATE "C" LIMIT ${selection.limit + 1}
    `);
    const apptIds = references
        .filter((row) => row.kind === "APPOINTMENT")
        .map((row) => row.id),
      enrollmentIds = references
        .filter((row) => row.kind === "CLASS")
        .map((row) => row.id);
    const [appointments, enrollments] = await Promise.all([
      tx.appointment.findMany({
        where: { organizationId, id: { in: apptIds } },
      }),
      tx.enrollment.findMany({
        where: { organizationId, id: { in: enrollmentIds } },
      }),
    ]);
    const boardTimezones = await readAppointmentBoardTimezones(tx, organizationId, apptIds);
    const schedules = await tx.classSchedule.findMany({
      where: {
        organizationId,
        id: { in: enrollments.map((row) => row.classScheduleId) },
      },
    });
    const sessions = await tx.classSession.findMany({
      where: {
        organizationId,
        id: {
          in: enrollments.flatMap((row) =>
            row.classSessionId ? [row.classSessionId] : [],
          ),
        },
      },
    });
    const [offerings, instructors, locations, rooms] = await Promise.all([
      tx.offering.findMany({
        where: {
          organizationId,
          id: { in: appointments.map((row) => row.offeringId) },
        },
        select: { id: true, name: true, description: true },
      }),
      tx.instructorProfile.findMany({
        where: {
          organizationId,
          id: {
            in: [
              ...appointments.flatMap((row) =>
                row.instructorProfileId ? [row.instructorProfileId] : [],
              ),
              ...schedules.flatMap((row) =>
                row.instructorProfileId ? [row.instructorProfileId] : [],
              ),
              ...sessions.flatMap((row) =>
                row.overrideInstructorProfileId
                  ? [row.overrideInstructorProfileId]
                  : [],
              ),
            ],
          },
        },
        select: {
          id: true,
          fullName: true,
          specialties: true,
          staffProfile: {
            select: { organizationId: true, fullName: true, avatarUrl: true },
          },
        },
      }),
      tx.location.findMany({
        where: {
          organizationId,
          id: {
            in: [
              ...appointments.map((row) => row.locationId),
              ...schedules.flatMap((row) =>
                row.locationId ? [row.locationId] : [],
              ),
            ],
          },
        },
        select: { id: true, name: true, address: true },
      }),
      tx.room.findMany({
        where: {
          organizationId,
          id: {
            in: [
              ...appointments.flatMap((row) =>
                row.roomId ? [row.roomId] : [],
              ),
              ...schedules.flatMap((row) => (row.roomId ? [row.roomId] : [])),
              ...sessions.flatMap((row) =>
                row.overrideRoomId ? [row.overrideRoomId] : [],
              ),
            ],
          },
        },
        select: { id: true, name: true, locationId: true },
      }),
    ]);
    const offeringMap = new Map(offerings.map((row) => [row.id, row])),
      instructorMap = new Map(instructors.map((row) => [row.id, row])),
      locationMap = new Map(locations.map((row) => [row.id, row])),
      roomMap = new Map(rooms.map((row) => [row.id, row])),
      scheduleMap = new Map(schedules.map((row) => [row.id, row])),
      sessionMap = new Map(sessions.map((row) => [row.id, row]));
    const items = new Map<string, CustomerBooking>();
    const shared = {
      organizationId,
      studioName: studio.name,
      studioLogo: studio.logo,
      timezone: studio.timezone,
    };
    for (const appointment of appointments) {
      const offering = offeringMap.get(appointment.offeringId),
        instructor = appointment.instructorProfileId
          ? instructorMap.get(appointment.instructorProfileId)
          : undefined,
        location = locationMap.get(appointment.locationId),
        room = appointment.roomId ? roomMap.get(appointment.roomId) : undefined;
      const staff =
        instructor?.staffProfile?.organizationId === organizationId
          ? instructor.staffProfile
          : null;
      const active =
        ["REQUESTED", "CONFIRMED"].includes(appointment.status) ||
        (appointment.status === "HELD" &&
          Boolean(
            appointment.holdExpiresAt && appointment.holdExpiresAt > now,
          ));
      if (!offering)
        throw new CustomerCatalogError(
          "Booking metadata is unavailable",
          500,
          "INTERNAL_ERROR",
        );
      items.set(`APPOINTMENT:${appointment.id}`, {
        ...shared,
        timezone: boardTimezones.get(appointment.id) ?? studio.timezone,
        id: appointment.id,
        type: "APPOINTMENT",
        title: offering.name,
        description: offering.description,
        status: appointment.status,
        displayStatus:
          appointment.status === "HELD" &&
          appointment.holdExpiresAt &&
          appointment.holdExpiresAt <= now
            ? "EXPIRED"
            : appointment.status,
        startAt: appointment.startAt.toISOString(),
        endAt: appointment.endAt.toISOString(),
        isUpcoming: active && appointment.startAt >= now,
        canCancel: active && appointment.startAt > now,
        holdExpiresAt: appointment.holdExpiresAt?.toISOString() ?? null,
        durationMinutes: appointment.durationMinutes,
        priceAmount:
          appointment.priceAmount === null
            ? null
            : appointment.priceAmount.toFixed(4),
        currency: appointment.currency,
        notes: appointment.notes,
        cancellationReason: appointment.cancellationReason,
        cancelledAt: appointment.cancelledAt?.toISOString() ?? null,
        confirmedAt: appointment.confirmedAt?.toISOString() ?? null,
        teacherId: instructor?.id ?? null,
        teacherName: staff?.fullName ?? instructor?.fullName ?? null,
        teacherAvatar: staff?.avatarUrl ?? null,
        teacherSpecialties: instructor?.specialties ?? [],
        locationId: location?.id ?? null,
        locationName: location?.name ?? null,
        locationAddress: location?.address ?? null,
        roomId: room?.locationId === appointment.locationId ? room.id : null,
        roomName:
          room?.locationId === appointment.locationId ? room.name : null,
        locationProvidedAfterBooking: false,
      });
    }
    for (const enrollment of enrollments) {
      const schedule = scheduleMap.get(enrollment.classScheduleId),
        session = enrollment.classSessionId
          ? sessionMap.get(enrollment.classSessionId)
          : undefined;
      if (!schedule)
        throw new CustomerCatalogError(
          "Booking metadata is unavailable",
          500,
          "INTERNAL_ERROR",
        );
      const start = session?.startsAt ?? schedule.startAt,
        end = session?.endsAt ?? schedule.endAt,
        instructorId =
          session?.overrideInstructorProfileId ?? schedule.instructorProfileId,
        roomId = session?.overrideRoomId ?? schedule.roomId;
      const instructor = instructorId
          ? instructorMap.get(instructorId)
          : undefined,
        staff =
          instructor?.staffProfile?.organizationId === organizationId
            ? instructor.staffProfile
            : null,
        room = roomId ? roomMap.get(roomId) : undefined,
        location = schedule.locationId
          ? locationMap.get(schedule.locationId)
          : undefined;
      const hiddenLocation = schedule.manuallySendLocation,
        active =
          ["BOOKED", "ACTIVE", "WAITLISTED"].includes(enrollment.status) &&
          ["SCHEDULED", "ONGOING"].includes(schedule.status) &&
          (!session || ["SCHEDULED", "ONGOING"].includes(session.status));
      items.set(`CLASS:${enrollment.id}`, {
        ...shared,
        id: enrollment.id,
        type: "CLASS",
        title: schedule.name,
        description: null,
        status: enrollment.status,
        displayStatus:
          schedule.status === "CANCELLED" || session?.status === "CANCELLED"
            ? "CANCELLED_BY_STUDIO"
            : enrollment.status,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        isUpcoming: active && start >= now,
        canCancel: active && start > now,
        holdExpiresAt: null,
        durationMinutes: Math.round((end.getTime() - start.getTime()) / 60000),
        priceAmount:
          enrollment.enrollmentFeeAmountSnapshot === null
            ? null
            : enrollment.enrollmentFeeAmountSnapshot.toFixed(4),
        currency: enrollment.enrollmentFeeCurrencySnapshot,
        teacherName: staff?.fullName ?? instructor?.fullName ?? null,
        teacherAvatar: staff?.avatarUrl ?? null,
        locationName: hiddenLocation ? null : (location?.name ?? null),
        locationAddress: hiddenLocation ? null : (location?.address ?? null),
        roomName: hiddenLocation ? null : (room?.name ?? null),
        locationProvidedAfterBooking: hiddenLocation,
        classScheduleId: schedule.id,
        classSessionId: enrollment.classSessionId,
        classStatus: schedule.status,
        classSessionStatus: session?.status ?? null,
        maxCapacity: schedule.maxCapacity,
        waitlistPosition: enrollment.waitlistPosition,
      });
    }
    return references.map((reference) => {
      const item = items.get(`${reference.kind}:${reference.id}`);
      if (!item)
        throw new CustomerCatalogError(
          "Booking metadata is unavailable",
          500,
          "INTERNAL_ERROR",
        );
      return { reference, item };
    });
  });
}

export async function customerBookings(
  userId: string,
  selection: Selection,
): Promise<CustomerBookingsPage> {
  const user = await platformPrisma.user.findFirst({
    where: { id: userId, disabledAt: null },
    select: { id: true },
  });
  if (!user)
    throw new CustomerCatalogError("Unauthorized", 401, "UNAUTHORIZED");
  const grants = await platformPrisma.customerPortalAccess.findMany({
    where: {
      userId,
      status: "ACTIVE",
      deletedAt: null,
      customerProfile: { status: "ACTIVE", deletedAt: null },
    },
    select: { organizationId: true },
  });
  const liveStudios = await platformPrisma.organization.findMany({
    where: {
      id: { in: [...new Set(grants.map((row) => row.organizationId))] },
      deletedAt: null,
    },
    select: { id: true },
  });
  const studioIds = liveStudios.map((row) => row.id);
  if (selection.organizationId && !studioIds.includes(selection.organizationId))
    throw new CustomerCatalogError(
      "Customer portal access is not active",
      403,
      "STUDIO_ACCESS_DENIED",
    );
  const pages = await Promise.all(
    (selection.organizationId ? [selection.organizationId] : studioIds).map(
      (id) => studioBookings(userId, id, selection),
    ),
  );
  const all = pages.flat().sort((a, b) => compare(a.reference, b.reference)),
    hasMore = all.length > selection.limit,
    page = all.slice(0, selection.limit),
    last = page.at(-1)?.reference;
  const nextCursor =
    hasMore && last
      ? Buffer.from(
          JSON.stringify({
            anchor: selection.anchor.toISOString(),
            scope: selection.organizationId ?? "*",
            filter: selection.kind ?? "*",
            ...last,
            sortKey: Number(last.sortKey),
          }),
        ).toString("base64url")
      : null;
  return {
    success: true,
    bookings: page.map((row) => row.item),
    nextCursor,
    hasMore,
  };
}
