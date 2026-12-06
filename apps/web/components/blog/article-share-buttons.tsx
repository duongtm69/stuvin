'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { Link as LinkIcon, Check, FacebookLogo, LinkedinLogo, XLogo } from '@phosphor-icons/react'

interface ArticleShareButtonsProps {
  url: string
  title: string
}

export function ArticleShareButtons({ url, title }: ArticleShareButtonsProps) {
  const locale = useLocale()
  const isVi = locale === 'vi'
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const encodedUrl = encodeURIComponent(url)
  const encodedTitle = encodeURIComponent(title)

  return (
    <div className="flex items-center gap-2">
      {/* Facebook */}
      <a
        href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={isVi ? 'Chia sẻ lên Facebook' : 'Share on Facebook'}
        style={{
          border: '1px solid #E2E8F0',
          backgroundColor: '#FFFFFF',
          color: '#475569',
        }}
        className="p-2.5 rounded-full hover:text-[#1877F2] hover:border-[#1877F2] hover:bg-[#F8FAFC] transition-all duration-150 shadow-xs"
      >
        <FacebookLogo className="w-4 h-4" weight="fill" />
      </a>

      {/* Twitter / X */}
      <a
        href={`https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={isVi ? 'Chia sẻ lên X' : 'Share on X'}
        style={{
          border: '1px solid #E2E8F0',
          backgroundColor: '#FFFFFF',
          color: '#475569',
        }}
        className="p-2.5 rounded-full hover:text-[#0F172A] hover:border-[#CBD5E1] hover:bg-[#F8FAFC] transition-all duration-150 shadow-xs"
      >
        <XLogo className="w-4 h-4" weight="bold" />
      </a>

      {/* LinkedIn */}
      <a
        href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={isVi ? 'Chia sẻ lên LinkedIn' : 'Share on LinkedIn'}
        style={{
          border: '1px solid #E2E8F0',
          backgroundColor: '#FFFFFF',
          color: '#475569',
        }}
        className="p-2.5 rounded-full hover:text-[#0A66C2] hover:border-[#0A66C2] hover:bg-[#F8FAFC] transition-all duration-150 shadow-xs"
      >
        <LinkedinLogo className="w-4 h-4" weight="fill" />
      </a>

      {/* Copy Link */}
      <button
        type="button"
        onClick={handleCopy}
        aria-label={isVi ? 'Sao chép liên kết' : 'Copy link'}
        style={{
          border: '1px solid #E2E8F0',
          backgroundColor: copied ? '#F0FDFA' : '#FFFFFF',
          color: copied ? '#0D9488' : '#475569',
        }}
        className="p-2.5 rounded-full hover:border-[#CBD5E1] hover:bg-[#F8FAFC] transition-all duration-150 shadow-xs cursor-pointer"
        title={isVi ? 'Sao chép liên kết' : 'Copy link'}
      >
        {copied ? (
          <Check className="w-4 h-4 text-[#0D9488]" weight="bold" />
        ) : (
          <LinkIcon className="w-4 h-4" weight="bold" />
        )}
      </button>
    </div>
  )
}
