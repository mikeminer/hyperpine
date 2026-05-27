import { NextResponse } from "next/server";
import { clearSessionCookieOptions, getSessionCookieName } from "@/lib/auth";

export async function POST() {
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set(getSessionCookieName(), "", clearSessionCookieOptions());
  return response;
}
