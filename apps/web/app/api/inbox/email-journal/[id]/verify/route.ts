import type { NextRequest } from "next/server";
import { createEmailJournalInspectionRoutes } from "@/lib/email-journal-inspection-api";
export const maxDuration = 60;
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return createEmailJournalInspectionRoutes().VERIFY(
    request,
    (await context.params).id,
  );
}
