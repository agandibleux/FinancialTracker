import { Children, isValidElement, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';

/** Plain text of a React subtree: Astryx needs a string label even when the button also shows an icon. */
const textOf = (n: ReactNode): string =>
  Children.toArray(n).map(c => typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement(c) ? textOf((c.props as { children?: ReactNode }).children) : '').join('').trim();

type BtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'color'> & { variant?: 'primary' | 'secondary' | 'ghost' | 'destructive'; size?: 'sm' | 'md' | 'lg' };

/** Splits a button's children into an icon element (a childless component such as <Plus />) and the rest. */
function splitIcon(children: ReactNode): { icon?: ReactNode; rest: ReactNode[]; simple: boolean } {
  const parts = Children.toArray(children);
  const iconAt = parts.findIndex(c => isValidElement(c) && typeof c.type !== 'string' && (c.props as { children?: ReactNode }).children == null);
  const icon = iconAt >= 0 ? parts[iconAt] : undefined;
  const rest = parts.filter((_, k) => k !== iconAt);
  const simple = rest.every(c => typeof c === 'string' || typeof c === 'number');
  return { icon, rest, simple };
}

/** The app's button: an Astryx Button that accepts the same children and props the old raw <button> did. */
export function Btn({ variant = 'primary', size, children, disabled, className, title, type, onClick, 'aria-label': aria, ...rest }: BtnProps) {
  const { icon, rest: others, simple } = splitIcon(children);
  const label = textOf(children) || aria || title || 'Action';
  return (
    <Button variant={variant} size={size} label={label} icon={icon} isDisabled={disabled} className={className} tooltip={title} type={type} onClick={onClick} aria-label={aria} {...(rest as object)}>
      {simple ? undefined : others}
    </Button>
  );
}

type IconBtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'color'> & { variant?: 'primary' | 'secondary' | 'ghost' | 'destructive'; size?: 'sm' | 'md' | 'lg' };

/** Icon-only button: the child is the icon, the aria-label (or title) is its accessible name. */
export function IconBtn({ variant = 'ghost', size = 'sm', children, disabled, title, type, onClick, className, 'aria-label': aria }: IconBtnProps) {
  return <IconButton className={className} variant={variant} size={size} label={aria || title || 'Action'} icon={children} tooltip={title} isDisabled={disabled} type={type} onClick={onClick} />;
}

/* ---------- fields: Astryx inputs behind the native-style props the pages already use ---------- */
import { TextInput } from '@astryxdesign/core/TextInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import type { ChangeEvent, InputHTMLAttributes, SelectHTMLAttributes } from 'react';

const nameOf = (p: { 'aria-label'?: string; placeholder?: string; name?: string; title?: string }) => p['aria-label'] || p.title || p.placeholder || p.name || 'Value';
const hasWidth = (c?: string) => !!c && /(^|\s)!?(w-|min-w-|max-w-|flex-)/.test(c);

type TxtProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'value' | 'size'> & { type?: 'text' | 'password' | 'email' | 'search' | 'tel' | 'url'; value?: string | number | null; onChange?: (e: ChangeEvent<HTMLInputElement>) => void };

/** Text or password field. onChange gets the real change event, like a native input. onFocus/onBlur and defaultValue work as on a native input. */
export function TextField({ type, value, defaultValue, onChange, onFocus, onBlur, className, disabled, readOnly, placeholder, autoComplete, inputMode, enterKeyHint, onKeyDown, autoFocus, ...rest }: TxtProps) {
  const [own, setOwn] = useState(defaultValue == null ? '' : String(defaultValue));
  const controlled = value !== undefined;
  const shown = controlled ? (value == null ? '' : String(value)) : own;
  const field = (
    <TextInput type={type} label={nameOf({ ...rest, placeholder })} isLabelHidden value={shown} placeholder={placeholder}
      onChange={(v, e) => { if (!controlled) setOwn(v); onChange?.(e); }} isDisabled={disabled} isReadOnly={readOnly} autoComplete={autoComplete}
      inputMode={inputMode as 'text' | undefined} enterKeyHint={enterKeyHint as 'next' | undefined} onKeyDown={onKeyDown} hasAutoFocus={autoFocus}
      width={hasWidth(className) ? undefined : '100%'} containerClassName={`${hasWidth(className) ? '' : 'w-full min-w-0'} ${className ?? ''}`.trim()} />
  );
  // the Astryx input has no focus/blur props, but those events bubble, so catch them around it
  return onFocus || onBlur ? <span className="contents" onFocus={onFocus as never} onBlur={onBlur as never}>{field}</span> : field;
}

type NumProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'value' | 'size' | 'min' | 'max' | 'step'> & { value?: number | string | null; onChange?: (e: { target: { value: string } }) => void; min?: number; max?: number; step?: number | 'any' };

/** Number field. onChange gets `{ target: { value } }` with the committed number as a string. */
export function NumberField({ value, onChange, className, disabled, readOnly, placeholder, min, max, step, onKeyDown, onFocus, onBlur, ...rest }: NumProps) {
  const n = value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
  return (
    <NumberInput label={nameOf({ ...rest, placeholder })} isLabelHidden value={n} placeholder={placeholder}
      onChange={v => onChange?.({ target: { value: String(v) } })} isDisabled={disabled} isReadOnly={readOnly}
      min={min} max={max} step={step === 'any' ? undefined : step} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onBlur}
      width={hasWidth(className) ? undefined : '100%'} containerClassName={`${hasWidth(className) ? '' : 'w-full min-w-0'} ${className ?? ''}`.trim()} />
  );
}

type SelProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'size'> & { value?: string | number | null; onChange?: (e: ChangeEvent<HTMLSelectElement>) => void };

/** Dropdown fed by plain <option> children. onChange gets `{ target: { value } }` like a native select. */
export function Dropdown({ value, onChange, children, className, disabled, ...rest }: SelProps) {
  const options: { value: string; label: string }[] = [];
  const walk = (nodes: ReactNode) => Children.forEach(nodes, c => {
    if (!isValidElement(c)) return;
    const p = c.props as { value?: string | number; children?: ReactNode };
    if (c.type === 'option') { const label = textOf(p.children); options.push({ value: p.value != null ? String(p.value) : label, label }); }
    else if (p.children) walk(p.children);
  });
  walk(children);
  return (
    <Selector label={nameOf(rest)} isLabelHidden options={options} value={value == null ? '' : String(value)} isDisabled={disabled}
      onChange={v => onChange?.({ target: { value: v ?? '' } } as unknown as ChangeEvent<HTMLSelectElement>)}
      width={hasWidth(className) ? undefined : '100%'} containerClassName={`${hasWidth(className) ? '' : 'w-full min-w-0'} ${className ?? ''}`.trim()} />
  );
}

/* ---------- segmented choice: one of a few options ---------- */
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';

/** One-of-few picker. `items` are [value, label] pairs; `label` names the group for screen readers. */
export function Segmented<T extends string | number>({ value, onChange, items, label, size = 'sm', className }: {
  value: T; onChange: (v: T) => void; items: readonly (readonly [T, string])[]; label: string; size?: 'sm' | 'md'; className?: string;
}) {
  return (
    <div className={className}>
      <SegmentedControl label={label} size={size} value={String(value)} onChange={v => onChange((items.find(([k]) => String(k) === v)?.[0] ?? value) as T)}>
        {items.map(([k, l]) => <SegmentedControlItem key={String(k)} value={String(k)} label={l} />)}
      </SegmentedControl>
    </div>
  );
}
