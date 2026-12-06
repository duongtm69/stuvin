/**
 * apps/web/app/api/customer/classes/sessions/[sessionId]/spots/route.ts
 *
 * Customer Session Spots API — STUVIN Parity (Interactive Spot Layout)
 * Returns room spot layout, taken spots (PII-masked), and available spots.
 */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { platformPrisma as prisma, withTenantContext } from "@stuvin/db";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
): Promise<Response> {
  try {
    const { sessionId } = await params;
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const orgId =
      searchParams.get("organizationId") ||
      req.headers.get("x-tenant-id") ||
      req.headers.get("x-organization-id");

    const sessionRecord = await prisma.classSession.findUnique({
      where: { id: sessionId },
      select: {
        organizationId: true,
        overrideRoomId: true,
        classScheduleId: true,
      },
    });

    if (!sessionRecord) {
      return Response.json(
        { error: "Session not found", code: "SESSION_NOT_FOUND" },
        { status: 404 },
      );
    }

    const targetOrgId = orgId || sessionRecord.organizationId;
    if (targetOrgId !== sessionRecord.organizationId) {
      return Response.json(
        { error: "Organization mismatch", code: "STUDIO_ACCESS_DENIED" },
        { status: 403 },
      );
    }

    // Verify user is a customer profile in this organization
    const customerProfile = await prisma.customerProfile.findFirst({
      where: {
        userId: session.user.id,
        organizationId: targetOrgId,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: { id: true },
    });

    if (!customerProfile) {
      return Response.json(
        { error: "Customer profile not found in studio", code: "STUDIO_ACCESS_DENIED" },
        { status: 403 },
      );
    }

    return await withTenantContext(targetOrgId, async (tx) => {
      const classSchedule = await tx.classSchedule.findUnique({
        where: { id: sessionRecord.classScheduleId },
        select: {
          id: true,
          name: true,
          roomId: true,
        },
      });

      const effectiveRoomId =
        sessionRecord.overrideRoomId || classSchedule?.roomId;

      if (!effectiveRoomId) {
        return Response.json({
          hasLayout: false,
          roomId: null,
          layout: null,
          spots: [],
          takenSpotIds: [],
          availableSpots: [],
          totalSpots: 0,
          takenCount: 0,
          availableCount: 0,
        });
      }

      const layout = await tx.spotLayout.findFirst({
        where: {
          organizationId: targetOrgId,
          roomId: effectiveRoomId,
          status: "ACTIVE",
          deletedAt: null,
        },
        include: {
          spots: {
            where: { deletedAt: null },
            orderBy: { ordering: "asc" },
          },
        },
        orderBy: { version: "desc" },
      });

      if (!layout) {
        return Response.json({
          hasLayout: false,
          roomId: effectiveRoomId,
          layout: null,
          spots: [],
          takenSpotIds: [],
          availableSpots: [],
          totalSpots: 0,
          takenCount: 0,
          availableCount: 0,
        });
      }

      // Fetch active enrollments for this session
      const enrollments = await tx.enrollment.findMany({
        where: {
          organizationId: targetOrgId,
          classSessionId: sessionId,
          status: { in: ["ACTIVE", "BOOKED"] },
          deletedAt: null,
        },
        select: {
          id: true,
          notes: true,
          customerProfileId: true,
        },
      });

      const takenSpotIds = new Set<string>();
      let myReservedSpotId: string | null = null;

      for (const enr of enrollments) {
        if (enr.notes) {
          try {
            const parsed = JSON.parse(enr.notes);
            const spotId = parsed?.spotId || parsed?.spot?.id;
            if (spotId) {
              takenSpotIds.add(spotId);
              if (enr.customerProfileId === customerProfile.id) {
                myReservedSpotId = spotId;
              }
            }
          } catch {
            // Notes not JSON
          }
        }
      }

      const spots = layout.spots.map((s) => {
        const isTaken = takenSpotIds.has(s.id);
        const isMine = s.id === myReservedSpotId;
        return {
          id: s.id,
          label: s.label,
          x: s.x,
          y: s.y,
          ordering: s.ordering,
          status: s.status,
          isTaken,
          isMine,
          isAvailable: !isTaken && s.status === "ACTIVE",
        };
      });

      const availableSpots = spots.filter((s) => s.isAvailable);

      return Response.json(
        {
          hasLayout: true,
          roomId: effectiveRoomId,
          layout: {
            id: layout.id,
            name: layout.name,
          },
          spots,
          myReservedSpotId,
          takenSpotIds: Array.from(takenSpotIds),
          availableSpots,
          totalSpots: spots.length,
          takenCount: takenSpotIds.size,
          availableCount: availableSpots.length,
        },
        {
          headers: { "Cache-Control": "private, no-store" },
        },
      );
    });
  } catch (err) {
    console.error("[CustomerSessionSpotsAPI] Error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
