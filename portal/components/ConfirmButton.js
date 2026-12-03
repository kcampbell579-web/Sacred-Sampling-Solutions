"use client";

// Submit button that asks "Are you sure?" first. Used for deletes.
export default function ConfirmButton({ message, children, className = "btn btn-ghost btn-sm", title }) {
  return (
    <button
      type="submit"
      className={className}
      title={title}
      onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}
    >
      {children}
    </button>
  );
}
