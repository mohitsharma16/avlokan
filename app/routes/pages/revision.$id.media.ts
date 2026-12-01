import type { LoaderFunctionArgs } from "react-router";
import { verifiedReview } from "../utils/guestSession.server";
import { revisionFile } from "../utils/revisionFile.server";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { serverPb, shareLink } = await verifiedReview(request, params.id);
  return revisionFile(serverPb, request, shareLink.revisionId, "video");
}
