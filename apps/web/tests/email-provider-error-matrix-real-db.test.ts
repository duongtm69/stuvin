import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformPrisma as db } from "@stuvin/db";
import {
  sendEmailWithDeliveryLog,
  resendFailedEmail,
} from "../lib/email-delivery-service";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";

// C9 provider matrix migrated from DB/fetch mocks to actual HTTP and PostgreSQL.
// Definite rejection is REJECTED; uncertainty is UNKNOWN and cannot justify delivery or a new send.
describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN C9 provider HTTP error matrix with real journal and app role",
  () => {
    const fixture = emailDeliveryFixture("provider_matrix"),
      authority = { kind: "TENANT" as const, organizationId: fixture.org };
    beforeAll(() => fixture.setup());
    afterAll(() => fixture.cleanup());
    it.each([
      { code: 400, state: "REJECTED" },
      { code: 401, state: "REJECTED" },
      { code: 429, state: "REJECTED" },
      { code: 500, state: "UNKNOWN" },
      { code: 503, state: "UNKNOWN" },
      { code: 408, state: "UNKNOWN" },
      { code: 409, state: "UNKNOWN" },
    ] as const)(
      "handles HTTP $code truthfully as $state without false DELIVERED",
      async ({ code, state }) => {
        fixture.setMode("reject");
        fixture.setRejectedStatus(422);
        const first = await sendEmailWithDeliveryLog(
          {
            authority,
            commandKey: `matrix-${code}`,
            purpose: "provider_error_matrix",
            recipientEmail: fixture.recipient,
            subject: `STUVIN matrix ${code}`,
            bodyText: "Original provider matrix payload",
          },
          fixture.runtime,
        );
        expect(first.status).toBe("REJECTED");
        fixture.setRejectedStatus(code);
        const result = await resendFailedEmail(
          first.logId,
          authority,
          `matrix-retry-${code}`,
          fixture.runtime,
        );
        expect(result).toMatchObject({
          success: false,
          status: state,
          deliveryConfirmed: false,
          errorCode: `PROVIDER_HTTP_${code}`,
        });
        const persisted = await db.emailDispatch.findUniqueOrThrow({
          where: { id: first.logId },
        });
        expect(persisted).toMatchObject({
          state,
          attemptCount: 2,
          providerMessageId: null,
          deliveredAt: null,
          errorCode: `PROVIDER_HTTP_${code}`,
        });
        expect(
          await db.emailDispatchAttempt.findMany({
            where: { dispatchId: first.logId },
            orderBy: { number: "asc" },
          }),
        ).toMatchObject([
          { state: "REJECTED", number: 1 },
          { state, number: 2, commandKey: `matrix-retry-${code}` },
        ]);
        const wire = fixture.wire.filter(
          (row) => row.key === `email/${first.logId}`,
        );
        expect(wire).toHaveLength(2);
        expect(wire[0]?.body).toEqual(wire[1]?.body);
        expect(wire.every((row) => row.committed)).toBe(true);
        expect(persisted.errorCode).not.toContain("Recipient rejected");
      },
    );
  },
);
