/**
 * email.adapter.ts — Email Adapters (Console & Resend) with Production Guardrails
 *
 * Rules:
 * 1. Implement ChannelAdapter contract for EMAIL channel.
 * 2. Default: configured Resend; missing credentials fail in every environment.
 * 3. Production environment:
 *    - ConsoleEmailAdapter is strictly PROHIBITED.
 *    - EMAIL_PROVIDER=resend without RESEND_API_KEY causes immediate startup failure.
 *    - Never silently fall back based on key presence.
 */

import type {
  ChannelAdapter,
  SendPayload,
  SendResult,
} from "../notification.types.ts";
import {
  ProductionProviderError,
  NotificationSendRejectedError,
} from "../notification.types.ts";

export class ConsoleEmailAdapter implements ChannelAdapter {
  readonly channel = "EMAIL" as const;
  readonly providerName = "CONSOLE" as const;

  constructor(isProduction = process.env.NODE_ENV === "production") {
    if (isProduction) {
      throw new ProductionProviderError(
        "ConsoleEmailAdapter is strictly prohibited in production environment",
      );
    }
  }

  async send(payload: SendPayload): Promise<SendResult> {
    console.log(
      `[ConsoleEmailAdapter] Sending Email to ${payload.destination}:`,
    );
    console.log(`  Subject: ${payload.subject ?? "(No Subject)"}`);
    console.log(`  Body:\n${payload.body}\n`);
    return {
      providerMessageId: `console_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };
  }
}

export class ResendEmailAdapter implements ChannelAdapter {
  readonly channel = "EMAIL" as const;
  readonly providerName = "RESEND" as const;

  constructor(
    private readonly apiKey: string,
    _isProduction = process.env.NODE_ENV === "production",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    if (!apiKey?.trim()) {
      throw new ProductionProviderError(
        "RESEND_API_KEY is missing but required for Resend provider",
      );
    }
  }

  async send(payload: SendPayload): Promise<SendResult> {
    const fromEmail = process.env.EMAIL_FROM || "STUVIN <noreply@stuvin.com>";
    const idempotencyKey = payload.idempotencyKey;
    if (!idempotencyKey || idempotencyKey.length > 256) {
      throw new NotificationSendRejectedError(
        "A delivery-specific idempotency key of 1–256 characters is required",
      );
    }
    const response = await this.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [payload.destination],
        subject: payload.subject ?? "Thông báo từ STUVIN",
        html:
          (payload.data as { bodyFormat?: string } | null)?.bodyFormat ===
          "TEXT"
            ? payload.body
                .replace(
                  /[&<>"']/g,
                  (char) =>
                    ({
                      "&": "&amp;",
                      "<": "&lt;",
                      ">": "&gt;",
                      '"': "&quot;",
                      "'": "&#39;",
                    })[char]!,
                )
                .replace(/\n/g, "<br>")
            : payload.body,
      }),
    });
    if (!response.ok) {
      const message = `Resend rejected email request (HTTP ${response.status})`;
      if (
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408
      ) {
        throw new NotificationSendRejectedError(message);
      }
      throw new Error(message);
    }
    const data = (await response.json()) as { id?: unknown };
    if (typeof data.id !== "string" || !data.id.trim()) {
      throw new Error(
        "Resend acceptance response is missing the provider message ID",
      );
    }
    return { providerMessageId: data.id };
  }
}

export function createEmailAdapter(
  envProvider = process.env.EMAIL_PROVIDER ?? "resend",
  apiKey = process.env.RESEND_API_KEY,
  isProduction = process.env.NODE_ENV === "production",
): ChannelAdapter {
  const provider = envProvider.toLowerCase();

  if (isProduction && provider === "console") {
    throw new ProductionProviderError(
      "EMAIL_PROVIDER=console is not allowed in production",
    );
  }

  if (provider === "resend") {
    return new ResendEmailAdapter(apiKey ?? "", isProduction);
  }

  if (provider === "console") return new ConsoleEmailAdapter(isProduction);
  throw new ProductionProviderError(`Unsupported EMAIL_PROVIDER: ${provider}`);
}
