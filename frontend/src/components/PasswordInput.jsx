import { useState } from 'react';

export default function PasswordInput({
  id,
  name,
  value,
  onChange,
  autoComplete,
  disabled = false,
  required = false,
  hasError = false,
  placeholder,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field">
      <input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        aria-invalid={hasError ? true : undefined}
        className={`input password-input${hasError ? ' input-error' : ''}`}
        value={value}
        onChange={onChange}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
      />
      <button
        type="button"
        className="password-toggle"
        onClick={() => setVisible((prev) => !prev)}
        disabled={disabled}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
