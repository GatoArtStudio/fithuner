import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import styles from "./PathInput.module.css";

interface PathInputProps {
  initialPath: string;
  /** Changes each time editing starts again, so the whole text is selected again. */
  selectionId: number;
  errorMessage: string | null;
  errorId: string;
  onSubmit: (text: string) => Promise<void>;
  onEdit: () => void;
  onEscape: () => void;
  onBlur: () => void;
}

const CTRL_L_KEY = "l";

export function PathInput({
  initialPath,
  selectionId,
  errorMessage,
  errorId,
  onSubmit,
  onEdit,
  onEscape,
  onBlur,
}: PathInputProps) {
  const [text, setText] = useState(initialPath);
  const inputRef = useRef<HTMLInputElement>(null);
  const isCheckingRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [selectionId]);

  async function submit() {
    if (isCheckingRef.current) return;
    isCheckingRef.current = true;
    try {
      await onSubmit(text);
    } finally {
      isCheckingRef.current = false;
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Keys typed in the field belong to the field: the file list and the shortcuts must not see them.
    event.stopPropagation();
    if (event.key === "Enter") void submit();
    else if (event.key === "Escape") onEscape();
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === CTRL_L_KEY) {
      event.preventDefault();
      inputRef.current?.select();
    }
  }

  function handleBlur() {
    // Losing only the window focus (another application) keeps the text, so a path can be copied from elsewhere.
    const isOnlyWindowBlur = document.activeElement === inputRef.current || !document.hasFocus();
    if (!isOnlyWindowBlur) onBlur();
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setText(event.target.value);
    onEdit();
  }

  return (
    <input
      ref={inputRef}
      type="text"
      className={styles.input}
      aria-label="Path"
      aria-invalid={errorMessage !== null}
      aria-describedby={errorMessage === null ? undefined : errorId}
      value={text}
      spellCheck={false}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
    />
  );
}
