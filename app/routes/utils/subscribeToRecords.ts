import type PocketBase from "pocketbase";
import type { RecordSubscription } from "pocketbase";
import { SharedReviewClient } from "./sharedReviewClient";

export function subscribeToRecords(
    pb: PocketBase,
    collection: string,
    onRecord: (event: RecordSubscription) => void,
    onReady?: () => void,
    refreshGuest?: () => void,
): () => void {
    if (pb instanceof SharedReviewClient && refreshGuest) {
        const interval = window.setInterval(refreshGuest, 5000);
        window.addEventListener("focus", refreshGuest);
        return () => {
            window.clearInterval(interval);
            window.removeEventListener("focus", refreshGuest);
        };
    }
    let disposed = false;
    const subscription = pb.collection(collection).subscribe("*", (event) => {
        if (!disposed) onRecord(event);
    });

    // Observe setup failures even if the view stays mounted.
    const ready = subscription.catch((error) => {
        console.error("Error subscribing to", collection, error);
    });
    void ready.then(() => {
        if (!disposed) onReady?.();
    });

    return () => {
        if (disposed) return;
        disposed = true;
        void ready.then(unsubscribe => unsubscribe?.()).catch(error => {
            console.error("Error unsubscribing from", collection, error);
        });
    };
}
