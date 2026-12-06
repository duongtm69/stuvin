import { type NextRequest } from "next/server";
import { handleTuitionConfiguration } from "@/lib/tuition-configuration-api";
type Params = { params: Promise<{ id: string }> };
export const GET = async (req: NextRequest, { params }: Params) =>
  handleTuitionConfiguration(req, "GET", (await params).id);
export const PUT = async (req: NextRequest, { params }: Params) =>
  handleTuitionConfiguration(req, "UPDATE", (await params).id);
export const DELETE = async (req: NextRequest, { params }: Params) =>
  handleTuitionConfiguration(req, "ARCHIVE", (await params).id);
