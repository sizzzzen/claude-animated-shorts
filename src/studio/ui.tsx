import React from "react";

export const Field: React.FC<{ label: string; span?: boolean; children: React.ReactNode }> = ({ label, span, children }) => (
  <div className={`field${span ? " span2" : ""}`}>
    <label>{label}</label>
    {children}
  </div>
);

export const ColorPick: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <div className="field">
    <label>{label}</label>
    <div className="row">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <input type="text" className="grow" value={value} spellCheck={false}
        onChange={(e) => { const v = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) onChange(v); }} />
    </div>
  </div>
);

export const Tag: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="badge">{children}</span>;

export const Dots: React.FC<{ list: string[] }> = ({ list }) => (
  <div className="chips">
    {list.map((s) => <span className="chip" key={s}>{s}</span>)}
  </div>
);
