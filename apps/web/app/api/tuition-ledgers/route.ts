import { type NextRequest } from "next/server";
import { handleTuitionConfiguration } from "@/lib/tuition-configuration-api";
export const GET = (req: NextRequest) =>
  handleTuitionConfiguration(req, "LIST");
export const POST = (req: NextRequest) =>
  handleTuitionConfiguration(req, "CREATE");
