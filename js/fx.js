// Konfetti- und Raketen-Animationen fürs erledigte Board
const COLORS = ["#c9a227", "#d07a3c", "#c95f5f", "#c46aa1", "#8f78c9", "#5b8fd1", "#3fa3a3", "#5a9f6a"];

const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function burst(x, y, n = 18) {
  if (reduced() || !document.body.animate) return;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("span");
    p.className = "confetti";
    const w = 5 + Math.random() * 5;
    p.style.left = x + "px";
    p.style.top = y + "px";
    p.style.width = w + "px";
    p.style.height = (Math.random() < 0.5 ? w : w * 0.45) + "px";
    p.style.background = COLORS[i % COLORS.length];
    document.body.appendChild(p);
    const ang = Math.random() * Math.PI * 2;
    const dist = 40 + Math.random() * 90;
    const dx = Math.cos(ang) * dist;
    const dy = Math.sin(ang) * dist - 40;
    const rot = (Math.random() - 0.5) * 720;
    p.animate(
      [
        { transform: "translate(-50%,-50%) rotate(0deg)", opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${rot}deg)`, opacity: 1, offset: 0.7 },
        { transform: `translate(calc(-50% + ${dx * 1.1}px), calc(-50% + ${dy + 60}px)) rotate(${rot * 1.2}deg)`, opacity: 0 }
      ],
      { duration: 900 + Math.random() * 500, easing: "cubic-bezier(.2,.7,.3,1)" }
    ).onfinish = () => p.remove();
  }
}

export function at(el, n = 22) {
  if (!el || !el.getBoundingClientRect) return;
  const r = el.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, n);
}

export function launch() {
  const rocket = document.querySelector(".bg-rocket");
  if (rocket && !reduced()) {
    rocket.classList.remove("launch");
    void rocket.offsetWidth;
    rocket.classList.add("launch");
    rocket.addEventListener("animationend", () => rocket.classList.remove("launch"), { once: true });
  }
  burst(window.innerWidth / 2, window.innerHeight / 3, 60);
}
