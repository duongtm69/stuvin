"use client";

import React, { useState, useEffect, Suspense } from "react";
import { authClient } from "@/lib/auth-client";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import {
  ArrowRight,
  Lock,
  Eye,
  EyeSlash,
  Sparkle,
  X,
  PaperPlaneTilt,
  CheckCircle,
  Globe,
} from "@phosphor-icons/react";
import { groupStudioWorkspaces } from "@/lib/workspace-utils";
import { switchLocale } from "@/lib/locale-client";

function resolveSafeReturnUrl(returnUrl: string | null): {
  isValid: boolean;
  targetPath?: string | undefined;
  slug?: string | undefined;
} {
  if (!returnUrl) return { isValid: false };
  if (
    returnUrl.includes("\\") ||
    [...returnUrl].some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
  )
    return { isValid: false };
  try {
    // 1. Relative URL on root domain (e.g. /customer/feed, /customer/classes)
    if (returnUrl.startsWith("/") && !returnUrl.startsWith("//")) {
      return { isValid: true, targetPath: returnUrl };
    }

    // 2. Absolute URL (e.g. http://studio1.localhost:4000/dashboard)
    const parsed = new URL(returnUrl);
    const hostname = parsed.hostname;
    const appDomain = process.env.NEXT_PUBLIC_APP_DOMAIN ?? "localhost";

    const isAllowedLocal =
      hostname === "localhost" || hostname.endsWith(".localhost");
    const isAllowedProd =
      hostname === appDomain || hostname.endsWith(`.${appDomain}`);
    if (
      parsed.username ||
      parsed.password ||
      (parsed.protocol !== "https:" &&
        !(isAllowedLocal && parsed.protocol === "http:"))
    )
      return { isValid: false };

    if (!isAllowedLocal && !isAllowedProd) {
      // Reject untrusted external origins to prevent open redirect
      return { isValid: false };
    }

    let slug: string | undefined;
    if (hostname.endsWith(".localhost")) {
      const parts = hostname.split(".");
      if (parts.length === 2) slug = parts[0];
    } else if (hostname.endsWith(`.${appDomain}`) && hostname !== appDomain) {
      slug = hostname.slice(0, -(appDomain.length + 1));
    }

    const targetPath =
      `${parsed.pathname}${parsed.search}${parsed.hash}` || "/dashboard";
    return {
      isValid: true,
      targetPath,
      slug,
    };
  } catch {
    return { isValid: false };
  }
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations("auth.login");
  const locale = useLocale();

  const returnUrlParam =
    searchParams.get("returnUrl") || searchParams.get("redirect");
  const studioParam = searchParams.get("studio");

  // Failsafe: If loaded on a tenant subdomain, immediately redirect to root domain login
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hostname = window.location.hostname;
    const appDomain = process.env.NEXT_PUBLIC_APP_DOMAIN ?? "localhost";

    let tenantSlug: string | null = null;
    if (hostname.endsWith(".localhost") && hostname !== "localhost") {
      const parts = hostname.split(".");
      if (parts.length === 2) tenantSlug = parts[0] ?? null;
    } else if (
      hostname.endsWith(`.${appDomain}`) &&
      hostname !== appDomain &&
      hostname !== `www.${appDomain}`
    ) {
      tenantSlug = hostname.slice(0, -(appDomain.length + 1));
    }

    if (tenantSlug) {
      const protocol = window.location.protocol;
      const port = window.location.port ? `:${window.location.port}` : "";
      const isLocal =
        hostname.endsWith(".localhost") || hostname === "localhost";
      const rootOrigin = isLocal
        ? `${protocol}//localhost${port}`
        : `${protocol}//${appDomain}${port}`;

      const currentUrl = new URL(window.location.href);
      const existingStudio =
        currentUrl.searchParams.get("studio") || tenantSlug;
      const existingReturnUrl =
        currentUrl.searchParams.get("returnUrl") ||
        `${protocol}//${hostname}${port}/dashboard`;

      const targetUrl = new URL("/login", rootOrigin);
      if (existingStudio) targetUrl.searchParams.set("studio", existingStudio);
      if (existingReturnUrl)
        targetUrl.searchParams.set("returnUrl", existingReturnUrl);

      window.location.replace(targetUrl.toString());
    }
  }, []);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [twoFactorPending, setTwoFactorPending] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);

  // Forgot password modal state
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [forgotError, setForgotError] = useState("");

  const toggleLanguage = () => {
    const nextLocale = locale === "vi" ? "en" : "vi";
    switchLocale(nextLocale);
  };

  function redirectToWorkspace(
    slug: string,
    role?: string,
    destination?: string,
    sessionToken?: string,
  ) {
    const protocol = window.location.protocol;
    const port = window.location.port ? `:${window.location.port}` : "";
    const isLocalhost =
      window.location.hostname.endsWith("localhost") ||
      window.location.hostname === "localhost";

    // Determine targetPath from calculated destination or role
    let targetPath = destination;
    if (!targetPath || targetPath.startsWith("/studio")) {
      targetPath = role === "CUSTOMER" ? "/customer/dashboard" : "/dashboard";
    }

    // If Community Single-Studio mode or already on subdomain, navigate on current origin
    const isCommunity = process.env.NEXT_PUBLIC_STUVIN_EDITION === "community";
    const appDomain = process.env.NEXT_PUBLIC_APP_DOMAIN ?? "stuvin.com";
    const hostWithoutPort = window.location.hostname;
    if (
      isCommunity ||
      (hostWithoutPort !== "localhost" &&
        hostWithoutPort !== appDomain &&
        hostWithoutPort !== `www.${appDomain}` &&
        hostWithoutPort !== "stuvin.com" &&
        hostWithoutPort !== "www.stuvin.com")
    ) {
      router.push(targetPath);
      router.refresh();
      return;
    }

    const targetHost = isLocalhost
      ? `${slug}.localhost${port}`
      : `${slug}.${appDomain}`;

    // On localhost, cross-origin cookies between subdomains require session handoff
    if (isLocalhost && sessionToken) {
      window.location.href = `${protocol}//${targetHost}/api/auth/session-handoff?token=${encodeURIComponent(sessionToken)}&redirect=${encodeURIComponent(targetPath)}`;
    } else {
      window.location.href = `${protocol}//${targetHost}${targetPath}`;
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      let signedInToken: string | undefined;
      if (twoFactorPending) {
        const res = useBackupCode
          ? await authClient.twoFactor.verifyBackupCode({
              code: twoFactorCode.trim(),
            })
          : await authClient.twoFactor.verifyTotp({
              code: twoFactorCode.trim(),
            });
        if (res.error) {
          setError(res.error.message ?? t("errorDefault"));
          return;
        }
        signedInToken = res.data?.token;
        setTwoFactorCode("");
      } else {
        const res = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (res.error) {
          setError(res.error.message ?? t("errorDefault"));
          return;
        }
        setPassword("");
        if (
          res.data &&
          "twoFactorRedirect" in res.data &&
          res.data.twoFactorRedirect
        ) {
          setTwoFactorPending(true);
          return;
        }
        signedInToken = res.data?.token;
      }

      // Fetch user workspaces and session token after successful sign-in
      const wsRes = await fetch("/api/auth/workspaces");
      if (!wsRes.ok) throw new Error("Unable to load workspaces");
      const wsData = await wsRes.json();

      const wsList = wsData.workspaces ?? [];
      const sessionToken = wsData.sessionToken || signedInToken;

      const appDomain = process.env.NEXT_PUBLIC_APP_DOMAIN ?? "stuvin.com";
      const hostWithoutPort = window.location.hostname;
      const isSubdomain =
        hostWithoutPort !== "localhost" &&
        hostWithoutPort !== appDomain &&
        hostWithoutPort !== `www.${appDomain}` &&
        hostWithoutPort !== "stuvin.com" &&
        hostWithoutPort !== "www.stuvin.com";
      const currentSub = isSubdomain ? hostWithoutPort.split(".")[0] : null;

      // Group studios by highest role (Admin > Operator > Front Desk > Instructor)
      const groupedStudios = groupStudioWorkspaces(wsList);
      const hasCustomerRole = wsList.some(
        (w: { role: string }) => w.role === "CUSTOMER",
      );
      const firstStudio = groupedStudios[0];

      // 1. Check if user came with a specific returnUrl or studio context
      const safeReturn = resolveSafeReturnUrl(returnUrlParam);
      const targetSlug = safeReturn.slug || studioParam;
      if (targetSlug) {
        // If returnUrl or studio param points to a studio subdomain, check if user belongs to this studio
        const targetStudio = groupedStudios.find((w) => w.slug === targetSlug);
        if (targetStudio) {
          redirectToWorkspace(
            targetStudio.slug,
            targetStudio.highestRole,
            safeReturn.targetPath || "/dashboard",
            sessionToken,
          );
          return;
        }
      } else if (safeReturn.isValid && safeReturn.targetPath) {
        // Relative path on root domain (e.g. /customer/feed, /customer/classes)
        router.push(safeReturn.targetPath);
        router.refresh();
        return;
      }

      // 2. Check if user belongs to the current subdomain studio (fallback)
      const matchingStudio = currentSub
        ? groupedStudios.find((w) => w.slug === currentSub)
        : null;

      if (matchingStudio) {
        redirectToWorkspace(
          matchingStudio.slug,
          matchingStudio.highestRole,
          "/dashboard",
          sessionToken,
        );
      } else if (groupedStudios.length === 0 && hasCustomerRole) {
        // Pure Customer -> direct to unified Customer Dashboard (STUVIN Parity)
        router.push("/customer/dashboard");
      } else if (
        groupedStudios.length === 1 &&
        !hasCustomerRole &&
        firstStudio
      ) {
        // Exactly one host studio and no customer role -> redirect directly to host dashboard
        redirectToWorkspace(
          firstStudio.slug,
          firstStudio.highestRole,
          "/dashboard",
          sessionToken,
        );
      } else if (
        groupedStudios.length > 1 ||
        (groupedStudios.length > 0 && hasCustomerRole)
      ) {
        // Multi-role (multiple studios or studio + customer) -> route to "Where do you want to go?" selector
        router.push("/workspace-selector");
      } else if (firstStudio) {
        redirectToWorkspace(
          firstStudio.slug,
          firstStudio.highestRole,
          "/dashboard",
          sessionToken,
        );
      } else {
        if (isSubdomain) {
          router.push("/dashboard");
        } else {
          router.push("/register");
        }
      }
    } catch {
      setError(t("errorNetwork"));
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    setForgotError("");
    setForgotLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });

      const data = await res.json();

      if (!res.ok || data.success !== true) {
        setForgotError(
          data.error ||
            (locale === "vi"
              ? "Không thể gửi yêu cầu"
              : "Unable to send request"),
        );
        setForgotLoading(false);
        return;
      }

      setForgotSuccess(true);
    } catch {
      setForgotError(t("errorNetwork"));
    } finally {
      setForgotLoading(false);
    }
  }

  function openForgotModal() {
    setForgotEmail(email);
    setForgotError("");
    setForgotSuccess(false);
    setForgotModalOpen(true);
  }

  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background:
          "linear-gradient(135deg, #0F172A 0%, #1E1B4B 50%, #0F172A 100%)",
        fontFamily: "var(--font-inter), sans-serif",
        padding: "28px 16px",
        position: "relative",
        color: "white",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "440px",
          position: "relative",
          zIndex: 10,
        }}
      >
        {/* Top Bar with Language Switcher */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            marginBottom: "16px",
          }}
        >
          <button
            onClick={toggleLanguage}
            type="button"
            title={
              locale === "vi" ? "Switch to English" : "Chuyển sang Tiếng Việt"
            }
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              background: "rgba(255, 255, 255, 0.1)",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              borderRadius: "999px",
              padding: "5px 12px",
              fontSize: "12px",
              fontWeight: 600,
              color: "white",
              cursor: "pointer",
              backdropFilter: "blur(8px)",
              transition: "background-color 150ms",
            }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.backgroundColor =
                "rgba(255, 255, 255, 0.2)")
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.backgroundColor =
                "rgba(255, 255, 255, 0.1)")
            }
          >
            <Globe size={14} weight="bold" />
            <span>{locale.toUpperCase()}</span>
            <span style={{ fontSize: "11px", opacity: 0.75 }}>
              {locale === "vi" ? "Tiếng Việt" : "English"}
            </span>
          </button>
        </div>

        {/* Brand Logo Header */}
        <div style={{ textAlign: "center", marginBottom: "24px" }}>
          <Link
            href="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              textDecoration: "none",
            }}
          >
            <div
              style={{
                width: "40px",
                height: "40px",
                backgroundColor: "#FFFFFF",
                borderRadius: "10px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "4px",
                boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
                flexShrink: 0,
              }}
            >
              <img
                src="/logo-icon.png"
                alt="STUVIN"
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
            </div>
            <span
              style={{
                fontSize: "26px",
                fontFamily: "var(--font-manrope)",
                fontWeight: 800,
                color: "white",
                letterSpacing: "-0.02em",
              }}
            >
              STUVIN
            </span>
          </Link>

          {/* Dual Audience Badge */}
          <div
            style={{
              marginTop: "12px",
              display: "flex",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "4px 12px",
                borderRadius: "999px",
                backgroundColor: "rgba(99, 102, 241, 0.15)",
                border: "1px solid rgba(99, 102, 241, 0.3)",
                color: "#818CF8",
                fontSize: "12px",
                fontWeight: 600,
              }}
            >
              <Sparkle size={13} weight="fill" />
              <span>{t("badge")}</span>
            </div>
          </div>

          <p
            style={{
              color: "#94A3B8",
              fontSize: "13.5px",
              marginTop: "10px",
              marginBottom: 0,
              lineHeight: 1.5,
            }}
          >
            {t("subtitle")}
          </p>
        </div>

        {/* Login Form Card */}
        <div
          style={{
            backgroundColor: "rgba(30, 41, 59, 0.7)",
            backdropFilter: "blur(16px)",
            border: "1px solid rgba(255, 255, 255, 0.1)",
            borderRadius: "16px",
            padding: "28px 24px",
            boxShadow: "0 20px 40px rgba(0, 0, 0, 0.4)",
          }}
        >
          {error && (
            <div
              role="alert"
              style={{
                backgroundColor: "rgba(239, 68, 68, 0.15)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                borderRadius: "8px",
                padding: "12px 14px",
                color: "#FCA5A5",
                fontSize: "13px",
                marginBottom: "18px",
                lineHeight: 1.5,
              }}
            >
              {error}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: "16px" }}
          >
            {twoFactorPending ? (
              <div style={{ display: "grid", gap: "12px", color: "#CBD5E1" }}>
                <p>
                  {useBackupCode
                    ? "Enter one of your unused backup codes."
                    : "Enter the 6-digit code from your authenticator app."}
                </p>
                <label htmlFor="two-factor-code">
                  {useBackupCode ? "Backup code" : "Authenticator code"}
                </label>
                <input
                  id="two-factor-code"
                  autoFocus
                  required
                  autoComplete="one-time-code"
                  inputMode={useBackupCode ? "text" : "numeric"}
                  maxLength={useBackupCode ? 32 : 6}
                  pattern={useBackupCode ? undefined : "[0-9]{6}"}
                  value={twoFactorCode}
                  onChange={(event) =>
                    setTwoFactorCode(
                      useBackupCode
                        ? event.target.value
                        : event.target.value.replace(/\D/g, ""),
                    )
                  }
                  style={{
                    border: "1px solid #64748B",
                    borderRadius: "8px",
                    background: "#0F172A",
                    color: "white",
                    padding: "12px",
                  }}
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setUseBackupCode(!useBackupCode);
                    setTwoFactorCode("");
                    setError("");
                  }}
                  style={{ color: "#C7D2FE" }}
                >
                  {useBackupCode
                    ? "Use authenticator app"
                    : "Use a backup code"}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setTwoFactorPending(false);
                    setTwoFactorCode("");
                    setError("");
                  }}
                  style={{ color: "#94A3B8" }}
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              <>
                {/* Email Field */}
                <div>
                  <label
                    htmlFor="email"
                    style={{
                      display: "block",
                      fontSize: "13px",
                      fontWeight: 500,
                      color: "#CBD5E1",
                      marginBottom: "6px",
                    }}
                  >
                    {t("emailLabel")}
                  </label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t("emailPlaceholder")}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      backgroundColor: "rgba(15, 23, 42, 0.8)",
                      border: "1px solid rgba(255, 255, 255, 0.15)",
                      borderRadius: "8px",
                      color: "white",
                      fontSize: "14px",
                      outline: "none",
                      boxSizing: "border-box",
                      transition: "border-color 150ms",
                    }}
                    onFocus={(e) =>
                      (e.currentTarget.style.borderColor = "#6366F1")
                    }
                    onBlur={(e) =>
                      (e.currentTarget.style.borderColor =
                        "rgba(255, 255, 255, 0.15)")
                    }
                  />
                </div>

                {/* Password Field with Forgot Link */}
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: "6px",
                    }}
                  >
                    <label
                      htmlFor="password"
                      style={{
                        fontSize: "13px",
                        fontWeight: 500,
                        color: "#CBD5E1",
                      }}
                    >
                      {t("passwordLabel")}
                    </label>
                    <button
                      type="button"
                      onClick={openForgotModal}
                      style={{
                        fontSize: "12.5px",
                        fontWeight: 600,
                        color: "#5EEAD4",
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        padding: 0,
                        transition: "opacity 150ms",
                      }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.textDecoration = "underline")
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.textDecoration = "none")
                      }
                    >
                      {t("forgotPassword")}
                    </button>
                  </div>

                  <div style={{ position: "relative" }}>
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t("passwordPlaceholder")}
                      style={{
                        width: "100%",
                        padding: "10px 40px 10px 12px",
                        backgroundColor: "rgba(15, 23, 42, 0.8)",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        borderRadius: "8px",
                        color: "white",
                        fontSize: "14px",
                        outline: "none",
                        boxSizing: "border-box",
                        transition: "border-color 150ms",
                      }}
                      onFocus={(e) =>
                        (e.currentTarget.style.borderColor = "#6366F1")
                      }
                      onBlur={(e) =>
                        (e.currentTarget.style.borderColor =
                          "rgba(255, 255, 255, 0.15)")
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{
                        position: "absolute",
                        right: "12px",
                        top: "50%",
                        transform: "translateY(-50%)",
                        background: "none",
                        border: "none",
                        color: "#94A3B8",
                        cursor: "pointer",
                        padding: "4px",
                        display: "flex",
                        alignItems: "center",
                      }}
                      title={
                        showPassword
                          ? locale === "vi"
                            ? "Ẩn mật khẩu"
                            : "Hide password"
                          : locale === "vi"
                            ? "Hiện mật khẩu"
                            : "Show password"
                      }
                      aria-label={
                        showPassword
                          ? locale === "vi"
                            ? "Ẩn mật khẩu"
                            : "Hide password"
                          : locale === "vi"
                            ? "Hiện mật khẩu"
                            : "Show password"
                      }
                    >
                      {showPassword ? (
                        <EyeSlash size={16} />
                      ) : (
                        <Eye size={16} />
                      )}
                    </button>
                  </div>
                </div>
              </>
            )}
            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              style={{
                width: "100%",
                marginTop: "6px",
                padding: "12px",
                backgroundColor: loading ? "#4338CA" : "#4F46E5",
                border: "none",
                borderRadius: "8px",
                color: "white",
                fontSize: "14.5px",
                fontWeight: 600,
                cursor: loading ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                boxShadow: "0 10px 20px -5px rgba(79, 70, 229, 0.4)",
                transition: "background-color 150ms",
              }}
              onMouseEnter={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = "#4338CA";
              }}
              onMouseLeave={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = "#4F46E5";
              }}
            >
              <Lock size={15} weight="bold" />
              <span>
                {loading
                  ? t("submitting")
                  : twoFactorPending
                    ? locale === "vi"
                      ? "Xác minh & đăng nhập"
                      : "Verify & sign in"
                    : t("submitButton")}
              </span>
              {!loading && <ArrowRight size={16} weight="bold" />}
            </button>
          </form>
        </div>

        {/* Footer Registration Prompt */}
        <p
          style={{
            textAlign: "center",
            color: "#94A3B8",
            fontSize: "13.5px",
            marginTop: "24px",
          }}
        >
          {t("registerPrompt")}{" "}
          <Link
            href="/register"
            style={{
              color: "#5EEAD4",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            {t("registerLink")}
          </Link>
        </p>
      </div>

      {/* ── Forgot Password Modal Dialog ── */}
      {forgotModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 50,
            padding: "16px",
          }}
          onClick={() => setForgotModalOpen(false)}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "420px",
              backgroundColor: "rgba(30, 41, 59, 0.95)",
              backdropFilter: "blur(20px)",
              border: "1px solid rgba(255, 255, 255, 0.15)",
              borderRadius: "16px",
              padding: "28px 24px",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.7)",
              position: "relative",
              fontFamily: "var(--font-inter), sans-serif",
              color: "white",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={() => setForgotModalOpen(false)}
              style={{
                position: "absolute",
                top: "16px",
                right: "16px",
                background: "none",
                border: "none",
                color: "#94A3B8",
                cursor: "pointer",
                padding: "4px",
                display: "flex",
                alignItems: "center",
                transition: "color 150ms",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "white")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "#94A3B8")}
              aria-label={locale === "vi" ? "Đóng" : "Close"}
            >
              <X size={18} />
            </button>

            {forgotSuccess ? (
              <div style={{ textAlign: "center", padding: "8px 0" }}>
                <div
                  style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(16, 185, 129, 0.15)",
                    color: "#10B981",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 12px",
                  }}
                >
                  <CheckCircle size={28} weight="fill" />
                </div>
                <h3
                  style={{
                    fontSize: "18px",
                    fontWeight: 700,
                    color: "white",
                    fontFamily: "var(--font-manrope)",
                    margin: "0 0 6px",
                  }}
                >
                  {locale === "vi"
                    ? "Kiểm tra email của bạn"
                    : "Check your email"}
                </h3>
                <p
                  style={{
                    fontSize: "13px",
                    color: "#94A3B8",
                    lineHeight: 1.5,
                    marginBottom: "20px",
                  }}
                >
                  {t("forgotModalSuccess")}
                </p>

                <button
                  type="button"
                  onClick={() => setForgotModalOpen(false)}
                  style={{
                    width: "100%",
                    padding: "10px",
                    backgroundColor: "#4F46E5",
                    borderRadius: "8px",
                    border: "none",
                    color: "white",
                    fontSize: "13.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "background-color 150ms",
                  }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.backgroundColor = "#4338CA")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.backgroundColor = "#4F46E5")
                  }
                >
                  {t("forgotModalBack")}
                </button>
              </div>
            ) : (
              <div>
                <h3
                  style={{
                    fontSize: "18px",
                    fontWeight: 700,
                    color: "white",
                    fontFamily: "var(--font-manrope)",
                    margin: "0 0 4px",
                  }}
                >
                  {t("forgotModalTitle")}
                </h3>
                <p
                  style={{
                    fontSize: "13px",
                    color: "#94A3B8",
                    lineHeight: 1.5,
                    marginBottom: "16px",
                  }}
                >
                  {t("forgotModalSubtitle")}
                </p>

                {forgotError && (
                  <div
                    style={{
                      backgroundColor: "rgba(239, 68, 68, 0.15)",
                      border: "1px solid rgba(239, 68, 68, 0.3)",
                      borderRadius: "8px",
                      padding: "10px 12px",
                      color: "#FCA5A5",
                      fontSize: "12.5px",
                      marginBottom: "16px",
                    }}
                  >
                    {forgotError}
                  </div>
                )}

                <form
                  onSubmit={handleForgotSubmit}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "14px",
                  }}
                >
                  <div>
                    <label
                      htmlFor="forgot-modal-email"
                      style={{
                        display: "block",
                        fontSize: "13px",
                        fontWeight: 500,
                        color: "#CBD5E1",
                        marginBottom: "6px",
                      }}
                    >
                      {t("emailLabel")}
                    </label>
                    <input
                      id="forgot-modal-email"
                      data-testid="forgot-modal-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder={t("forgotModalEmailPlaceholder")}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        backgroundColor: "rgba(15, 23, 42, 0.8)",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        borderRadius: "8px",
                        color: "white",
                        fontSize: "14px",
                        outline: "none",
                        boxSizing: "border-box",
                        transition: "border-color 150ms",
                      }}
                      onFocus={(e) =>
                        (e.currentTarget.style.borderColor = "#6366F1")
                      }
                      onBlur={(e) =>
                        (e.currentTarget.style.borderColor =
                          "rgba(255, 255, 255, 0.15)")
                      }
                    />
                  </div>

                  <div
                    style={{ display: "flex", gap: "10px", marginTop: "6px" }}
                  >
                    <button
                      type="button"
                      onClick={() => setForgotModalOpen(false)}
                      style={{
                        flex: 1,
                        padding: "10px",
                        backgroundColor: "rgba(255, 255, 255, 0.08)",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        borderRadius: "8px",
                        color: "#CBD5E1",
                        fontSize: "13px",
                        fontWeight: 600,
                        cursor: "pointer",
                        transition: "background-color 150ms",
                      }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.backgroundColor =
                          "rgba(255, 255, 255, 0.15)")
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.backgroundColor =
                          "rgba(255, 255, 255, 0.08)")
                      }
                    >
                      {locale === "vi" ? "Hủy" : "Cancel"}
                    </button>
                    <button
                      type="submit"
                      disabled={forgotLoading}
                      style={{
                        flex: 2,
                        padding: "10px",
                        backgroundColor: forgotLoading ? "#4338CA" : "#4F46E5",
                        border: "none",
                        borderRadius: "8px",
                        color: "white",
                        fontSize: "13px",
                        fontWeight: 600,
                        cursor: forgotLoading ? "not-allowed" : "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        boxShadow: "0 4px 12px rgba(79, 70, 229, 0.3)",
                        transition: "background-color 150ms",
                      }}
                      onMouseEnter={(e) => {
                        if (!forgotLoading)
                          e.currentTarget.style.backgroundColor = "#4338CA";
                      }}
                      onMouseLeave={(e) => {
                        if (!forgotLoading)
                          e.currentTarget.style.backgroundColor = "#4F46E5";
                      }}
                    >
                      <PaperPlaneTilt size={14} weight="bold" />
                      <span>
                        {forgotLoading
                          ? t("forgotModalSending")
                          : t("forgotModalSubmit")}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageContent />
    </Suspense>
  );
}
