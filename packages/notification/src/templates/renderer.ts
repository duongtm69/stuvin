/**
 * renderer.ts — Mustache {{variable}} interpolation engine
 *
 * Rules (Mandated):
 * 1. Simple Mustache interpolation only: {{variable}}
 * 2. NO eval / arbitrary JS / complex logic
 * 3. HTML entity escaping when rendering HTML email templates
 * 4. Fails fast if required variable referenced in template is missing from payload
 */

export class MissingTemplateVariableError extends Error {
  constructor(variableName: string, templateKey: string) {
    super(`Missing required template variable "{{${variableName}}}" for template "${templateKey}"`)
    this.name = 'MissingTemplateVariableError'
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * renderTemplate — interpolates {{variable}} in template string.
 *
 * @param templateBody - Template containing {{variable}} placeholders
 * @param variables - Object containing key-value pairs
 * @param templateKey - Identifier for error context
 * @param isHtml - Whether to HTML-escape string variables (default: true)
 */
export function renderTemplate(
  templateBody: string,
  variables: Record<string, unknown>,
  templateKey = 'template',
  isHtml = true,
): string {
  // Match {{variableName}}
  const VARIABLE_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g

  return templateBody.replace(VARIABLE_REGEX, (_, varName: string) => {
    const value = variables[varName]

    if (value === undefined || value === null) {
      throw new MissingTemplateVariableError(varName, templateKey)
    }

    const strValue = String(value)
    return isHtml ? escapeHtml(strValue) : strValue
  })
}
