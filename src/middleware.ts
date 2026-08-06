import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function middleware(request: NextRequest) {
  const host = request.headers.get('host') || ''
  const url = request.nextUrl.clone()

  // 1. If someone visits imagerefiningacademy.com/admin, redirect to admin.imagerefiningacademy.com
  if (!host.startsWith('admin.') && url.pathname.startsWith('/admin')) {
    const targetHost = host.includes('localhost')
      ? 'admin.localhost:3000'
      : 'admin.imagerefiningacademy.com'
    const redirectUrl = new URL(request.url)
    redirectUrl.host = targetHost
    redirectUrl.pathname = url.pathname.replace(/^\/admin/, '') || '/'
    return NextResponse.redirect(redirectUrl)
  }

  // 2. If request comes to admin.imagerefiningacademy.com
  if (host.startsWith('admin.')) {
    // Serving root '/' or any subpath on admin. subdomain -> rewrite to internal /admin route
    if (url.pathname === '/') {
      url.pathname = '/admin'
      return NextResponse.rewrite(url)
    }

    if (!url.pathname.startsWith('/admin') && !url.pathname.startsWith('/api') && !url.pathname.startsWith('/_next')) {
      url.pathname = `/admin${url.pathname}`
      return NextResponse.rewrite(url)
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
