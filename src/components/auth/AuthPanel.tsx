import { BrandLogo } from "@/components/brand/BrandLogo";

/** Centred column shared by the log in and register screens. */
export function AuthPanel({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-panel">
      <BrandLogo variant="auth" priority />
      {children}
    </div>
  );
}
