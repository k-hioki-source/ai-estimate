import { useId, type ChangeEventHandler, type ReactNode } from 'react';
import styles from './CheckboxRow.module.css';

type Props = {
  checked: boolean;
  disabled?: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
  children: ReactNode;
  description?: string;
  accessibleLabel?: string;
};

export default function CheckboxRow({ checked, disabled, onChange, children, description, accessibleLabel }: Props) {
  const id = useId();
  return (
    <label className={styles.row}>
      <input className={styles.box} type="checkbox" checked={checked} disabled={disabled}
        onChange={onChange} aria-label={accessibleLabel}
        aria-labelledby={accessibleLabel ? undefined : id + '-label'}
        aria-describedby={description ? id + '-description' : undefined} />
      <span className={styles.copy}>
        <span className={styles.label} id={id + '-label'}>{children}</span>
        {description && <small className={styles.description} id={id + '-description'}>{description}</small>}
      </span>
    </label>
  );
}
