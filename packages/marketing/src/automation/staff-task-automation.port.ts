import { type Prisma, type StaffTask } from '@stuvin/db'
import {
  CrossTenantAssigneeError,
  AutomationIdempotencyConflictError,
  InvalidStepError,
} from './types.ts'

export interface CreateStaffTaskInput {
  organizationId: string
  title: string
  description?: string | undefined
  dueDate?: Date | undefined
  assigneeStaffProfileId?: string | undefined
  sourceJourneyId: string
  sourceEnrollmentId: string
  sourceStepExecutionId: string
  idempotencyKey: string
  payloadHash: string
}

export interface StaffTaskAutomationPort {
  createTask(
    tx: Prisma.TransactionClient,
    input: CreateStaffTaskInput,
  ): Promise<StaffTask>
}

export class DefaultStaffTaskAutomationAdapter implements StaffTaskAutomationPort {
  async createTask(
    tx: Prisma.TransactionClient,
    input: CreateStaffTaskInput,
  ): Promise<StaffTask> {
    if (!input.organizationId) {
      throw new InvalidStepError('Organization ID is required to create a staff task')
    }

    if (!input.title || input.title.trim().length === 0 || input.title.length > 255) {
      throw new InvalidStepError('Staff task title must be between 1 and 255 characters')
    }

    if (input.description && input.description.length > 2000) {
      throw new InvalidStepError('Staff task description cannot exceed 2000 characters')
    }

    // Tenant isolation check for assignee
    if (input.assigneeStaffProfileId) {
      const assignee = await tx.staffProfile.findFirst({
        where: {
          id: input.assigneeStaffProfileId,
          organizationId: input.organizationId,
          deletedAt: null,
        },
      })
      if (!assignee) {
        throw new CrossTenantAssigneeError('Staff profile not found')
      }
    }

    // Check if task already exists for this step execution (idempotency)
    const existingStepExec = await tx.automationStepExecution.findUnique({
      where: { id: input.sourceStepExecutionId },
    })

    if (existingStepExec) {
      if (existingStepExec.payloadHash && existingStepExec.payloadHash !== input.payloadHash) {
        throw new AutomationIdempotencyConflictError(
          'Idempotency conflict: Step was already executed with different payload',
        )
      }

      const existingAttempt = await tx.automationExecutionAttempt.findFirst({
        where: {
          stepExecutionId: input.sourceStepExecutionId,
          status: 'SUCCESS',
        },
        orderBy: { occurredAt: 'desc' },
      })

      if (existingAttempt && existingAttempt.metadata) {
        const meta = existingAttempt.metadata as Record<string, unknown>
        if (meta.taskId && typeof meta.taskId === 'string') {
          const existingTask = await tx.staffTask.findFirst({
            where: { id: meta.taskId, organizationId: input.organizationId, deletedAt: null },
          })
          if (existingTask) {
            return existingTask
          }
        }
      }
    }

    // Create the StaffTask
    const task = await tx.staffTask.create({
      data: {
        organizationId: input.organizationId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        status: 'TODO',
        dueDate: input.dueDate || null,
        assigneeId: input.assigneeStaffProfileId || null,
      },
    })

    return task
  }
}
