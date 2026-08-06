'use client'
import { usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'
import Navbar from './Navbar'
import Footer from './Footer'
import Preloader from './Preloader'
import WhatsAppWidget from './WhatsAppWidget'

/**
 * Wraps page content with the public site chrome (nav, footer, widgets) — but
 * skips all of it on the director's admin area, which has its own layout.
 */
export default function SiteFrame({
  children,
  isAdmin: initialIsAdmin = false,
}: {
  children: React.ReactNode
  isAdmin?: boolean
}) {
  const pathname = usePathname()
  const [isAdminSubdomain, setIsAdminSubdomain] = useState(initialIsAdmin)

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hostname.startsWith('admin.')) {
      setIsAdminSubdomain(true)
    }
  }, [])

  const isHostAdmin = typeof window !== 'undefined' && window.location.hostname.startsWith('admin.')
  const isAdmin = initialIsAdmin || pathname?.startsWith('/admin') || isAdminSubdomain || isHostAdmin

  if (isAdmin) {
    return <main className="flex-1">{children}</main>
  }

  return (
    <>
      <Preloader />
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
      <WhatsAppWidget />
    </>
  )
}
