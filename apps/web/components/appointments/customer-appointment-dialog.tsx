'use client'

import {useLayoutEffect,useRef,type ReactNode} from 'react'

/** Native modal placement keeps appointment actions above install banners and contains keyboard focus. */
export function CustomerAppointmentDialog({label,size,onClose,children}:{label:string;size:'sm'|'md'|'lg';onClose:()=>void;children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const node=dialog.current
    if(!node)return
    node.showModal()
    return()=>{if(node.open)node.close()}
  },[])
  const width={sm:'max-w-md',md:'max-w-xl',lg:'max-w-2xl'}[size]
  return <dialog ref={dialog} aria-label={label} onCancel={event=>{event.preventDefault();onClose()}}
    className={`m-auto max-h-[90vh] w-[calc(100%_-_2rem)] ${width} overflow-visible border-0 bg-transparent p-0 backdrop:bg-black/60 backdrop:backdrop-blur-xs`}>
    {children}
  </dialog>
}
