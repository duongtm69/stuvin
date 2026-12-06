import { redirect } from 'next/navigation'

/**
 * /students/[id] is merged into /customers.
 * Redirect to customers list — the customer-drawer can find the profile via search.
 */
export default function StudentDetailPage() {
  redirect('/customers')
}
