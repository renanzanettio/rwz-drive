"use client";

import { Sheet } from "./Sheet";
import { useState, type FormEvent } from "react";
import styles from "@/app/drive/drive.module.css";

export function PromptModal({
  title,
  initialValue = "",
  confirmLabel = "Salvar",
  onConfirm,
  onCancel,
}: {
  title: string;
  initialValue?: string;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed.length === 0) return;
    onConfirm(trimmed);
  }

  return (
    <Sheet title={title} onClose={onCancel}>
        <form onSubmit={handleSubmit}>
          <input
            className={styles.modalInput}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className={styles.modalActions}>
            <button type="button" className="btn" onClick={onCancel}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary">
              {confirmLabel}
            </button>
          </div>
        </form>
    </Sheet>
  );
}

export function ConfirmModal({
  title,
  description,
  confirmLabel = "Confirmar",
  danger = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  description?: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet title={title} onClose={onCancel}>
        {description && <p style={{ color: "var(--text-dim)", fontSize: 13.5, marginBottom: 18 }}>{description}</p>}
        <div className={styles.modalActions}>
          <button type="button" className="btn" onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="button"
            className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
    </Sheet>
  );
}
