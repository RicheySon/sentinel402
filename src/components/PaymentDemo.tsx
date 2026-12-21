"use client";

import Image from "next/image";
import { Check, RotateCcw, ShieldX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const examples = [
  { amount: "0.5 XLM", result: "Paid to the API", detail: "This approved merchant receives 0.5 XLM." },
  { amount: "25 XLM", result: "Blocked at the vault", detail: "The request exceeds the 10 XLM limit. No funds move." },
] as const;

export default function PaymentDemo() {
  const surface = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [choice, setChoice] = useState(0);
  const [replay, setReplay] = useState(0);
  const [automatic, setAutomatic] = useState(true);
  const [reduced, setReduced] = useState(true);
  const [settled, setSettled] = useState(false);
  const example = examples[choice];

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.3 });
    if (surface.current) observer.observe(surface.current);
    return () => { observer.disconnect(); query.removeEventListener("change", update); };
  }, []);

  useEffect(() => {
    if (!visible || reduced) return;
    const finish = window.setTimeout(() => setSettled(true), 1300);
    const next = automatic && choice === 0 ? window.setTimeout(() => {
      setSettled(false);
      setChoice(1);
    }, 3900) : undefined;
    return () => { clearTimeout(finish); clearTimeout(next); };
  }, [choice, replay, visible, reduced, automatic]);

  function play(index: number) {
    setAutomatic(false);
    setSettled(false);
    setChoice(index);
    setReplay(n => n + 1);
  }

  return <figure className="vault-art" ref={surface}>
    <div className="vault-stage">
      <Image src="/geton-vault.webp" width={1000} height={1000} priority sizes="(min-width: 1024px) 42vw, 94vw" alt="A glass G with a metal core and an orange spending gate" />
      {visible && <div key={choice + "-" + replay} className="payment-flight" data-blocked={choice === 1} aria-hidden="true">{example.amount}</div>}
    </div>
    <figcaption className="demo-panel">
      <p className="small-copy">Payment simulation <span>·</span> 10 XLM limit</p>
      <div className="demo-outcome" aria-live={automatic ? "off" : "polite"}>
        <strong>{settled || reduced ? example.result : "Checking the payment…"}</strong>
        <p>{settled || reduced ? example.detail : "The agent asks to pay " + example.amount + " for an API call."}</p>
      </div>
      <div className="demo-options" aria-label="Example payment amount" role="group">
        {examples.map((item, index) => <button key={item.amount} type="button" aria-pressed={choice === index} onClick={() => play(index)}>
          {index === 0 ? <Check size={16}/> : <ShieldX size={16}/>} {item.amount}
          {choice === index && <RotateCcw size={13} aria-label="Replay"/>}
        </button>)}
      </div>
    </figcaption>
  </figure>;
}
