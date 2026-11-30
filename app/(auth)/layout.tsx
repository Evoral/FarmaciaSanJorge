/**
 * Forces dynamic rendering: `/login` reads no cookies, so Next.js would otherwise statically prerender it
 * without a per-request CSP nonce.
 */
import type { ReactNode } from "react";
import { BrandHeader } from "@/shared/ui/brand-header";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <div className="mb-8">
        <BrandHeader />
      </div>
      <div className="glass-panel w-full max-w-sm p-6 sm:p-8">{children}</div>
    </div>
  );
}
