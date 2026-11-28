"use client";

export default function LogoutButton() {
  return (
    <button
      className="min-h-11 rounded-lg border border-navy px-4 font-semibold"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        window.location.href = "/login";
      }}
    >
      Sign out
    </button>
  );
}
