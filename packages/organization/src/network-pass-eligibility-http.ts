import { NetworkPassC2Error, type NetworkPassC2ExpectedScope } from './network-pass-eligibility.contract'

const names = ['x-stuvin-expected-organization-id', 'x-stuvin-expected-user-id', 'x-stuvin-expected-session-id'] as const
/** Shared browser/server wire format; these values assert context and never grant authority. */
export function networkPassC2ExpectedHeaders(scope: NetworkPassC2ExpectedScope): Record<string, string> {
  return { [names[0]]: scope.organizationId, [names[1]]: scope.actorId, [names[2]]: scope.sessionId }
}
export function readNetworkPassC2ExpectedHeaders(headers: Pick<Headers, 'get'>): NetworkPassC2ExpectedScope {
  const organizationId = headers.get(names[0]), actorId = headers.get(names[1]), sessionId = headers.get(names[2])
  if (!organizationId || !actorId || !sessionId) throw new NetworkPassC2Error('NETWORK_PASS_C2_CONTEXT_REQUIRED', 409, 'Vui lòng tải lại studio trước khi tiếp tục.')
  return { organizationId, actorId, sessionId }
}
