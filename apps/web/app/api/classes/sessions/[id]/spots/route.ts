/**
 * apps/web/app/api/classes/sessions/[id]/spots/route.ts
 *
 * Studio Session Spots API — STUVIN Parity (Interactive Spot Layout)
 * Returns room spot layout, taken spots, and real-time spot availability.
 */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth, requirePermission } from "@stuvin/auth";
import { withTenantContext } from "@stuvin/db";
import { requireTenant } from "@/lib/tenant";
import { handleApiError } from "@/lib/api-response";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: sessionId } = await params;
    const webCtx = await requireTenant();
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    await requirePermission(
      session.user.id,
      webCtx.organizationId,
      "class.read",
    );

    return await withTenantContext(webCtx.organizationId, async (tx) => {
      const classSession = await tx.classSession.findFirst({
        where: {
          id: sessionId,
          organizationId: webCtx.organizationId,
          deletedAt: null,
        },
      });

      if (!classSession) {
        return Response.json(
          { error: "Session not found", code: "SESSION_NOT_FOUND" },
          { status: 404 },
        );
      }

      const classSchedule = await tx.classSchedule.findUnique({
        where: { id: classSession.classScheduleId },
        select: {
          id: true,
          name: true,
          roomId: true,
          maxCapacity: true,
        },
      });

      const effectiveRoomId =
        classSession.overrideRoomId || classSchedule?.roomId;

      if (!effectiveRoomId) {
        return Response.json({
          hasLayout: false,
          roomId: null,
          layout: null,
          spots: [],
          takenSpots: [],
          availableSpots: [],
          totalSpots: 0,
          takenCount: 0,
          availableCount: 0,
        });
      }

      const layout = await tx.spotLayout.findFirst({
        where: {
          organizationId: webCtx.organizationId,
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
          takenSpots: [],
          availableSpots: [],
          totalSpots: 0,
          takenCount: 0,
          availableCount: 0,
        });
      }

      // Fetch active enrollments for this session
      const enrollments = await tx.enrollment.findMany({
        where: {
          organizationId: webCtx.organizationId,
          classSessionId: sessionId,
          status: { in: ["ACTIVE", "BOOKED"] },
          deletedAt: null,
        },
        select: {
          id: true,
          notes: true,
          customerProfile: {
            select: {
              id: true,
              fullName: true,
              email: true,
              avatarUrl: true,
            },
          },
        },
      });

      const takenSpotMap = new Map<
        string,
        {
          enrollmentId: string;
          customerName: string;
          spotLabel: string;
        }
      >();

      for (const enr of enrollments) {
        if (enr.notes) {
          try {
            const parsed = JSON.parse(enr.notes);
            const spotId = parsed?.spotId || parsed?.spot?.id;
            const spotLabel = parsed?.spotLabel || parsed?.spot?.label || "";
            if (spotId) {
              takenSpotMap.set(spotId, {
                enrollmentId: enr.id,
                customerName: enr.customerProfile?.fullName || "Học viên",
                spotLabel,
              });
            }
          } catch {
            // Notes is plain text or not spot JSON
          }
        }
      }

      const allSpots = layout.spots.map((s) => ({
        id: s.id,
        label: s.label,
        x: s.x,
        y: s.y,
        ordering: s.ordering,
        status: s.status,
        isTaken: takenSpotMap.has(s.id),
        occupant: takenSpotMap.get(s.id) || null,
      }));

      const takenSpots = allSpots.filter((s) => s.isTaken);
      const availableSpots = allSpots.filter(
        (s) => !s.isTaken && s.status === "ACTIVE",
      );

      return Response.json({
        hasLayout: true,
        roomId: effectiveRoomId,
        layout: {
          id: layout.id,
          name: layout.name,
          version: layout.version,
        },
        spots: allSpots,
        takenSpots,
        availableSpots,
        totalSpots: allSpots.length,
        takenCount: takenSpots.length,
        availableCount: availableSpots.length,
      });
    });
  } catch (err) {
    return handleApiError(err);
  }
}
