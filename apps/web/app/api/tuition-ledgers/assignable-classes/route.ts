import { type NextRequest } from "next/server";
import { handleTuitionConfiguration } from "@/lib/tuition-configuration-api";
export const GET = (req: NextRequest) =>
  handleTuitionConfiguration(req, "ASSIGNABLE_CLASSES");
