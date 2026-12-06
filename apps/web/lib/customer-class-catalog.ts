import { Prisma, platformPrisma, withTenantContext } from "@stuvin/db";
import { CAPACITY_CONSUMING_BOOKING_STATES } from "@stuvin/class";
import type { NextRequest } from "next/server";

export class CustomerCatalogError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}
export function catalogResponse(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
function singleValue(values: (string | null)[]) {
  const present = values.filter((value): value is string => value !== null);
  if (
    present.some((value) => !value.trim() || value.length > 200) ||
    new Set(present).size > 1
  )
    throw new CustomerCatalogError(
      "Studio selection is invalid",
      400,
      "INVALID_SELECTION",
    );
  return present[0];
}
export function catalogSelection(request: NextRequest) {
  const organizationId = singleValue([
    ...request.nextUrl.searchParams.getAll("organizationId"),
    request.headers.get("x-org-id"),
    request.headers.get("x-tenant-id"),
    request.headers.get("x-organization-id"),
  ]);
  const scheduleId = singleValue(
    request.nextUrl.searchParams.getAll("classScheduleId"),
  );
  const limitValue = request.nextUrl.searchParams.get("limit") ?? "50";
  if (
    !/^\d+$/.test(limitValue) ||
    Number(limitValue) < 1 ||
    Number(limitValue) > 100
  )
    throw new CustomerCatalogError("Page size is invalid", 400, "INVALID_PAGE");
  let cursor: { startsAt: Date; id: string } | undefined;
  const encoded = request.nextUrl.searchParams.get("cursor");
  if (encoded !== null) {
    try {
      if (encoded.length > 1000 || !/^[a-zA-Z0-9_-]+$/.test(encoded))
        throw new Error("Invalid cursor");
      const value: unknown = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8"),
      );
      if (
        !value ||
        typeof value !== "object" ||
        !("startsAt" in value) ||
        !("id" in value) ||
        typeof value.startsAt !== "string" ||
        typeof value.id !== "string" ||
        !value.id ||
        value.id.length > 200
      )
        throw new Error("Invalid cursor");
      const startsAt = new Date(value.startsAt);
      if (
        !Number.isFinite(startsAt.getTime()) ||
        startsAt.toISOString() !== value.startsAt
      )
        throw new Error("Invalid cursor");
      cursor = { startsAt, id: value.id };
    } catch {
      throw new CustomerCatalogError(
        "Page cursor is invalid",
        400,
        "INVALID_PAGE",
      );
    }
  }
  return { organizationId, scheduleId, limit: Number(limitValue), cursor };
}
type Selection = ReturnType<typeof catalogSelection>;

async function studioClasses(
  userId: string,
  organizationId: string,
  selection: Selection,
  now: Date,
) {
  return withTenantContext(organizationId, async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM customer_portal_accesses WHERE "organizationId"=${organizationId} AND "userId"=${userId} FOR SHARE`;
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
          slug: true,
          logo: true,
          timezone: true,
          currency: true,
        },
      }),
      tx.customerPortalAccess.findMany({
        where: {
          organizationId,
          userId,
          status: "ACTIVE",
          deletedAt: null,
          customerProfile: { status: "ACTIVE", deletedAt: null },
        },
        select: { customerProfileId: true },
      }),
    ]);
    if (!user)
      throw new CustomerCatalogError("Unauthorized", 401, "UNAUTHORIZED");
    if (!studio || !accesses.length) {
      if (selection.organizationId)
        throw new CustomerCatalogError(
          "Studio access is not active",
          403,
          "STUDIO_ACCESS_DENIED",
        );
      return [];
    }
    const ownIds = accesses.map((access) => access.customerProfileId);
    const relationships = await tx.customerRelationship.findMany({
      where: {
        organizationId,
        customerId: { in: ownIds },
        relationshipType: { in: ["PARENT", "GUARDIAN"] },
        status: "ACTIVE",
        deletedAt: null,
        effectiveDate: { lte: now },
        OR: [{ endDate: null }, { endDate: { gt: now } }],
        customer: { status: "ACTIVE", deletedAt: null },
        relatedCustomer: { status: "ACTIVE", deletedAt: null },
      },
      select: { relatedCustomerId: true },
    });
    const participantIds = [
      ...new Set([
        ...ownIds,
        ...relationships.map((relationship) => relationship.relatedCustomerId),
      ]),
    ];
    const eligible = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT occurrence.id FROM class_sessions occurrence
      JOIN class_schedules schedule ON schedule.id=occurrence."classScheduleId" AND schedule."organizationId"=occurrence."organizationId"
      WHERE occurrence."organizationId"=${organizationId} AND occurrence."deletedAt" IS NULL AND occurrence.status='SCHEDULED'
        AND occurrence."startsAt">=${now} AND occurrence."endsAt">occurrence."startsAt"
        AND schedule."deletedAt" IS NULL AND schedule.status IN ('SCHEDULED','ONGOING')
        ${
          selection.scheduleId
            ? Prisma.sql`AND schedule.id=${selection.scheduleId}`
            : Prisma.sql`AND (
          (schedule."isPrivate"=false AND schedule."classType"<>'PRIVATE_CLASS') OR EXISTS (
            SELECT 1 FROM enrollments enrollment WHERE enrollment."organizationId"=${organizationId}
              AND enrollment."classScheduleId"=schedule.id AND enrollment."customerProfileId" IN (${Prisma.join(participantIds)})
              AND enrollment."deletedAt" IS NULL AND enrollment.status IN ('ACTIVE','BOOKED','WAITLISTED','ATTENDED')
              AND (enrollment."classSessionId" IS NULL OR enrollment."classSessionId"=occurrence.id)
          ))`
        }
        ${selection.cursor ? Prisma.sql`AND (occurrence."startsAt",occurrence.id)>(${selection.cursor.startsAt},${selection.cursor.id})` : Prisma.empty}
      ORDER BY occurrence."startsAt",occurrence.id LIMIT ${selection.limit + 1}
    `);
    if (!eligible.length) return [];
    const sessions = await tx.classSession.findMany({
      where: {
        organizationId,
        id: { in: eligible.map((item) => item.id) },
        deletedAt: null,
        status: "SCHEDULED",
      },
      include: {
        _count: {
          select: {
            enrollments: {
              where: {
                organizationId,
                status: { in: [...CAPACITY_CONSUMING_BOOKING_STATES] },
                deletedAt: null,
              },
            },
            checkoutSessions: {
              where: {
                organizationId,
                status: "HELD",
                holdExpiresAt: { gt: now },
              },
            },
          },
        },
        enrollments: {
          where: {
            organizationId,
            customerProfileId: { in: participantIds },
            status: { in: ["ACTIVE", "BOOKED", "WAITLISTED", "ATTENDED"] },
            deletedAt: null,
          },
          select: { id: true },
          take: 1,
        },
      },
    });
    const schedules = await tx.classSchedule.findMany({
      where: {
        organizationId,
        id: {
          in: [...new Set(sessions.map((session) => session.classScheduleId))],
        },
        deletedAt: null,
        status: { in: ["SCHEDULED", "ONGOING"] },
      },
    });
    const scheduleMap = new Map(
      schedules.map((schedule) => [schedule.id, schedule]),
    );
    const roomIds = [
      ...new Set([
        ...schedules.flatMap((schedule) =>
          schedule.roomId ? [schedule.roomId] : [],
        ),
        ...sessions.flatMap((session) =>
          session.overrideRoomId ? [session.overrideRoomId] : [],
        ),
      ]),
    ];
    const instructorIds = [
      ...new Set([
        ...schedules.flatMap((schedule) =>
          schedule.instructorProfileId ? [schedule.instructorProfileId] : [],
        ),
        ...sessions.flatMap((session) =>
          session.overrideInstructorProfileId
            ? [session.overrideInstructorProfileId]
            : [],
        ),
      ]),
    ];
    const [rooms, instructors] = await Promise.all([
      tx.room.findMany({
        where: {
          organizationId,
          id: { in: roomIds },
          status: "ACTIVE",
          deletedAt: null,
        },
        select: { id: true, name: true, capacity: true, locationId: true },
      }),
      tx.instructorProfile.findMany({
        where: {
          organizationId,
          id: { in: instructorIds },
          status: "ACTIVE",
          deletedAt: null,
        },
        select: {
          id: true,
          fullName: true,
          specialties: true,
          staffProfile: {
            select: {
              organizationId: true,
              fullName: true,
              avatarUrl: true,
              status: true,
              deletedAt: true,
            },
          },
        },
      }),
    ]);
    const locations = await tx.location.findMany({
      where: {
        organizationId,
        id: {
          in: [
            ...new Set([
              ...rooms.map((room) => room.locationId),
              ...schedules.flatMap((schedule) =>
                schedule.locationId ? [schedule.locationId] : [],
              ),
            ]),
          ],
        },
        status: "ACTIVE",
        deletedAt: null,
      },
      select: { id: true, name: true, address: true },
    });
    const roomMap = new Map(rooms.map((room) => [room.id, room])),
      locationMap = new Map(
        locations.map((location) => [location.id, location]),
      ),
      instructorMap = new Map(
        instructors.map((instructor) => [instructor.id, instructor]),
      );
    return sessions.flatMap((session) => {
      const schedule = scheduleMap.get(session.classScheduleId);
      if (!schedule) return [];
      const room = roomMap.get(session.overrideRoomId ?? schedule.roomId ?? "");
      const location = locationMap.get(
        session.overrideRoomId
          ? (room?.locationId ?? "")
          : (room?.locationId ?? schedule.locationId ?? ""),
      );
      const instructor = instructorMap.get(
        session.overrideInstructorProfileId ??
          schedule.instructorProfileId ??
          "",
      );
      const teacher =
        instructor &&
        (!instructor.staffProfile ||
          (instructor.staffProfile.organizationId === organizationId &&
            instructor.staffProfile.status === "ACTIVE" &&
            instructor.staffProfile.deletedAt === null))
          ? {
              id: instructor.id,
              fullName:
                instructor.staffProfile?.fullName ?? instructor.fullName,
              avatarUrl: instructor.staffProfile?.avatarUrl ?? null,
              specialties: instructor.specialties,
            }
          : null;
      const occupied =
        session._count.enrollments + session._count.checkoutSessions;
      const price =
        schedule.enrollmentFeeAmount === null
          ? null
          : Number(schedule.enrollmentFeeAmount);
      const lower = schedule.name.toLowerCase();
      return [
        {
          id: schedule.id,
          classSessionId: session.id,
          name: schedule.name,
          description: schedule.description,
          startAt: session.startsAt.toISOString(),
          endAt: session.endsAt.toISOString(),
          maxCapacity: schedule.maxCapacity,
          classType: schedule.classType,
          isPrivate: schedule.isPrivate,
          enableWaitlist: schedule.enableWaitlist,
          bookedCount: session._count.enrollments,
          availableSpots:
            schedule.maxCapacity === null
              ? null
              : Math.max(0, schedule.maxCapacity - occupied),
          isWaitlist:
            schedule.maxCapacity !== null && occupied >= schedule.maxCapacity,
          bookedByMe: session.enrollments.length > 0,
          price:
            price !== null && Number.isFinite(price) && price >= 0
              ? price
              : null,
          currency: schedule.enrollmentFeeCurrency ?? studio.currency,
          timezone: studio.timezone,
          discipline: lower.includes("reformer")
            ? "reformer"
            : /yoga|vinyasa|yin/.test(lower)
              ? "yoga"
              : /mat|pilates/.test(lower)
                ? "mat_pilates"
                : "general",
          teacher,
          location: schedule.manuallySendLocation ? null : (location ?? null),
          room:
            schedule.manuallySendLocation || !room
              ? null
              : { id: room.id, name: room.name, capacity: room.capacity },
          locationProvidedAfterBooking: schedule.manuallySendLocation,
          studio: {
            id: studio.id,
            name: studio.name,
            slug: studio.slug,
            logo: studio.logo,
          },
          studioName: studio.name,
          studioSlug: studio.slug,
          studioLogo: studio.logo,
        },
      ];
    });
  });
}

export async function customerClassCatalog(
  userId: string,
  selection: Selection,
) {
  if (
    !(await platformPrisma.user.findFirst({
      where: { id: userId, disabledAt: null },
      select: { id: true },
    }))
  )
    throw new CustomerCatalogError("Unauthorized", 401, "UNAUTHORIZED");
  // Platform discovery returns only studio IDs granted by persisted portal access.
  const access = await platformPrisma.customerPortalAccess.findMany({
    where: {
      userId,
      status: "ACTIVE",
      deletedAt: null,
      customerProfile: {
        status: "ACTIVE",
        deletedAt: null,
        organization: { deletedAt: null },
      },
    },
    select: { organizationId: true },
  });
  const ids = [...new Set(access.map((item) => item.organizationId))].sort();
  if (selection.organizationId && !ids.includes(selection.organizationId))
    throw new CustomerCatalogError(
      "Studio access is not active",
      403,
      "STUDIO_ACCESS_DENIED",
    );
  const now = new Date();
  const all: Awaited<ReturnType<typeof studioClasses>> = [];
  for (const id of selection.organizationId ? [selection.organizationId] : ids)
    all.push(...(await studioClasses(userId, id, selection, now)));
  all.sort(
    (a, b) =>
      a.startAt.localeCompare(b.startAt) ||
      (a.classSessionId < b.classSessionId
        ? -1
        : a.classSessionId > b.classSessionId
          ? 1
          : 0),
  );
  const classes = all.slice(0, selection.limit),
    last = classes.at(-1);
  const nextCursor =
    all.length > selection.limit && last
      ? Buffer.from(
          JSON.stringify({ startsAt: last.startAt, id: last.classSessionId }),
        ).toString("base64url")
      : null;
  return { success: true, classes, nextCursor };
}
