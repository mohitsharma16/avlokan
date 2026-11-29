export const springSpot = { name: "Spring Spot", time: "00:12" };

export const SpringSpotFrame = ({ rev }: { rev: 1 | 2 }) => (
  <div style={{ position: "absolute", inset: 0, background: "linear-gradient(165deg,#1b272d 0%,#4a3d38 46%,#b9835c 100%)" }}>
    <div style={{ position: "absolute", left: "50%", top: "46%", width: "78%", aspectRatio: "1", transform: "translate(-50%,-50%)", background: "radial-gradient(circle, rgba(255,216,175,0.95) 0%, rgba(255,192,142,0.55) 34%, transparent 64%)" }} />
    <div style={{ position: "absolute", inset: "64% 0 0", background: "#50434a", clipPath: "polygon(0 43%, 18% 9%, 36% 51%, 54% 16%, 67% 38%, 86% 3%, 100% 20%, 100% 100%, 0 100%)" }} />
    <div style={{ position: "absolute", inset: "76% 0 0", background: "#292f35", clipPath: "polygon(0 20%, 24% 50%, 43% 10%, 63% 52%, 83% 24%, 100% 48%, 100% 100%, 0 100%)" }} />
    {rev === 2 && <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at 50% 46%, rgba(22,14,10,0.62), rgba(22,14,10,0.2) 75%)" }} />}
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "34%", background: "linear-gradient(to top, rgba(8,8,10,0.8), transparent)" }} />
    <div
      style={{
        position: "absolute", left: "50%", top: "46%", transform: "translate(-50%,-50%)", whiteSpace: "nowrap",
        font: "700 7cqw var(--font-sans)", letterSpacing: "0.18em", paddingLeft: "0.18em",
        color: rev === 1 ? "rgba(255,238,218,0.5)" : "#fff",
        textShadow: rev === 2 ? "0 2px 26px rgba(0,0,0,0.35)" : "none",
      }}
    >NORTHWIND</div>
    <div style={{ position: "absolute", left: "50%", top: "61%", transform: "translateX(-50%)", whiteSpace: "nowrap", font: "500 1.9cqw var(--font-mono)", letterSpacing: "0.32em", color: rev === 1 ? "rgba(255,234,214,0.4)" : "#ffead6" }}>
      SPRING COLLECTION 2026
    </div>
  </div>
);
