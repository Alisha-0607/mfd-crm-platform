"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { APP_NAME, DEMO_URL } from "@/config/brand";
import { supabase } from "@/lib/supabase";
import styles from "./landing.module.css";

export const Nav: React.FC = () => {
  const router = useRouter();
  const [isSignedIn, setIsSignedIn] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsSignedIn(!!session);
    });
  }, []);

  const handleApiClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isSignedIn) {
      router.push("/developers");
    } else {
      router.push("/login");
    }
  };

  const handleScrollTo = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    const elem = document.getElementById(id);
    if (elem) {
      elem.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className={styles.navWrapper}>
      <nav className={styles.navBar} aria-label="Main Navigation">
        {/* Brand */}
        <Link href="/" className={styles.navBrand}>
          <span className={styles.navBrandTitle}>{APP_NAME}</span>
          <span className={styles.navBrandDot} />
        </Link>

        {/* Anchors */}
        <div className={styles.navLinks}>
          <a
            href="#product"
            onClick={handleScrollTo("product")}
            className={styles.navLink}
          >
            Product
          </a>
          <a
            href="#agents"
            onClick={handleScrollTo("agents")}
            className={styles.navLink}
          >
            Agents
          </a>
          <a
            href={isSignedIn ? "/developers" : "/login"}
            onClick={handleApiClick}
            className={styles.navLink}
          >
            API
          </a>
          <a
            href="#footer"
            onClick={handleScrollTo("footer")}
            className={styles.navLink}
          >
            Contact
          </a>
        </div>

        {/* Actions */}
        <div className={styles.navActions}>
          <Link href={DEMO_URL} className={styles.navSignIn}>
            Sign In
          </Link>
          <Link href={DEMO_URL} className={styles.navTryDemo}>
            Try The Demo
          </Link>
        </div>
      </nav>
    </div>
  );
};
