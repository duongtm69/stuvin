"use client";

import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

interface TestEmail {
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
}
interface Receipt {
  status: string;
  success: boolean;
  message: string;
  logId: string;
}
interface PendingCommand {
  fingerprint: string;
  key: string;
  retryKey?: string;
  receipt?: Receipt;
}

/** Retain the command through network loss; only an explicit new send gets a new key. */
export function useEmailTestCommand() {
  const { data: session } = authClient.useSession();
  const actorId = session?.user.id ?? "";
  const actor = useRef(actorId);
  actor.current = actorId;
  const pending = useRef<PendingCommand | null>(null);
  const busy = useRef(false),
    controller = useRef<AbortController | null>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    return () => {
      controller.current?.abort();
    };
  }, [actorId]);
  async function send(payload: TestEmail): Promise<Receipt | null> {
    if (busy.current) return null;
    if (!actorId)
      throw new Error("Phiên đăng nhập chưa sẵn sàng. Vui lòng thử lại.");
    const origin = window.location.origin;
    const fingerprint = JSON.stringify([actorId, origin, payload]);
    if (pending.current?.fingerprint !== fingerprint)
      pending.current = { fingerprint, key: crypto.randomUUID() };
    const command = pending.current;
    const retry = command.receipt?.status === "REJECTED";
    const resume =
      command.receipt &&
      ["PENDING", "PROCESSING"].includes(command.receipt.status);
    if (retry && !command.retryKey) command.retryKey = crypto.randomUUID();
    const requestController = new AbortController();
    controller.current = requestController;
    busy.current = true;
    setSending(true);
    try {
      const response = await fetch("/api/inbox/delivery-logs", {
        method: "POST",
        signal: requestController.signal,
        headers: {
          "content-type": "application/json",
          "idempotency-key": retry ? command.retryKey! : command.key,
        },
        body: JSON.stringify(
          retry || resume
            ? { action: "RESEND", logId: command.receipt!.logId }
            : { action: "SEND", ...payload },
        ),
      });
      const value: unknown = await response.json();
      if (
        requestController.signal.aborted ||
        actor.current !== actorId ||
        window.location.origin !== origin
      )
        return null;
      if (
        !value ||
        typeof value !== "object" ||
        !("status" in value) ||
        typeof value.status !== "string" ||
        !("logId" in value) ||
        typeof value.logId !== "string" ||
        !("success" in value) ||
        typeof value.success !== "boolean" ||
        !("message" in value) ||
        typeof value.message !== "string"
      ) {
        throw new Error(
          value &&
            typeof value === "object" &&
            "error" in value &&
            typeof value.error === "string"
            ? value.error
            : "Không nhận được xác nhận gửi email hợp lệ.",
        );
      }
      const receipt: Receipt = {
        status: value.status,
        logId: value.logId,
        success:
          response.ok &&
          value.success === true &&
          ["SENT", "DELIVERED"].includes(value.status),
        message: value.message,
      };
      command.receipt = receipt;
      // A received rejection completes this retry command. The next explicit click may retry again.
      delete command.retryKey;
      if (receipt.success) pending.current = null;
      return receipt;
    } catch (error) {
      if (requestController.signal.aborted || actor.current !== actorId)
        return null;
      throw error;
    } finally {
      if (controller.current === requestController) {
        controller.current = null;
        busy.current = false;
        setSending(false);
      }
    }
  }
  return { send, sending, ready: Boolean(actorId) };
}
