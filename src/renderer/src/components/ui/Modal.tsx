import { useEffect, useRef } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '../../utils/cn'

interface ModalProps {
  open: boolean
  onOpenChange(open: boolean): void
  title?: string
  description?: string
  children: React.ReactNode
  className?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
}

/**
 * Open modals, oldest first. Escape always closes the newest one: left to the
 * dialog library, a dialog underneath that re-rendered (the Live Game page
 * updates every second) could be taken for the top one and closed instead.
 */
const openStack: { close: () => void }[] = []

// The library can also lose track of which dialog is on top and handle Escape in
// none of them: an Escape nothing else used then closes the newest one too
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || openStack.length === 0) return
    e.preventDefault()
    openStack.at(-1)!.close()
  })
}

/** Keeps this modal on the open stack while it is open; returns whether it is the newest */
function useOpenStack(open: boolean, onOpenChange: (open: boolean) => void) {
  const close = useRef(onOpenChange)
  close.current = onOpenChange
  const entry = useRef<{ close: () => void } | null>(null)
  useEffect(() => {
    if (!open) return
    const e = { close: () => close.current(false) }
    entry.current = e
    openStack.push(e)
    return () => { const i = openStack.indexOf(e); if (i >= 0) openStack.splice(i, 1); entry.current = null }
  }, [open])
  return () => entry.current !== null && openStack.at(-1) === entry.current
}

export function Modal({ open, onOpenChange, title, description, children, className, size = 'md' }: ModalProps) {
  const isNewest = useOpenStack(open, onOpenChange)
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/70 z-50"
              />
            </Dialog.Overlay>
            {/* Content is a plain element, the animation inside it: as the animated element
                (asChild), it got a new ref on every render, which made the dialog library treat
                a re-rendered dialog as the newest, so Escape closed it instead of one on top */}
            <Dialog.Content
              onEscapeKeyDown={(e) => { e.preventDefault(); openStack.at(-1)?.close() }}
              // Only the newest modal closes on a click or focus outside it: one opened on top
              // of it isn't inside it, but using that one mustn't close this one
              onInteractOutside={(e) => { if (!isNewest()) e.preventDefault() }}
              className={cn(
                'fixed inset-x-0 top-[5vh] mx-auto z-50 focus:outline-none',
                {
                  sm: 'w-full max-w-sm',
                  md: 'w-full max-w-md',
                  lg: 'w-full max-w-lg',
                  xl: 'w-full max-w-2xl'
                }[size],
                className
              )}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className="bg-card border border-border rounded-lg shadow-2xl max-h-[90vh] overflow-hidden flex flex-col"
              >
                <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
                  {title && (
                    <Dialog.Title className="text-base font-semibold text-text-primary">
                      {title}
                    </Dialog.Title>
                  )}
                  {description && (
                    <Dialog.Description className="text-sm text-text-secondary sr-only">
                      {description}
                    </Dialog.Description>
                  )}
                  <Dialog.Close className="ml-auto text-text-muted hover:text-text-primary transition-colors p-1 rounded hover:bg-elevated">
                    <X className="w-4 h-4" />
                  </Dialog.Close>
                </div>
                <div className="p-4 flex flex-col flex-1 min-h-0">{children}</div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  )
}
