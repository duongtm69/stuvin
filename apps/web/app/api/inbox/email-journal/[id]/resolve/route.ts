import type { NextRequest } from "next/server";
import { createEmailJournalInspectionRoutes } from "@/lib/email-journal-inspection-api";
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return createEmailJournalInspectionRoutes().APPLY(
    request,
    (await context.params).id,
  );
}
