"use client";

import React, { useEffect, useState, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import { switchLocale } from "@/lib/locale-client";
import {
  Globe,
  ArrowRight,
  CheckCircle,
  Lock,
  Eye,
  EyeSlash,
} from "@phosphor-icons/react";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") || "");
  const emailParam = searchParams.get("email") || "";

  const t = useTranslations("auth.resetPassword");
  const locale = useLocale();

  const [email, setEmail] = useState(emailParam);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const submitting = useRef(false);
  const credentialVersion = useRef(0);
  const requestController = useRef<AbortController | null>(null);
  useEffect(() => {
    const readCredential = () => {
      const url = new URL(window.location.href);
      const fragment = new URLSearchParams(url.hash.slice(1));
      const resetToken = fragment.get("token") || url.searchParams.get("token");
      const resetEmail = fragment.get("email") || url.searchParams.get("email");
      if (resetToken) {
        requestController.current?.abort();
        credentialVersion.current++;
        submitting.current = false;
        setLoading(false);
        setToken(resetToken);
        setSuccess(false);
        setError("");
      }
      if (resetEmail) setEmail(resetEmail);
      if (resetToken || resetEmail) {
        url.hash = "";
        url.searchParams.delete("token");
        url.searchParams.delete("email");
        window.history.replaceState(
          window.history.state,
          "",
          url.pathname + url.search,
        );
      }
    };
    readCredential();
    window.addEventListener("hashchange", readCredential);
    window.addEventListener("popstate", readCredential);
    return () => {
      requestController.current?.abort();
      window.removeEventListener("hashchange", readCredential);
      window.removeEventListener("popstate", readCredential);
    };
  }, [searchParams]);

  const toggleLanguage = () => {
    const nextLocale = locale === "vi" ? "en" : "vi";
    switchLocale(nextLocale);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    setError("");

    if (!token) {
      setError(
        locale === "vi"
          ? "Thiếu mã xác thực đặt lại mật khẩu."
          : "Missing password reset token.",
      );
      return;
    }

    if (newPassword.length < 8) {
      setError(
        locale === "vi"
          ? "Mật khẩu mới phải có ít nhất 8 ký tự."
          : "Password must be at least 8 characters.",
      );
      return;
    }

    if (new TextEncoder().encode(newPassword).length > 72) {
      setError(
        locale === "vi"
          ? "Mật khẩu quá dài. Vui lòng dùng mật khẩu ngắn hơn."
          : "Password is too long. Please use a shorter password.",
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(
        locale === "vi"
          ? "Mật khẩu xác nhận không khớp."
          : "Passwords do not match.",
      );
      return;
    }

    submitting.current = true;
    setLoading(true);
    const version = credentialVersion.current;
    const controller = new AbortController();
    requestController.current = controller;

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          email: email.trim(),
          newPassword,
        }),
      });

      const data: unknown = await res.json();
      if (controller.signal.aborted || credentialVersion.current !== version)
        return;

      if (
        !res.ok ||
        !data ||
        typeof data !== "object" ||
        !("success" in data) ||
        data.success !== true
      ) {
        setError(
          data &&
            typeof data === "object" &&
            "error" in data &&
            typeof data.error === "string"
            ? data.error
            : locale === "vi"
              ? "Đặt lại mật khẩu thất bại"
              : "Reset failed",
        );
        return;
      }

      setSuccess(true);
      setToken("");
    } catch {
      if (controller.signal.aborted || credentialVersion.current !== version)
        return;
      setError(
        locale === "vi"
          ? "Lỗi kết nối, vui lòng thử lại sau."
          : "Connection error, please try again.",
      );
    } finally {
      if (requestController.current === controller) {
        requestController.current = null;
        submitting.current = false;
        setLoading(false);
      }
    }
  }

  return (
    <div style={{ width: "100%", maxWidth: "420px", position: "relative" }}>
      {/* Top Bar with Language Switcher */}
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          marginBottom: "20px",
        }}
      >
        <button
          onClick={toggleLanguage}
          type="button"
          title={
            locale === "vi" ? "Chuyển sang English" : "Chuyển sang Tiếng Việt"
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
            (e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.2)")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.1)")
          }
        >
          <Globe size={14} weight="bold" />
          <span>{locale.toUpperCase()}</span>
          <span style={{ fontSize: "11px", opacity: 0.75 }}>
            {locale === "vi" ? "Tiếng Việt" : "English"}
          </span>
        </button>
      </div>

      {/* Header Logo */}
      <div style={{ textAlign: "center", marginBottom: "28px" }}>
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
        <h1
          style={{
            color: "white",
            fontSize: "20px",
            fontWeight: 700,
            marginTop: "16px",
            marginBottom: "6px",
          }}
        >
          {t("title")}
        </h1>
        <p style={{ color: "#94A3B8", fontSize: "14px", margin: 0 }}>
          {t("subtitle")}
        </p>
      </div>

      {/* Card */}
      <div
        style={{
          backgroundColor: "rgba(30, 41, 59, 0.7)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          border: "1px solid rgba(255, 255, 255, 0.1)",
          borderRadius: "16px",
          padding: "32px 28px",
          boxShadow: "0 20px 40px rgba(0, 0, 0, 0.4)",
        }}
      >
        {success ? (
          <div style={{ textAlign: "center", padding: "12px 0" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                backgroundColor: "rgba(16, 185, 129, 0.15)",
                color: "#34D399",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <CheckCircle size={32} weight="fill" />
            </div>
            <h2
              style={{
                fontSize: "18px",
                fontWeight: 700,
                color: "white",
                marginBottom: "8px",
              }}
            >
              {t("successTitle")}
            </h2>
            <p
              style={{
                color: "#94A3B8",
                fontSize: "13.5px",
                lineHeight: 1.5,
                marginBottom: "24px",
              }}
            >
              {t("successMessage")}
            </p>
            <Link
              href="/login"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                width: "100%",
                padding: "11px",
                backgroundColor: "#4F46E5",
                borderRadius: "8px",
                color: "white",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
                boxSizing: "border-box",
              }}
            >
              <span>{t("backToLogin")}</span>
              <ArrowRight size={16} weight="bold" />
            </Link>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: "18px" }}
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
                  lineHeight: 1.5,
                }}
              >
                {error}
              </div>
            )}

            {!emailParam && (
              <div>
                <label
                  htmlFor="reset-email"
                  style={{
                    display: "block",
                    fontSize: "13px",
                    fontWeight: 500,
                    color: "#CBD5E1",
                    marginBottom: "6px",
                  }}
                >
                  Email
                </label>
                <input
                  id="reset-email"
                  disabled={loading}
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    backgroundColor: "rgba(15, 23, 42, 0.8)",
                    border: "1px solid rgba(255, 255, 255, 0.15)",
                    borderRadius: "8px",
                    color: "white",
                    fontSize: "14px",
                    outline: "none",
                    boxSizing: "border-box",
                  }}
                />
              </div>
            )}

            <div>
              <label
                htmlFor="reset-new-password"
                style={{
                  display: "block",
                  fontSize: "13px",
                  fontWeight: 500,
                  color: "#CBD5E1",
                  marginBottom: "6px",
                }}
              >
                {t("newPasswordLabel")}
              </label>
              <div style={{ position: "relative" }}>
                <input
                  id="reset-new-password"
                  disabled={loading}
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={t("newPasswordPlaceholder")}
                  style={{
                    width: "100%",
                    padding: "10px 40px 10px 14px",
                    backgroundColor: "rgba(15, 23, 42, 0.8)",
                    border: "1px solid rgba(255, 255, 255, 0.15)",
                    borderRadius: "8px",
                    color: "white",
                    fontSize: "14px",
                    outline: "none",
                    boxSizing: "border-box",
                  }}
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
                  }}
                >
                  {showPassword ? <EyeSlash size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password"
                style={{
                  display: "block",
                  fontSize: "13px",
                  fontWeight: 500,
                  color: "#CBD5E1",
                  marginBottom: "6px",
                }}
              >
                {t("confirmPasswordLabel")}
              </label>
              <input
                id="reset-confirm-password"
                disabled={loading}
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t("confirmPasswordPlaceholder")}
                style={{
                  width: "100%",
                  padding: "10px 14px",
                  backgroundColor: "rgba(15, 23, 42, 0.8)",
                  border: "1px solid rgba(255, 255, 255, 0.15)",
                  borderRadius: "8px",
                  color: "white",
                  fontSize: "14px",
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              style={{
                width: "100%",
                marginTop: "6px",
                padding: "11px",
                backgroundColor: loading ? "#4338CA" : "#4F46E5",
                border: "none",
                borderRadius: "8px",
                color: "white",
                fontSize: "14px",
                fontWeight: 600,
                cursor: loading ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                transition: "background-color 150ms",
              }}
            >
              <Lock size={16} weight="bold" />
              <span>{loading ? t("submitting") : t("submitButton")}</span>
            </button>
          </form>
        )}
      </div>

      {/* Back link */}
      <p
        style={{
          textAlign: "center",
          color: "#94A3B8",
          fontSize: "13.5px",
          marginTop: "24px",
        }}
      >
        <Link
          href="/login"
          style={{ color: "#5EEAD4", fontWeight: 600, textDecoration: "none" }}
        >
          &larr; {t("backToLogin")}
        </Link>
      </p>
    </div>
  );
}

export default function ResetPasswordPage() {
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
        padding: "24px 16px",
      }}
    >
      <Suspense fallback={<div style={{ color: "white" }}>Loading...</div>}>
        <ResetPasswordForm />
      </Suspense>
    </main>
  );
}
