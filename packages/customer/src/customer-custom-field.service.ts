import { withTenantContext, type CustomFieldType } from '@stuvin/db'

export interface CreateCustomFieldDefInput {
  organizationId: string
  key: string
  label: string
  fieldType: CustomFieldType
  options?: string[]
  isRequired?: boolean
}

export interface SetCustomFieldValueInput {
  organizationId: string
  customerId: string
  fieldDefinitionId: string
  value: string | number | boolean | Date | string[] | null
}

export class CustomerCustomFieldService {
  /**
   * Create a Custom Field Definition.
   */
  static async createDefinition(input: CreateCustomFieldDefInput) {
    if (!input.organizationId) {
      throw new Error('organizationId is required')
    }
    const key = input.key.trim().toLowerCase().replace(/\s+/g, '_')
    if (!key) {
      throw new Error('Custom Field key is required')
    }

    return withTenantContext(input.organizationId, async (tx) => {
      return tx.customerCustomFieldDefinition.create({
        data: {
          organizationId: input.organizationId,
          key,
          label: input.label.trim(),
          fieldType: input.fieldType,
          options: input.options || [],
          isRequired: !!input.isRequired,
          status: 'ACTIVE',
        },
      })
    })
  }

  /**
   * List Custom Field Definitions for an organization.
   */
  static async listDefinitions(organizationId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerCustomFieldDefinition.findMany({
        where: {
          organizationId,
          status: 'ACTIVE',
        },
        orderBy: { key: 'asc' },
      })
    })
  }

  /**
   * Set or update a Custom Field Value for a customer with type validation.
   */
  static async setFieldValue(input: SetCustomFieldValueInput) {
    const { organizationId, customerId, fieldDefinitionId, value } = input

    return withTenantContext(organizationId, async (tx) => {
      // 1. Verify tenant ownership of customer and definition
      const [customer, definition] = await Promise.all([
        tx.customerProfile.findFirst({ where: { id: customerId, organizationId, deletedAt: null } }),
        tx.customerCustomFieldDefinition.findFirst({ where: { id: fieldDefinitionId, organizationId } }),
      ])

      if (!customer) {
        throw new Error('CustomerProfile not found or access denied')
      }
      if (!definition) {
        throw new Error('CustomFieldDefinition not found or access denied')
      }

      // 2. Format and type-cast value appropriately
      let valueText: string | null = null
      let valueNumber: number | null = null
      let valueBoolean: boolean | null = null
      let valueDate: Date | null = null
      let valueJson: string[] = []

      if (value !== null && value !== undefined) {
        switch (definition.fieldType) {
          case 'TEXT':
            valueText = String(value)
            break
          case 'NUMBER':
            valueNumber = Number(value)
            if (isNaN(valueNumber)) throw new Error(`Invalid numeric value for field ${definition.key}`)
            break
          case 'BOOLEAN':
            valueBoolean = Boolean(value)
            break
          case 'DATE':
            valueDate = new Date(value as string | number | Date)
            if (isNaN(valueDate.getTime())) throw new Error(`Invalid date value for field ${definition.key}`)
            break
          case 'SINGLE_SELECT':
            valueText = String(value)
            if (definition.options.length > 0 && !definition.options.includes(valueText)) {
              throw new Error(`Option "${valueText}" is not valid for field ${definition.key}`)
            }
            break
          case 'MULTI_SELECT':
            valueJson = Array.isArray(value) ? value.map(String) : [String(value)]
            break
        }
      }

      // 3. Upsert value record
      return tx.customerCustomFieldValue.upsert({
        where: {
          organizationId_customerId_fieldDefinitionId: {
            organizationId,
            customerId,
            fieldDefinitionId,
          },
        },
        create: {
          organizationId,
          customerId,
          fieldDefinitionId,
          valueText,
          valueNumber,
          valueBoolean,
          valueDate,
          valueJson,
        },
        update: {
          valueText,
          valueNumber,
          valueBoolean,
          valueDate,
          valueJson,
        },
      })
    })
  }

  /**
   * Get Custom Field Values for a customer.
   */
  static async getFieldValues(organizationId: string, customerId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerCustomFieldValue.findMany({
        where: {
          organizationId,
          customerId,
        },
        include: {
          fieldDefinition: true,
        },
      })
    })
  }
}
