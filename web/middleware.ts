// `/` is the Welcome page for visitors and This Week for the owner (whose devices carry ons-owner=1,
// set when the write key is saved). Only `/` is matched: deep links are untouched.
import { NextResponse, type NextRequest } from "next/server";
import { landingFor } from "@/lib/style";

export function middleware(req: NextRequest) {
  const to = landingFor(req.headers.get("cookie"));
  const url = req.nextUrl.clone();
  url.pathname = to;
  return to === "/week" ? NextResponse.redirect(url) : NextResponse.rewrite(url);
}

export const config = { matcher: ["/"] };
