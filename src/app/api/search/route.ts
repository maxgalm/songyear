import { NextResponse, type NextRequest } from "next/server";
import { getService } from "@/lib/service";
import { errorResponse } from "@/lib/http";
import type { SearchResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { query, results, cached } = await getService().search(req.nextUrl.searchParams.get("q"), req.signal);
    const body: SearchResponse = { query, results, cached };
    return NextResponse.json(body, {
      headers: {
        "X-Cache": cached ? "HIT" : "MISS",
        // Results are the same for everyone, so browsers and CDNs may keep them briefly.
        "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
