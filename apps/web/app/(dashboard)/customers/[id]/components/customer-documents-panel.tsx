'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, PencilSimple, Trash, X } from '@phosphor-icons/react'

interface DocumentItem { id: string; filename: string; sizeBytes: number; createdAt: string }
interface DocumentList { documents: DocumentItem[]; canManage: boolean }

export function CustomerDocumentsPanel({ customerId, open, onOpenChange: setOpen }: { customerId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const isEn = useLocale() === 'en'
  const [notice, setNotice] = useState('')
  const [operation, setOperation] = useState<'upload' | 'delete' | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open && !dialogRef.current?.open) dialogRef.current?.showModal()
    if (!open && dialogRef.current?.open) dialogRef.current.close()
  }, [open])
  const queryClient = useQueryClient()
  const endpoint = `/api/customers/${encodeURIComponent(customerId)}/documents`
  const key = ['customer-documents', customerId]
  const query = useQuery<DocumentList>({ queryKey: key, queryFn: async () => {
    const response = await fetch(endpoint)
    if (!response.ok) throw new Error(response.status === 403 ? (isEn ? 'You do not have document access.' : 'Bạn không có quyền xem tài liệu.') : (isEn ? 'Could not load documents.' : 'Không thể tải danh sách tài liệu.'))
    return response.json()
  } })
  const upload = useMutation({ mutationFn: async (files: File[]) => {
    let saved = 0
    try {
      for (const file of files) {
        if (!file.size || file.size > 10 * 1024 * 1024) throw new Error(isEn ? 'Each file must be between 1 byte and 10 MiB.' : 'Mỗi tệp phải có dung lượng từ 1 byte đến 10 MiB.')
        const form = new FormData()
        form.append('file', file)
        const response = await fetch(endpoint, { method: 'POST', body: form })
        if (!response.ok) throw new Error(isEn ? `Could not upload ${file.name}. Check the file type, size, access and storage limit.` : `Không thể tải ${file.name}. Kiểm tra loại tệp, dung lượng, quyền và giới hạn lưu trữ.`)
        saved++
      }
      return saved
    } catch (error) {
      throw new Error(`${isEn ? `Saved ${saved}/${files.length} files.` : `Đã lưu ${saved}/${files.length} tệp.`} ${error instanceof Error ? error.message : ''}`)
    } finally { await queryClient.invalidateQueries({ queryKey: key }) }
  }, onMutate: () => { setNotice(''); setOperation('upload') }, onSuccess: (count) => setNotice(isEn ? `Saved ${count} files.` : `Đã lưu ${count} tệp.`) })
  const remove = useMutation({ mutationFn: async (id: string) => {
    const response = await fetch(`${endpoint}/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) throw new Error(isEn ? 'Could not delete the document.' : 'Không thể xóa tài liệu.')
  }, onMutate: () => { setNotice(''); setOperation('delete') }, onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: key })
    setNotice(isEn ? 'Document deleted.' : 'Đã xóa tài liệu.')
  } })
  const error = (operation === 'upload' ? upload.error : operation === 'delete' ? remove.error : null) || query.error
  const busy = upload.isPending || remove.isPending
  const documents = query.data?.documents ?? []

  return <>
    <section className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-4 shadow-xs text-xs">
      <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)] mb-2.5">
        <h3 className="font-bold text-[var(--text-primary)] font-manrope">{isEn ? 'Documents' : 'Tài liệu'}</h3>
        <button type="button" onClick={() => setOpen(true)} aria-label={isEn ? 'Open documents' : 'Mở tài liệu'} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"><PencilSimple size={14} /></button>
      </div>
      {query.isLoading ? <p className="text-[var(--text-muted)]">{isEn ? 'Loading…' : 'Đang tải…'}</p> : query.isError ? <p role="alert" className="text-[var(--state-danger-text)]">{query.error.message}</p> :
        <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-2 p-2 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--brand-text)] font-semibold cursor-pointer">
          <FileText size={16} />{isEn ? `${documents.length} documents` : `${documents.length} tài liệu`}
        </button>}
    </section>
      <dialog ref={dialogRef} onClose={() => setOpen(false)} aria-labelledby="customer-documents-title" className="backdrop:bg-black/50 m-auto bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-2xl p-6 max-w-xl w-[calc(100%_-_2rem)] shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
        <div className="flex justify-between items-center">
          <h3 id="customer-documents-title" className="font-bold text-base text-[var(--text-primary)]">{isEn ? 'Documents' : 'Tài liệu'}</h3>
          <button type="button" onClick={() => setOpen(false)} aria-label={isEn ? 'Close' : 'Đóng'} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"><X size={18} /></button>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">{isEn ? 'PDF, PNG, JPEG or WebP. Up to 10 MiB per file, 100 files per customer and 1 GiB of active documents per studio.' : 'PDF, PNG, JPEG hoặc WebP. Tối đa 10 MiB mỗi tệp, 100 tệp mỗi khách và 1 GiB tài liệu đang lưu mỗi studio.'}</p>
        {query.data?.canManage && <label className="block text-xs font-semibold text-[var(--text-secondary)]">
          {isEn ? 'Upload documents' : 'Tải lên tài liệu'}
          <input type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp" disabled={busy} className="mt-2 block w-full text-xs bg-[var(--bg-surface)] text-[var(--text-primary)]" onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length) upload.mutate(files)
          }} />
        </label>}
        {busy && <p role="status" className="text-xs text-[var(--text-secondary)]">{isEn ? 'Saving changes…' : 'Đang lưu thay đổi…'}</p>}
        {notice && <p role="status" className="text-xs text-[var(--state-success-text)]">{notice}</p>}
        {error && <p role="alert" className="text-xs text-[var(--state-danger-text)]">{error.message}</p>}
        {query.isLoading ? <p className="text-[var(--text-muted)]">{isEn ? 'Loading…' : 'Đang tải…'}</p> : !query.isError && documents.length === 0 ? <p className="text-xs text-[var(--text-muted)]">{isEn ? 'No documents uploaded yet.' : 'Chưa có tài liệu nào được tải lên.'}</p> : null}
        <ul className="divide-y divide-[var(--border-subtle)]">
          {documents.map((document) => <li key={document.id} className="py-3 flex items-center gap-3 text-xs">
            <div className="min-w-0 flex-1">
              <a href={`${endpoint}/${encodeURIComponent(document.id)}`} target="_blank" rel="noopener noreferrer" className="break-words font-semibold text-[var(--brand-text)] hover:underline">{document.filename}</a>
              <p className="text-[var(--text-muted)]">{(document.sizeBytes / 1024).toFixed(1)} KiB</p>
            </div>
            <a href={`${endpoint}/${encodeURIComponent(document.id)}?download=1`} className="text-[var(--brand-text)] hover:underline">{isEn ? 'Download' : 'Tải xuống'}</a>
            {query.data?.canManage && <button type="button" disabled={busy} onClick={() => remove.mutate(document.id)} aria-label={`${isEn ? 'Delete' : 'Xóa'} ${document.filename}`} className="text-[var(--state-danger-text)] cursor-pointer"><Trash size={15} /></button>}
          </li>)}
        </ul>
      </dialog>
  </>
}
