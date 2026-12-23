import { proxyBackendRequest } from "@/shared/server/backend-proxy";
import { nativeConsentView } from "@/shared/server/native-handoff-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return nativeConsentView(request, proxyBackendRequest);
}
