import { describe, it, expect } from 'vitest'
import { sanitizeHtmlContent } from '../lib/inbox-html'

// Old flawed regex implementation for comparison / proof
function legacyRegexSanitizeHtml(content: string, isHtml: boolean = false): string {
  if (!content) return ''
  if (!isHtml) {
    return content
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
      .replace(/\n/g, '<br />')
  }
  return content
    .replace(/<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|svg|math)[^>]*>/gi, '')
    .replace(/\s+on[a-zA-Z0-9_-]+\s*=\s*(["'][^"']*["']|[^\s>]+)/gi, '')
    .replace(/href\s*=\s*['"]?\s*(?:javascript|vbscript|data):[^'">]*/gi, 'href="#"')
    .replace(/src\s*=\s*['"]?\s*(?:javascript|vbscript):[^'">]*/gi, 'src=""')
}

describe('MSG-R1-003: HTML Sanitization Hardening in Studio Inbox', () => {
  it('proves legacy regex sanitizer is vulnerable to whitespace evasion before event handlers', () => {
    // HTML5 allows '/' instead of space before attribute name.
    // The regex requires '\s+on...', so '<a/onmouseover=alert(1)>' completely bypasses it!
    const evasion = '<a/onmouseover="alert(1)">hover me</a>'
    const regexResult = legacyRegexSanitizeHtml(evasion, true)
    expect(regexResult).toContain('onmouseover')

    // Secure sanitizer strips it completely
    const secureResult = sanitizeHtmlContent(evasion, true)
    expect(secureResult).not.toContain('onmouseover')
    expect(secureResult).not.toContain('alert(1)')
  })

  it('neutralizes event handlers and javascript: URLs', () => {
    const malicious = '<a href="javascript:alert(1)" onclick="alert(2)">Click</a><img src="x" onerror="alert(3)">'
    const result = sanitizeHtmlContent(malicious, true)
    expect(result).not.toContain('javascript:')
    expect(result).not.toContain('onclick')
    expect(result).not.toContain('onerror')
    expect(result).not.toContain('alert')
  })

  it('preserves valid email HTML formatting', () => {
    const formattedEmail = '<p>Kính gửi quý khách,<br />Lớp học <strong>Yoga</strong> của bạn bắt đầu lúc <em>08:00</em>.</p>'
    const result = sanitizeHtmlContent(formattedEmail, true)
    expect(result).toBe(formattedEmail)
  })

  it('properly escapes plain text when isHtml is false', () => {
    const plainText = 'Line 1: <alert>\nLine 2: & "quoted"'
    const result = sanitizeHtmlContent(plainText, false)
    expect(result).toBe('Line 1: &lt;alert&gt;<br />Line 2: &amp; &quot;quoted&quot;')
  })
})
