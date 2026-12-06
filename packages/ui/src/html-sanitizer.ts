import { defaultTreeAdapter, parseFragment, serialize, type DefaultTreeAdapterMap } from 'parse5'
import sanitizeHtml from 'sanitize-html'

const discardedContent = new Set(['script', 'style', 'textarea', 'option', 'xmp', 'noscript', 'noembed', 'noframes', 'template'])
const MAX_DEPTH = 256, MAX_NODES = 50000, MAX_PARSER_STEPS = 1000000
class HtmlDisplayBudgetExceeded extends Error {}
const escapedSource = (source: string) => source.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function boundedFragment(source: string) {
  const depths = new WeakMap<DefaultTreeAdapterMap['node'], number>()
  let nodes = 0, steps = 0
  const attach = (parent: DefaultTreeAdapterMap['parentNode'], child: DefaultTreeAdapterMap['childNode']) => {
    const depth = (depths.get(parent) ?? 0) + 1
    if (depth > MAX_DEPTH || ++nodes > MAX_NODES) throw new HtmlDisplayBudgetExceeded()
    depths.set(child, depth)
  }
  const adapter: typeof defaultTreeAdapter = {
    ...defaultTreeAdapter,
    appendChild(parent, child) { attach(parent, child); defaultTreeAdapter.appendChild(parent, child) },
    insertBefore(parent, child, reference) { attach(parent, child); defaultTreeAdapter.insertBefore(parent, child, reference) },
    getTagName(element) {
      if (++steps > MAX_PARSER_STEPS) throw new HtmlDisplayBudgetExceeded()
      return defaultTreeAdapter.getTagName(element)
    },
  }
  return parseFragment(source, { scriptingEnabled: true, treeAdapter: adapter })
}

/** Keep browser-inert content from becoming visible when a later sanitizer removes its container. */
export function sanitizeDisplayHtml(rawHtml: string, options: sanitizeHtml.IOptions): string {
  if (!rawHtml || typeof rawHtml !== 'string') return ''
  let fragment: DefaultTreeAdapterMap['documentFragment']
  try { fragment = boundedFragment(rawHtml) }
  catch (error) {
    if (!(error instanceof HtmlDisplayBudgetExceeded)) throw error
    // Exceptional input stays readable as literal source; it never becomes executable markup.
    return escapedSource(rawHtml)
  }
  const pending: Array<{ node: DefaultTreeAdapterMap['parentNode']; depth: number }> = [{ node: fragment, depth: 0 }]
  while (pending.length) {
    const { node: parent, depth } = pending.pop()!
    // Reparenting during HTML tree repair can change depths after the adapter checked an attachment.
    if (depth > MAX_DEPTH) return escapedSource(rawHtml)
    parent.childNodes = parent.childNodes.filter(child => {
      if ('tagName' in child) {
        if (discardedContent.has(child.tagName)) return false
        // Allowed remote embeds use src; fallback markup must stay inert.
        if (child.tagName === 'iframe') child.childNodes = []
        else pending.push({ node: child, depth: depth + 1 })
      }
      return true
    })
  }
  return sanitizeHtml(serialize(fragment), options)
}
