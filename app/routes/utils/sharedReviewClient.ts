import PocketBase, { BaseAuthStore } from "pocketbase";

/** Use the regular record SDK with this revision's same-origin, cookie-checked routes. */
export class SharedReviewClient extends PocketBase {
  constructor(revisionId: string, token: string, onDenied: () => void) {
    super(`/revision/${encodeURIComponent(revisionId)}`, new BaseAuthStore());
    this.beforeSend = (url, options) => ({
      url,
      options: { ...options, query: { ...options.query, token }, credentials: "same-origin" },
    });
    this.afterSend = (response, result) => {
      if (response.status === 403) onDenied();
      return result;
    };
  }
}
