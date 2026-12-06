import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Party } from './api';
import { Icon } from './icons';

const cache: Record<string, Party[]> = {};
export function useParties(kind: 'farmers' | 'buyers' | 'items', version = 0) {
  const [list, setList] = useState<Party[]>(cache[kind] ?? []);
  useEffect(() => {
    api<Party[]>('/' + kind).then((r) => { cache[kind] = r; setList(r); }).catch(() => {});
  }, [kind, version]);
  return list;
}

/** بحث بالاسم أو الرقم، يعمل بالكامل من لوحة المفاتيح */
export function PartyPicker(props: {
  kind: 'farmers' | 'buyers' | 'items';
  value: Party | null;
  onChange: (p: Party | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement>;
  onEnter?: () => void;
}) {
  const list = useParties(props.kind);
  const [text, setText] = useState(props.value ? label(props.value, props.kind) : '');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const localRef = useRef<HTMLInputElement>(null);
  const ref = props.inputRef ?? localRef;

  useEffect(() => { setText(props.value ? label(props.value, props.kind) : ''); }, [props.value, props.kind]);

  const matches = useMemo(() => {
    const t = text.trim();
    if (!t) return list.slice(0, 30);
    const isNum = /^\d+$/.test(t);
    const exact = isNum ? list.filter((p) => String(p.id) === t) : [];
    const rest = list.filter((p) => (isNum ? String(p.id).startsWith(t) && String(p.id) !== t : p.name.includes(t)));
    return [...exact, ...rest].slice(0, 30);
  }, [text, list]);

  const pick = (p: Party) => {
    props.onChange(p);
    setText(label(p, props.kind));
    setOpen(false);
    props.onEnter?.();
  };

  return (
    <div className="combo">
      <input
        ref={ref}
        autoFocus={props.autoFocus}
        value={text}
        placeholder={props.placeholder}
        onFocus={(e) => { e.target.select(); setHi(0); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setText(e.target.value); setOpen(true); setHi(0); if (!e.target.value) props.onChange(null); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) { setOpen(true); setHi(0); } else setHi((h) => Math.min(h + 1, matches.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') {
            e.preventDefault();
            if (open && matches[hi]) pick(matches[hi]);
            else if (props.value) props.onEnter?.();
            else if (matches.length === 1) pick(matches[0]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
        style={{ width: '100%' }}
      />
      {open && matches.length > 0 && (
        <div className="combo-list">
          {matches.map((p, i) => (
            <div key={p.id} className={i === hi ? 'hi' : ''} onMouseDown={() => pick(p)} onMouseEnter={() => setHi(i)}>
              {props.kind !== 'items' && <span className="id">{p.id}</span>}
              <span>{p.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
const label = (p: Party, kind: string) => (kind === 'items' ? p.name : `${p.id} - ${p.name}`);

/** ينقل التركيز للحقل التالي عند Enter */
export function enterNext(e: React.KeyboardEvent, next?: React.RefObject<HTMLElement | null>, onLast?: () => void) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (next?.current) (next.current as HTMLElement).focus();
  else onLast?.();
}

/** بطاقة رقم: أيقونة في دائرة، العنوان، الرقم الكبير، وسطر صغير ملوّن */
export function Stat({ label, value, tone, icon = 'calc', unit, sub, subTone }: {
  label: string; value: ReactNode; tone?: 'pos' | 'neg'; icon?: string; unit?: string; sub?: ReactNode; subTone?: 'good' | 'bad' | 'warn' | 'acc';
}) {
  const subColor = subTone === 'good' ? 'var(--good)' : subTone === 'bad' ? 'var(--danger)' : subTone === 'warn' ? 'var(--warn)' : 'var(--accent)';
  return (
    <div className="card stat">
      <div className="ic"><Icon name={icon} size={19} /></div>
      <div style={{ minWidth: 0 }}>
        <div className="label">{label}</div>
        <div className={'value ' + (tone ?? '')}><span className="num">{value}</span>{unit && <small>{unit}</small>}</div>
        {sub && <div className="delta" style={{ color: subColor }}>{sub}</div>}
      </div>
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 3000); return () => clearTimeout(t); }, [msg]);
  const node = msg ? <div className={'alert toast ' + msg.kind}>{msg.text}</div> : null;
  return { node, ok: (text: string) => setMsg({ text, kind: 'ok' }), err: (text: string) => setMsg({ text, kind: 'err' }) };
}

export function DateRange(props: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <>
      <label className="f">من<input type="date" value={props.from} onChange={(e) => props.onChange(e.target.value, props.to)} /></label>
      <label className="f">إلى<input type="date" value={props.to} onChange={(e) => props.onChange(props.from, e.target.value)} /></label>
    </>
  );
}
