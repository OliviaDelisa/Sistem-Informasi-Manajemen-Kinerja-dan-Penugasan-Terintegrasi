import { useEffect } from 'react'

export default function MobileNavigation({ dialogRef, children }) {
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 48rem)')
    const closeOnDesktop = (event) => {
      if (event.matches) dialogRef.current?.close()
    }

    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [dialogRef])

  return (
    <dialog
      ref={dialogRef}
      id="mobile-navigation"
      aria-label="Menu utama"
      className="mobile-navigation"
      onClick={(event) => {
        if (event.currentTarget === event.target) event.currentTarget.close()
      }}
    >
      {children}
    </dialog>
  )
}
