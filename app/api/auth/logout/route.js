import { NextResponse } from 'next/server';
import { MANAGER_COOKIE, SUPER_COOKIE } from '@/lib/auth';

// Signs out of the portal the request came from only: Super and Manager have separate sign-ins.
export async function POST(request) {
  const response = NextResponse.json({ success: true });
  let fromSuper = false;
  try { fromSuper = new URL(request.headers.get('referer') || '').pathname.startsWith('/super'); } catch {}

  response.cookies.delete(fromSuper ? SUPER_COOKIE : MANAGER_COOKIE);
  // "Log in as store" belongs to Super's session; it ends with either sign-out.
  response.cookies.delete('dinelabs_masquerade');
  return response;
}
