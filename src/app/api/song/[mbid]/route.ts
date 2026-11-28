import { NextResponse, type NextRequest } from "next/server";
import { getService, isMbid } from "@/lib/service";
import { errorResponse, jsonError } from "@/lib/http";
import type { SongResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ mbid: string }> }) {
  const { mbid } = await ctx.params;
  if (!isMbid(mbid)) {
    return jsonError(400, { error: "That is not a valid MusicBrainz recording ID.", code: "bad_request" });
  }
  const release = req.nextUrl.searchParams.get("release");
  const releaseId = release && isMbid(release) ? release : null;
  try {
    const { song, cached } = await getService().song(mbid, releaseId, req.signal);
    const body: SongResponse = { song, cached };
    return NextResponse.json(body, {
      headers: {
        "X-Cache": cached ? "HIT" : "MISS",
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
