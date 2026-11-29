import { calendarEventId } from "@/lib/validation";
import { getCurrentMember } from "@/server/dal";
import { readCalendar } from "@/server/calendar";

/**
 * The family calendar's coming days, as the person asking may read them with their own access.
 * `?event=` names the event the person has open, which is then answered wherever it has gone.
 */
export async function GET(request: Request) {
  const member = await getCurrentMember();
  if (!member) return new Response("Unauthorized", { status: 401 });
  const event = calendarEventId.safeParse(new URL(request.url).searchParams.get("event"));
  const view = await readCalendar(member, { eventId: event.data });
  return Response.json(view, { headers: { "Cache-Control": "no-store" } });
}
