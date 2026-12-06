"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import { switchLocale } from "@/lib/locale-client";
import {
  Globe,
  ArrowRight,
  CheckCircle,
  PaperPlaneTilt,
} from "@phosphor-icons/react";

export default function ForgotPasswordPage() {
  const t = useTranslations("auth.forgotPassword");
  const locale = useLocale();

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const toggleLanguage = () => {
    const nextLocale = locale === "vi" ? "en" : "vi";
    switchLocale(nextLocale);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await res.json();

      if (!res.ok || data.success !== true) {
        setError(
          data.error ||
            (locale === "vi"
              ? "Không thể gửi yêu cầu"
              : "Unable to send request"),
        );
        setLoading(false);
        return;
      }

      setSuccess(true);
    } catch {
      setError(
        locale === "vi"
          ? "Lỗi kết nối, vui lòng thử lại sau."
          : "Connection error, please try again.",
      );
    } finally {
      setLoading(false);
    }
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
        padding: "24px 16px",
      }}
    >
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
            <div style={{ textAlign: "center", padding: "8px 0" }}>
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
                  marginBottom: "20px",
                }}
              >
                {t("successMessage")}
              </p>

              <button
                type="button"
                onClick={() => {
                  setSuccess(false);
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "#94A3B8",
                  fontSize: "13px",
                  cursor: "pointer",
                  textDecoration: "underline",
                  marginBottom: "16px",
                }}
              >
                {t("tryAgain")}
              </button>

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

              <div>
                <label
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
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("emailPlaceholder")}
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
                <PaperPlaneTilt size={16} weight="bold" />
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
            style={{
              color: "#5EEAD4",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            &larr; {t("backToLogin")}
          </Link>
        </p>
      </div>
    </main>
  );
}
