export function ReviewMarker({ kind, active = false }: { kind: "comment" | "annotation"; active?: boolean }) {
    return <span aria-hidden="true" className="av-review-marker" data-kind={kind} data-active={active} />;
}
