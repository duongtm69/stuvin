import {appointmentBookingFeaturesEnabled} from '@stuvin/location/appointment-catalog-contract';
import {appointmentBookingBoardsWithinTransaction} from '@stuvin/location/appointment-board-configuration';
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import {setAppointmentCatalogActor} from '@stuvin/location/appointment-quote';
import { auth } from "@stuvin/auth";
import { platformPrisma, withTenantContext } from "@stuvin/db";
import {
  CustomerCatalogError,
  catalogResponse,
} from "@/lib/customer-class-catalog";

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) return catalogResponse({ error: "Unauthorized" }, 401);
    const selectors = [
      ...req.nextUrl.searchParams.getAll("organizationId"),
      ...["x-org-id", "x-organization-id", "x-tenant-id"]
        .map((name) => req.headers.get(name))
        .filter((value): value is string => value !== null),
    ];
    if (
      selectors.some((value) => !value.trim() || value.length > 200) ||
      new Set(selectors).size > 1
    )
      return catalogResponse({ error: "Invalid studio selection" }, 400);
    const user = await platformPrisma.user.findFirst({
      where: { id: session.user.id, disabledAt: null },
      select: { id: true },
    });
    if (!user) return catalogResponse({ error: "Unauthorized" }, 401);
    const accesses = await platformPrisma.customerPortalAccess.findMany({
      where: {
        userId: user.id,
        status: "ACTIVE",
        deletedAt: null,
        customerProfile: { status: "ACTIVE", deletedAt: null },
      },
      select: { organizationId: true },
    });
    const allowed = new Set(accesses.map((row) => row.organizationId));
    const selected = selectors[0];
    if (selected && !allowed.has(selected))
      return catalogResponse(
        {
          error: "Customer portal access is not active",
          code: "STUDIO_ACCESS_DENIED",
        },
        403,
      );
    const catalogs = await Promise.all(
      (selected ? [selected] : [...allowed]).map((organizationId) =>
        withTenantContext(organizationId, async (tx) => {
          const authority={organizationId,userId:user.id,sessionId:session.session.id,actorKind:'PORTAL' as const};
          await setAppointmentCatalogActor(tx,authority,'appointment.read','HISTORY');
          await tx.$queryRaw`SELECT id FROM users WHERE id=${user.id} FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM customer_portal_accesses WHERE "organizationId"=${organizationId} AND "userId"=${user.id} FOR SHARE`;
          const [studio, access, activeUser] = await Promise.all([
            tx.organization.findFirst({
              where: { id: organizationId, deletedAt: null },
              select: {
                id: true,
                name: true,
                slug: true,
                logo: true,
                currency: true,
                timezone: true,
              },
            }),
            tx.customerPortalAccess.findFirst({
              where: {
                organizationId,
                userId: user.id,
                status: "ACTIVE",
                deletedAt: null,
                customerProfile: { status: "ACTIVE", deletedAt: null },
              },
            }),
            tx.user.findFirst({
              where: { id: user.id, disabledAt: null },
              select: { id: true },
            }),
          ]);
          if (!studio || !access || !activeUser)
            throw new CustomerCatalogError(
              "Customer portal access is not active",
              403,
              "PORTAL_ACCESS_DENIED",
            );
          const [subscription]=await tx.$queryRaw<Array<{status:string}>>`SELECT status::text status FROM platform_subscriptions WHERE "organizationId"=${organizationId} FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM feature_flags WHERE "organizationId"=${organizationId} AND key IN ('feature_customer_portal_enabled','feature_appointments_enabled') ORDER BY id FOR SHARE`;
          const flags=await tx.featureFlag.findMany({where:{organizationId,key:{in:['feature_customer_portal_enabled','feature_appointments_enabled']}},select:{key:true,enabled:true}});
          if (!appointmentBookingFeaturesEnabled(flags,'PORTAL',subscription?.status))
            return { studio, boards: [], services: [], teachers: [], locations: [] };
          await setAppointmentCatalogActor(tx,authority);
          const now = new Date();
          const [offerings, instructors, locations,profiles,addons,links] = await Promise.all([
            tx.offering.findMany({
              where: {
                organizationId,
                type: "SERVICE",
                featuredAtCheckout:true,
                status: "ACTIVE",
                deletedAt: null,
              },
              include: {
                prices: {
                  where: {
                    organizationId,
                    status: "ACTIVE",
                    deletedAt: null,
                    effectiveFrom: { lte: now },
                    OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
                  },
                },
                locationAvailabilities: {
                  where: { organizationId },
                  select: { locationId: true },
                },
              },
              orderBy: { id: "asc" },
            }),
            tx.instructorProfile.findMany({
              where: { organizationId, status: "ACTIVE", deletedAt: null },
              include: {
                staffProfile: {
                  include: { user: { select: { disabledAt: true } } },
                },
                user: { select: { disabledAt: true } },
              },
              orderBy: { id: "asc" },
            }),
            tx.location.findMany({
              where: { organizationId, status: "ACTIVE", deletedAt: null },
              include: {
                rooms: {
                  where: { organizationId, status: "ACTIVE", deletedAt: null },
                  select: { id: true, name: true, capacity: true },
                },
              },
              orderBy: { id: "asc" },
            }),
            tx.appointmentServiceProfile.findMany({where:{organizationId,status:'ACTIVE'}}),
            tx.appointmentCatalogAddon.findMany({where:{organizationId,status:'ACTIVE'}}),
            tx.appointmentServiceAddon.findMany({where:{organizationId,enabled:true}}),
          ]);
          const boards=await appointmentBookingBoardsWithinTransaction(tx,authority);
          return {
            studio,
            boards,
            services: offerings.map((offering) => {
              const profile=profiles.find(row=>row.offeringId===offering.id);
              const price =
                offering.prices.length === 1 ? offering.prices[0] : undefined;
              const valid =
                price &&
                price.amount.isFinite() &&
                !price.amount.isNegative() &&
                /^[A-Z]{3}$/.test(price.currency);
              return {
                id: offering.id,
                organizationId,
                studioName: studio.name,
                name: offering.name,
                description: offering.description,
                profileId:profile?.id??null,
                durationMinutes:profile?.durationMinutes??null,
                priceAmount:valid?price.amount.toFixed(4):null,
                currency:valid?price.currency:null,
                configurationRequired:!profile,
                bookable:Boolean(valid&&profile&&boards.some(board=>board.serviceIds.includes(offering.id))),
                addons:profile?links.filter(row=>row.serviceId===profile.id).flatMap(link=>{const addon=addons.find(row=>row.id===link.addonId);return addon?[{id:addon.id,name:addon.name,amount:addon.amount.toFixed(4),currency:addon.currency,durationMinutes:addon.durationMinutes,maxQuantity:link.maxQuantity}]:[]}):[],
                timezone: studio.timezone,
                isAllLocations: offering.isAllLocations,
                locationIds: offering.locationAvailabilities.map(
                  (row) => row.locationId,
                ),
              };
            }),
            teachers: instructors
              .filter(
                (row) =>
                  (!row.staffProfile ||
                    (row.staffProfile.organizationId === organizationId &&
                      row.staffProfile.status === "ACTIVE" &&
                      !row.staffProfile.deletedAt &&
                      (!row.staffProfile.user ||
                        !row.staffProfile.user.disabledAt))) &&
                  (!row.user || !row.user.disabledAt),
              )
              .map((row) => ({
                id: row.id,
                organizationId,
                studioName: studio.name,
                fullName: row.staffProfile?.fullName ?? row.fullName,
                avatarUrl: row.staffProfile?.avatarUrl ?? null,
                specialties: row.specialties,
                bio: row.bio,
              })),
            locations: locations.map((row) => ({
              id: row.id,
              organizationId,
              studioName: studio.name,
              name: row.name,
              address: row.address,
              rooms: row.rooms,
            })),
          };
        }),
      ),
    );
    return catalogResponse({
      success: true,
      studios: catalogs.map((item) => item.studio),
      boards: catalogs.flatMap((item) => item.boards),
      services: catalogs.flatMap((item) => item.services),
      teachers: catalogs.flatMap((item) => item.teachers),
      locations: catalogs.flatMap((item) => item.locations),
    });
  } catch (error) {
    if (error instanceof CustomerCatalogError)
      return catalogResponse(
        { error: error.message, code: error.code },
        error.status,
      );
    console.error(
      "[appointment-catalog]",
      error instanceof Error ? error.name : "Unknown error",
    );
    return catalogResponse(
      { error: "Unable to load appointment catalog" },
      500,
    );
  }
}
