import { proxyBackendRequest } from "@/shared/server/backend-proxy";
import { nativeConsentDecision, rejectNativeConsentMethod } from "@/shared/server/native-handoff-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return nativeConsentDecision(request, proxyBackendRequest);
}

// The site's CSP rule delegates this exact path even for other HTTP verbs.
// Supply an inert response instead of passing non-POST through the generic proxy.
export {
  rejectNativeConsentMethod as GET,
  rejectNativeConsentMethod as HEAD,
  rejectNativeConsentMethod as PUT,
  rejectNativeConsentMethod as PATCH,
  rejectNativeConsentMethod as DELETE,
  rejectNativeConsentMethod as OPTIONS,
};

