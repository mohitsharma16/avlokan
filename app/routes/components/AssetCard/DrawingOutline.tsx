interface DrawingBounds {
    left: number;
    top: number;
    width: number;
    height: number;
}

export function DrawingOutline({ bounds }: { bounds: DrawingBounds[] }) {
    if (bounds.length === 0) return null;

    const left = Math.min(...bounds.map(rect => rect.left));
    const top = Math.min(...bounds.map(rect => rect.top));
    const right = Math.max(...bounds.map(rect => rect.left + rect.width));
    const bottom = Math.max(...bounds.map(rect => rect.top + rect.height));
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 rounded-sm border-2 border-dashed border-white"
            style={{
                left: left - 4,
                top: top - 4,
                width: right - left + 8,
                height: bottom - top + 8,
                filter: "drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000)",
            }}
        />
    );
}
