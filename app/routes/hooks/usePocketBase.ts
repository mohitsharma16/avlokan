import PocketBase from "pocketbase";

const pb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL);

// Native media elements cannot attach the SDK's Authorization header to seeks.
// Limit the workspace credential to the same-origin media handler.
if (typeof document !== "undefined") {
  pb.authStore.onChange(token => {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `avlokan_media=${encodeURIComponent(token)}; Path=/workspace-media/; SameSite=Strict${secure}${token ? "" : "; Max-Age=0"}`;
  }, true);
}

export default pb;
