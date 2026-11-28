import { NextResponse } from "next/server";
import { getService } from "@/lib/service";

export const dynamic = "force-dynamic";

/** Liveness/readiness probe. Never calls MusicBrainz. */
export function GET() {
  const { queue, searchCache, songCache } = getService().deps;
  return NextResponse.json(
    {
      status: "ok",
      queue: { pending: queue.pending, minIntervalMs: queue.minIntervalMs },
      cache: { search: searchCache.size, song: songCache.size },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
