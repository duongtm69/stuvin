import { redirect } from 'next/navigation'

interface Props {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export default async function SignUpMemberPage({ searchParams }: Props) {
  const params = await searchParams
  const q = new URLSearchParams()

  for (const [key, val] of Object.entries(params)) {
    if (typeof val === 'string') {
      q.set(key, val)
    } else if (Array.isArray(val)) {
      val.forEach((v) => q.append(key, v))
    }
  }

  const queryStr = q.toString()
  redirect(`/register${queryStr ? `?${queryStr}` : ''}`)
}
