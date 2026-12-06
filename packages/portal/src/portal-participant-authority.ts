import type { Prisma } from "@stuvin/db";
import { PortalAccessService } from "./portal-access.service";
import { PortalAccessDeniedError, type TenantContext } from "./types";

/** Resolve only explicitly granted profiles, then lock and recheck participant authority. */
export async function resolveParticipantAuthority(
  tx: Prisma.TransactionClient,
  ctx: TenantContext,
  participant: string,
  selectedProfile?: string,
  access = new PortalAccessService(),
) {
  const grants = await tx.customerPortalAccess.findMany({
    where: {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      status: "ACTIVE",
      deletedAt: null,
      ...(selectedProfile ? { customerProfileId: selectedProfile } : {}),
      customerProfile: {
        organizationId: ctx.organizationId,
        status: "ACTIVE",
        deletedAt: null,
      },
    },
    select: { customerProfileId: true },
    orderBy: { customerProfileId: "asc" },
  });
  const ids = grants.map((grant) => grant.customerProfileId),
    now = new Date();
  const relation = ids.includes(participant)
    ? null
    : await tx.customerRelationship.findFirst({
        where: {
          organizationId: ctx.organizationId,
          customerId: { in: ids },
          relatedCustomerId: participant,
          relationshipType: { in: ["PARENT", "GUARDIAN"] },
          status: "ACTIVE",
          deletedAt: null,
          effectiveDate: { lte: now },
          OR: [{ endDate: null }, { endDate: { gt: now } }],
        },
        orderBy: { customerId: "asc" },
        select: { customerId: true },
      });
  const base = ids.includes(participant) ? participant : relation?.customerId;
  if (!base)
    throw new PortalAccessDeniedError("Bạn không có quyền hủy ca lớp này");
  await access.assertDependentAuthorized(ctx, base, participant, tx);
  return base;
}
