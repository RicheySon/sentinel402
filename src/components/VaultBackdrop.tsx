"use client";

import { MeshGradient } from "@paper-design/shaders-react";
import { useEffect, useRef, useState } from "react";

export default function VaultBackdrop() {
  const surface = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    const update = () => setActive(visible && !motion.matches && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    if (surface.current) observer.observe(surface.current);
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return <div ref={surface} className="geton-wash" aria-hidden="true">
    {active && <MeshGradient colors={["#fffaf6", "#f1ded1", "#fffdfa", "#fac7ad"]} speed={0.18} style={{ width: "100%", height: "100%", opacity: 0.65 }} />}
  </div>;
}
