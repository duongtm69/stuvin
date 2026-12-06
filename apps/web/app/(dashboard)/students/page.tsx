import { redirect } from 'next/navigation'

/**
 * /students is merged into /customers.
 * Redirect permanently so any bookmarks still work.
 */
export default function StudentsPage() {
  redirect('/customers')
}
