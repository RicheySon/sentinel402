"use client";

import { useState } from "react";

export default function PolicyLab() {
  const [amount, setAmount] = useState(6);
  const allowed = amount <= 10;
  return <div className="policy-lab">
    <label htmlFor="example-amount">Try a payment amount</label>
    <output htmlFor="example-amount">{amount} <small>XLM</small></output>
    <input id="example-amount" type="range" min="1" max="25" value={amount} aria-valuetext={amount + " XLM"} onChange={e => setAmount(Number(e.target.value))}/>
    <div className="lab-scale"><span>1 XLM</span><span>25 XLM</span></div>
    <p role="status" data-pass={allowed}>{allowed ? "Within the 10 XLM cap" : "Code 10 · Payment exceeds the cap"}</p>
    <small>Simulation for an approved merchant with budget remaining.</small>
  </div>;
}
