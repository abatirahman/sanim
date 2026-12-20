import React from "react";
import { Check } from "lucide-react";

interface ToastPillProps {
  message: string | null;
}

export const ToastPill: React.FC<ToastPillProps> = ({ message }) => {
  if (!message) return null;

  return (
    <div className="sanim-tab-fade sanim-toast-bar">
      <div
        role="status"
        aria-live="polite"
        style={{
          minHeight: "var(--control-sm)",
          padding: "0 var(--space-4)",
          borderRadius: "var(--radius-chip)",
          backgroundColor: "var(--sanim-accent)",
          color: "var(--sanim-accent-fg)",
          fontSize: "var(--font-body-size)",
          lineHeight: "var(--font-body-line)",
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          gap: "var(--space-2)",
        }}
      >
        <Check className="w-4 h-4 shrink-0" />
        <span>{message}</span>
      </div>
    </div>
  );
};
