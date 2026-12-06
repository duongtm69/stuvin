/**
 * apps/web/app/api/customer/spotfiller/route.ts
 *
 * Real-Time Spotfiller Customer Offers API — STUVIN Parity
 * Returns active, unexpired Spotfiller last-minute promotion offers for the customer.
 */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { platformPrisma as prisma } from "@stuvin/db";

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const orgId =
      searchParams.get("organizationId") ||
      req.headers.get("x-tenant-id") ||
      req.headers.get("x-organization-id");

    const customerProfiles = await prisma.customerProfile.findMany({
      where: {
        userId: session.user.id,
        status: "ACTIVE",
        deletedAt: null,
        ...(orgId ? { organizationId: orgId } : {}),
      },
      select: { id: true, organizationId: true },
    });

    if (!customerProfiles.length) {
      return Response.json({ offers: [] });
    }

    const profileIds = customerProfiles.map((p) => p.id);
    const now = new Date();

    const notifications = await prisma.notification.findMany({
      where: {
        recipientCustomerProfileId: { in: profileIds },
        type: "SPOTFILLER_OFFER",
        deletedAt: null,
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    const activeOffers: Array<{
      id: string;
      title: string;
      body: string;
      organizationId: string;
      classSessionId: string;
      className: string;
      instructorName: string;
      locationName: string;
      startsAt: string;
      endsAt: string;
      discountCode: string;
      discountPercent: number;
      availableSlots: number;
      capacity: number;
      hoursUntilStart: number;
      isClaimed: boolean;
    }> = [];

    for (const notif of notifications) {
      const data = (notif.data as Record<string, any>) || {};
      if (data.claimed === true) continue;

      const classSessionId = data.classSessionId || notif.sourceEventId;
      if (!classSessionId) continue;

      const classSession = await prisma.classSession.findUnique({
        where: { id: classSessionId, deletedAt: null },
      });

      if (
        !classSession ||
        classSession.status !== "SCHEDULED" ||
        classSession.startsAt <= now
      ) {
        continue;
      }

      const schedule = await prisma.classSchedule.findUnique({
        where: { id: classSession.classScheduleId },
        include: {
          instructorProfile: { select: { fullName: true } },
          location: { select: { name: true } },
        },
      });

      if (!schedule) continue;

      const capacity = schedule.maxCapacity || 20;

      const bookedCount = await prisma.enrollment.count({
        where: {
          organizationId: notif.organizationId,
          classSessionId: classSession.id,
          status: { in: ["ACTIVE", "BOOKED"] },
          deletedAt: null,
        },
      });

      const availableSlots = Math.max(0, capacity - bookedCount);
      if (availableSlots <= 0) continue;

      const hoursUntilStart = Math.max(
        0,
        Number(
          ((classSession.startsAt.getTime() - now.getTime()) / 3_600_000).toFixed(1),
        ),
      );

      activeOffers.push({
        id: notif.id,
        title: notif.title,
        body: notif.body,
        organizationId: notif.organizationId,
        classSessionId: classSession.id,
        className: schedule.name,
        instructorName: schedule.instructorProfile?.fullName || "Giáo viên",
        locationName: schedule.location?.name || "Studio",
        startsAt: classSession.startsAt.toISOString(),
        endsAt: classSession.endsAt.toISOString(),
        discountCode: data.discountCode || "SPOTFILLER",
        discountPercent: Number(data.discountPercent) || 20,
        availableSlots,
        capacity,
        hoursUntilStart,
        isClaimed: false,
      });
    }

    return Response.json(
      {
        success: true,
        offers: activeOffers,
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (err) {
    console.error("[CustomerSpotfillerAPI] Error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
