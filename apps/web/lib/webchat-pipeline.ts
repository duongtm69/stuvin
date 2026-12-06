import { withTenantContext } from '@stuvin/db'

export async function hasWebchatLeadStage(organizationId: string): Promise<boolean> {
  const pipeline = await withTenantContext(organizationId, (tx) => tx.leadPipeline.findFirst({
    where: {
      organizationId,
      deletedAt: null,
      stages: { some: { deletedAt: null } },
    },
    select: { id: true },
  }))
  return pipeline !== null
}
