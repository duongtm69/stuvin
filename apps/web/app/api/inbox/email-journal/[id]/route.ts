import type { NextRequest } from "next/server";
import { createEmailJournalInspectionRoutes } from "@/lib/email-journal-inspection-api";
const routes = createEmailJournalInspectionRoutes();
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return routes.DETAIL(req, (await context.params).id);
}
